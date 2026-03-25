# Voice Agent Latency Optimization — Production Roadmap

> **Goal:** Reduce perceived response latency from ~2-3s to <1s, achieving production-grade conversational UX.

## Current State Analysis

### Latency Breakdown (Measured)

```
User stops speaking
  │
  ├─ VAD silence detection .................. ~900ms
  ├─ Transcript arrival (Deepgram wins) ..... ~50ms
  ├─ Orchestration processTurn() ............ ~10-50ms
  ├─ response.create → OpenAI ack ........... ~100-200ms
  ├─ LLM inference (function call) .......... ~500-1500ms
  │   └─ DATA COLLECTION PATH (double inference):
  │       ├─ Function call processed ........ ~20-50ms
  │       ├─ sendFunctionResultInternal ..... ~5ms
  │       ├─ Second response.create ......... ~100-200ms
  │       └─ Second LLM inference ........... ~500-1500ms
  ├─ ElevenLabs TTS first audio ............. ~75-300ms
  │
  └─ TOTAL: ~1.6-2.6s (no function call)
            ~2.5-4.0s (with function call — data collection steps)
```

### The Core Problem

Data collection steps (full_name, dob, phone, visit_reason, etc.) trigger a **double LLM inference cycle**:

1. First inference: LLM generates `capture_customer_data` function call (no audio output)
2. Backend processes function, advances step, builds new prompt
3. Second inference: LLM generates spoken response with next question

This sequential chain creates a 2-4 second silence gap — well above the 1.5s frustration threshold.

### Industry Benchmarks

| Metric | Value |
|--------|-------|
| Human conversation turn gap | ~230ms |
| Best-in-class voice agents (2025) | ~500ms |
| Healthcare target | <1000ms |
| User frustration threshold | >1500ms |
| **Loqua current** | **~2000-3000ms** |

---

## Solution Overview

| # | Solution | Perceived Latency Impact | Actual Latency Impact | Effort | Priority |
|---|----------|--------------------------|----------------------|--------|----------|
| 1 | Pre-cached Filler Audio | ~2s → ~200ms | None (masking) | Medium | P0 |
| 2 | Single-Pass Acknowledge + Capture | ~300ms improvement | Eliminates double inference | Medium | P0 |
| 3 | ElevenLabs TTS Optimization | ~50-150ms | ~50-150ms | Low | P0 |
| 4 | Pre-cached Greeting Audio | First turn: ~1.5s → ~0ms | Eliminates first-turn TTS | Low | P1 |
| 5 | OpenAI Async Function Calling | Eliminates function-call silence | Eliminates double inference | High | P1 |
| 6 | Predictive Data Prefetching | Faster action steps | ~500-2000ms on slot_selection | Medium | P2 |
| 7 | Semantic TTS Caching | ~50-200ms for cached phrases | Eliminates TTS for repeats | Medium | P2 |
| 8 | VAD Tuning Per Step | ~100-300ms faster turn detection | ~100-300ms | Low | P2 |

---

## Solution 1: Pre-cached Filler Audio

### Concept

Play an immediate acknowledgment audio clip (~200ms after user stops speaking) while the orchestration engine and LLM process in the background. The user hears "Got it" or "Sure" instantly, masking the 2-3s processing time.

### How It Works

```
CURRENT FLOW:
User stops → [2-3s silence] → "Great, and what's your date of birth?"

NEW FLOW:
User stops → [~200ms] → "Got it." → [background processing] → "And what's your date of birth?"
```

### Filler Phrases (Pre-synthesize at Call Setup)

```typescript
const FILLER_PHRASES = [
  // General acknowledgments (data collection steps)
  "Got it.",
  "Alright.",
  "Sure.",
  "Okay, perfect.",
  "Thank you.",

  // Action-step fillers (booking, lookup)
  "Let me check on that for you.",
  "One moment please.",
  "Let me take care of that."
];
```

### Architecture

```
Call Setup (parallel to greeting):
  ├─ Pre-synthesize all filler phrases via ElevenLabs REST API
  ├─ Store as Map<string, { audio: ArrayBuffer, durationMs: number }>
  └─ Ready before first user turn

On User Transcript Arrival:
  ├─ 1. Select contextual filler phrase
  │     ├─ Data collection steps → "Got it." / "Sure." / "Thank you."
  │     ├─ Action steps → "Let me check on that for you."
  │     └─ Randomize within category to avoid repetition
  │
  ├─ 2. IMMEDIATELY send filler audio to browser
  │     └─ sendToBrowser({ type: 'audio.data', audio: fillerAudio, sampleRate: 24000 })
  │
  └─ 3. Process orchestration IN PARALLEL
        ├─ processTurn()
        ├─ Build prompt
        ├─ response.create → LLM inference
        └─ Real response streams after filler finishes
```

### Implementation Details

**Where to synthesize:**
- Use ElevenLabs REST API (not WebSocket) at call initialization
- Endpoint: `POST /v1/text-to-speech/{voice_id}`
- Use same voice ID and model as conversation TTS
- Output format: `pcm_24000` (matches existing pipeline)
- Generate all phrases in parallel (~500ms total)

**Where to inject:**
- In `onFinalTranscript` callback (call-session.do.ts ~line 600)
- BEFORE calling `processUserTranscript()`
- Must set speaking state to prevent Deepgram barge-in on filler

**Phrase selection logic:**
```typescript
function selectFillerPhrase(step: Step, intent: string): string {
  // Action steps get specific fillers
  if (['book_appointment', 'reschedule_appointment', 'cancel_appointment',
       'lookup_appointments'].includes(step)) {
    return randomFrom(['Let me check on that for you.', 'One moment please.']);
  }

  // Data collection gets brief acknowledgments
  // Rotate to avoid repetition
  return randomFrom(['Got it.', 'Alright.', 'Sure.', 'Okay, perfect.', 'Thank you.']);
}
```

**Timing coordination:**
- Filler audio is ~400-800ms long
- If real response arrives before filler finishes → queue it, play after filler
- If filler finishes before real response → small silence gap (still better than 2-3s)
- Track filler playback state to prevent overlap

### Key Risks & Mitigations

| Risk | Mitigation |
|------|-----------|
| Filler + real response overlap | Queue real response, play after filler finishes |
| Filler during barge-in | Skip filler if user starts speaking again |
| Filler sounds robotic/repetitive | 5-8 variants, random selection, track last used |
| Filler plays but LLM errors | Watchdog still catches stuck responses |
| Extra cost (pre-synthesis) | ~50-80 characters × 8 phrases = ~500 chars per call (~$0.001) |

### Files to Modify

| File | Changes |
|------|---------|
| `call-session.do.ts` | Add filler cache, filler injection in `onFinalTranscript`, playback coordination |
| `elevenlabs-tts.client.ts` | Add static method for REST-based pre-synthesis (or new utility) |
| `providers/types.ts` | Add `FillerAudioCache` type |

---

## Solution 2: Single-Pass Acknowledge + Capture

### Concept

Eliminate the double LLM inference cycle by having the LLM generate BOTH a spoken acknowledgment AND a function call in a single response. The acknowledgment text streams to ElevenLabs immediately while the function call processes.

### How It Works

```
CURRENT (double inference):
  Response 1: LLM → capture_customer_data("John Smith") [no audio, ~1s]
  Response 2: LLM → "Great! What's your date of birth?" [audio streams, ~1s]
  Total: ~2-3s silence

NEW (single pass):
  Response 1: LLM → "Got it, John." [audio streams immediately, ~200ms]
                  + capture_customer_data("John Smith") [parallel]
  After function result:
  Response 2: LLM → "And what's your date of birth?" [~1s, but user already heard ack]
  Perceived: ~200ms to first audio
```

### Prompt Modification

Currently the LLM either speaks OR calls a function. We need it to do BOTH:

```
CURRENT per-response instruction:
  "Check if the patient already mentioned their full name in their last message.
   IF MENTIONED: IMMEDIATELY call capture_customer_data with the name.
   IF NOT MENTIONED: Ask for their full name warmly."

NEW per-response instruction:
  "Check if the patient already mentioned their full name in their last message.
   IF MENTIONED: First warmly acknowledge (e.g. 'Got it, John.'),
                 THEN call capture_customer_data with the name.
   IF NOT MENTIONED: Ask for their full name warmly."
```

### Critical Requirements

1. **OpenAI Realtime must support text + function call in same response**
   - Verify: Does the Realtime API allow mixed modalities (text/audio + function_call) in a single response?
   - If yes: This is the cleanest solution
   - If no: Fall back to Solution 1 (filler cache)

2. **ElevenLabs must receive text tokens BEFORE function call completes**
   - OpenAI streams text first, then function call arguments
   - ElevenLabs starts synthesizing from first text token
   - User hears "Got it, John" while function processes

3. **Continuation response must only ask the NEXT question**
   - After `sendFunctionResultInternal`, the continuation directive should be:
     "Ask the next question. Do NOT repeat acknowledgment."
   - Prevents double-acknowledgment: "Got it, John. Got it! What's your date of birth?"

### Implementation Details

**Prompt builder changes** (prompt-builder.ts):
- Modify extraction branches to include spoken acknowledgment before function call
- Use "acknowledge briefly, then call" language
- Keep acknowledgment under 5 words to minimize delay

**Continuation directive changes** (openai-voice.provider.ts → sendFunctionResultInternal):
- Change from: "Warmly acknowledge and ask the next question"
- Change to: "Ask the next question only. The patient has already been acknowledged."

**Testing required:**
- Verify OpenAI Realtime supports text + function_call in same response
- Test that text tokens stream before function call arguments
- Verify ElevenLabs receives text and starts audio before function processes

### Compatibility with Solution 1

Solutions 1 and 2 are **complementary, not exclusive**:
- Solution 1 (filler cache) covers the gap for ALL steps (including non-function-call steps)
- Solution 2 (single-pass) eliminates the double inference specifically for data collection
- Solution 1 is the safety net; Solution 2 is the optimization
- Both can coexist — if single-pass acknowledgment is fast enough, skip the filler

### Files to Modify

| File | Changes |
|------|---------|
| `orchestration/prompt-builder.ts` | Modify extraction branches in each data collection step |
| `providers/openai/openai-voice.provider.ts` | Update continuation directive in `sendFunctionResultInternal` |
| `call-session.do.ts` | Coordinate filler skip when single-pass acknowledgment detected |

---

## Solution 3: ElevenLabs TTS Optimization

### Concept

Optimize ElevenLabs configuration for minimum latency without sacrificing voice quality. These are pure configuration changes.

### Changes

**1. Add `optimize_streaming_latency` to WebSocket URL**

```typescript
// elevenlabs-tts.client.ts → buildUrl()
// CURRENT:
const params = new URLSearchParams({
  model_id: modelId,
  output_format: outputFormat,
  inactivity_timeout: String(INACTIVITY_TIMEOUT_S)
});

// NEW:
const params = new URLSearchParams({
  model_id: modelId,
  output_format: outputFormat,
  inactivity_timeout: String(INACTIVITY_TIMEOUT_S),
  optimize_streaming_latency: '3'  // 0-4, 3 = aggressive optimization
});
```

Levels:
- `0`: Default, no optimization
- `1`: ~50% latency improvement
- `2`: ~75% improvement
- `3`: Maximum optimization (recommended)
- `4`: Maximum + skip text normalizer (may mispronounce numbers/dates — NOT recommended for healthcare)

**Use level 3, NOT 4** — level 4 can mispronounce dates of birth and phone numbers.

**2. Enable `auto_mode` in BOS message**

```typescript
// elevenlabs-tts.client.ts → sendBOS()
const bos: any = {
  text: ' ',
  voice_settings: { ... },
  'xi-api-key': this.config.apiKey,
  generation_config: {
    chunk_length_schedule: [50, 100, 150, 200],
    auto_mode: true  // ADD THIS — uses sentence tokenizer for faster first audio
  }
};
```

**3. Use `try_trigger_generation: true` (already implemented)**

Already set in `sendText()` — good.

### Expected Impact

- Time-to-first-audio: ~300ms → ~100-150ms
- Cumulative across turns: saves ~150-300ms per response

### Files to Modify

| File | Changes |
|------|---------|
| `elevenlabs-tts.client.ts` | Add `optimize_streaming_latency` to URL, add `auto_mode` to BOS |

---

## Solution 4: Pre-cached Greeting Audio

### Concept

The greeting is 100% deterministic per agent configuration. Pre-synthesize it during call setup and serve instantly when the call connects — zero TTS latency for the first turn.

### How It Works

```
CURRENT:
Call connects → session.update → response.create → LLM inference (~1s) → TTS (~300ms) → audio
Total: ~1.3-1.8s before user hears greeting

NEW:
Call connects → IMMEDIATELY play pre-cached greeting audio
               → session.update (parallel, for subsequent turns)
Total: ~50ms before user hears greeting
```

### Implementation Details

**When to synthesize:**
- During `initializeVoiceProvider()` in call-session.do.ts
- Use ElevenLabs REST API with the same voice
- Generate greeting text from agent config (already available)

**Greeting text source:**
- `agentConfig.greeting` or build from `prompt-builder.ts` greeting case
- Example: "Thank you for calling [clinic name]. This is Emma, how can I help you today?"

**Play immediately on WebSocket connection:**
- Send pre-cached audio chunks via `sendToBrowser()` as the first message
- Skip the initial `response.create` for greeting

**State management:**
- Set `isAISpeaking = true` while greeting plays
- After greeting completes, set orchestration to `greeting` step (already done)
- Ready for user's first response

### Warm-up Benefit

While the pre-cached greeting plays (~2-3s of audio), use that time to:
- Complete OpenAI session configuration
- Warm up ElevenLabs WebSocket connection
- Initialize Deepgram ASR
- All providers ready before user starts speaking

### Files to Modify

| File | Changes |
|------|---------|
| `call-session.do.ts` | Add greeting pre-synthesis during init, play on connect |
| `elevenlabs-tts.client.ts` | Add static REST synthesis method |

---

## Solution 5: OpenAI Async Function Calling

### Concept

OpenAI's Realtime API introduced asynchronous function calling where the model **continues generating speech** while waiting for function call results. Instead of going silent during function processing, the model speaks naturally.

### How It Would Work

```
CURRENT (synchronous function calls):
LLM: [generates capture_customer_data] → STOPS SPEAKING
Backend: [processes function, 20-50ms]
Backend: [sends function result + response.create]
LLM: [new inference, 500-1500ms] → "What's your date of birth?"
Silence: ~1-2s

NEW (async function calls):
LLM: "Got it, John." [continues speaking] → capture_customer_data [sent async]
Backend: [processes function result in background]
LLM: "And what's your date of birth?" [from continuation, no silence]
Silence: ~0ms
```

### Research Required Before Implementation

1. **API availability**: Confirm `gpt-4o-realtime` or `gpt-4o-mini-realtime` supports async function calls
2. **Configuration**: How to enable async mode in `session.update`
3. **Result delivery**: How to send function results back while model is speaking
4. **Orchestration compatibility**: Can our step advancement work with async results?

### Architecture Impact

This is the most impactful solution but requires significant changes:
- `sendFunctionResultInternal` would no longer trigger `response.create`
- Orchestration state updates would happen while model is already speaking
- Step advancement needs to work mid-response
- `continuationType` architecture may need redesign

### Risk Assessment

| Risk | Severity | Mitigation |
|------|----------|-----------|
| API not yet available for Realtime | High | Verify before starting; fall back to Solutions 1+2 |
| Model speaks before validation completes | Medium | Only use async for data that validates instantly |
| Step advancement mid-response causes prompt conflicts | Medium | Queue next step, apply on next turn |
| Rollback complexity | Low | Keep sync path as fallback |

### Files to Modify

| File | Changes |
|------|---------|
| `providers/openai/openai-voice.provider.ts` | Async function call handling, modified `sendFunctionResultInternal` |
| `call-session.do.ts` | Async result processing, modified handleFunctionCall |
| `orchestration/orchestration.engine.ts` | Support mid-response state updates |

---

## Solution 6: Predictive Data Prefetching

### Concept

Start loading data that will be needed in upcoming steps BEFORE the user reaches those steps. When the user arrives at slot_selection, the appointment data is already loaded.

### Prefetch Opportunities

| When (Current Step) | What to Prefetch | Used At |
|---------------------|------------------|---------|
| `phone` step | Doctor availability for next 2 weeks | `slot_selection` |
| `dob` step | Patient record lookup (for returning patients) | `lookup_appointments` |
| `first_name` + `last_name` | Patient existence check | After `dob` |
| `scheduling_preference` captured | Filter available slots | `slot_selection` presentation |

### Architecture

```typescript
// In orchestration engine or call-session.do.ts
// After capturing data at certain steps, kick off prefetch

async function onDataCaptured(field: string, value: any, state: OrchestrationState) {
  // Standard processing
  const result = orchestrationEngine.processTurn(...)

  // Prefetch for upcoming steps (non-blocking)
  if (field === 'phone' && state.intent === 'BOOK') {
    prefetchDoctorAvailability(state.collectedData).catch(() => {});
  }

  if (field === 'dob' && ['RESCHEDULE', 'CANCEL', 'CHECK'].includes(state.intent)) {
    prefetchPatientAppointments(state.collectedData).catch(() => {});
  }
}
```

### Cache Strategy

```typescript
interface PrefetchCache {
  doctorAvailability?: {
    data: SlotData[];
    fetchedAt: number;
    expiresAt: number;  // 60s TTL
  };
  patientAppointments?: {
    data: AppointmentData[];
    fetchedAt: number;
    expiresAt: number;
  };
}
```

### Impact

- `slot_selection` step: saves ~500-2000ms (API call to booking service)
- `lookup_appointments` step: saves ~500-1500ms
- No impact on data collection steps (those are LLM-bound, not I/O-bound)

### Files to Modify

| File | Changes |
|------|---------|
| `call-session.do.ts` | Add prefetch triggers after data capture, prefetch cache |
| `services/booking/` | Add prefetch-compatible methods |
| `orchestration/orchestration.engine.ts` | Check cache before executing actions |

---

## Solution 7: Semantic TTS Caching

### Concept

Cache ElevenLabs audio output for phrases that repeat frequently across calls. Avoids re-synthesizing identical text.

### Cacheable Phrases

| Category | Examples | Frequency |
|----------|----------|-----------|
| Validation errors | "I didn't catch that date of birth. Could you repeat it?" | ~10-20% of turns |
| Step transitions | "And what's your date of birth?" | Every BOOK call |
| Confirmations | "Your appointment has been booked." | Every successful booking |
| Clarifications | "Are you a new or returning patient?" | Every BOOK call |
| Farewell | "Thank you for calling. Have a great day!" | Every call |

### Architecture

```typescript
// Keyed by exact text + voice ID + model ID
interface TTSCache {
  get(text: string, voiceId: string): CachedAudio | null;
  set(text: string, voiceId: string, audio: ArrayBuffer): void;
}

// In-memory for single DO instance, or R2 for cross-call persistence
```

### Cache Hit Rate Estimate

- ~30-40% of agent responses use near-identical phrasing
- With normalization (strip names, dates): ~50-60%
- With template-based caching (e.g., "And what's your {field}?"): ~70%

### Implementation Approach

**Phase 1: Exact match cache (simple)**
- Hash `text + voiceId + modelId`
- Store in DO instance memory (cleared on call end)
- Useful within a single call (retry phrases, farewell)

**Phase 2: Template cache (persistent)**
- Store in R2 with 24h TTL
- Key: `{voiceId}:{hash(text)}`
- Shared across calls with same agent/voice
- Useful for standard questions ("What's your date of birth?")

### Files to Modify

| File | Changes |
|------|---------|
| `call-session.do.ts` | TTS cache lookup before forwarding to ElevenLabs |
| `elevenlabs-tts.client.ts` | Cache integration for audio responses |
| New: `utils/tts-cache.ts` | Cache implementation |

---

## Solution 8: VAD Tuning Per Step

### Concept

The current VAD silence threshold is ~900ms for all steps. Some steps (yes/no answers, name responses) could use shorter thresholds, while others (describing symptoms) need longer patience.

### Current State

Already partially implemented via `StepDefinition` signal fields:
- `ignoreSpeechFinal`: Whether speech_final triggers flush
- `utteranceEndGraceMs`: Grace period after UtteranceEnd
- `hesitationTimeoutMs`: Also sets OpenAI `silence_duration_ms`

### Proposed Per-Step Tuning

| Step | Current silence_duration_ms | Proposed | Rationale |
|------|---------------------------|----------|-----------|
| `patient_type` | 900ms | 600ms | Yes/no answer, short response |
| `full_name` | 900ms | 700ms | Short, known response |
| `first_name` | 900ms | 600ms | Single word |
| `last_name` | 900ms | 600ms | Single word |
| `visit_reason` | 900ms | 1200ms | Descriptive, needs patience |
| `scheduling_preference` | 900ms | 1000ms | May think about schedule |
| `dob` | 900ms | 800ms | Recall, may hesitate between digits |
| `phone` | 900ms | 800ms | Recall, digit sequence |
| `final_confirmation` | 900ms | 500ms | Yes/no |
| `slot_selection` | 900ms | 700ms | Short selection |

### Impact

- Faster turn detection on short-answer steps: ~200-400ms saved
- Better patience on descriptive steps: fewer interruptions
- Net improvement: ~100-300ms average across all turns

### Files to Modify

| File | Changes |
|------|---------|
| `orchestration/flow-definitions.ts` | Update `hesitationTimeoutMs` per step |
| `call-session.do.ts` | Verify dual-provider sync applies new values |

---

## Implementation Phases

### Phase 1: Quick Wins (Week 1)

- [ ] **Solution 3**: ElevenLabs `optimize_streaming_latency=3` + `auto_mode=true`
- [ ] **Solution 8**: Per-step VAD tuning in flow-definitions.ts
- [ ] **Solution 4**: Pre-cached greeting audio

**Expected improvement:** ~200-500ms reduction in actual latency

### Phase 2: Core Latency Masking (Week 2-3)

- [ ] **Solution 1**: Pre-cached filler audio system
  - [ ] Filler phrase pre-synthesis at call setup
  - [ ] Filler injection in onFinalTranscript
  - [ ] Playback coordination (prevent overlap with real response)
  - [ ] Phrase rotation to avoid repetition
- [ ] **Solution 2**: Single-pass acknowledge + capture
  - [ ] Verify OpenAI Realtime supports text + function_call in same response
  - [ ] Modify prompt builder extraction branches
  - [ ] Update continuation directives
  - [ ] Test all data collection steps

**Expected improvement:** Perceived latency drops to ~200-400ms

### Phase 3: Advanced Optimizations (Week 4-5)

- [ ] **Solution 5**: Research OpenAI async function calling availability
  - [ ] If available: implement async function path
  - [ ] If not: optimize Solution 2 further
- [ ] **Solution 6**: Predictive data prefetching
  - [ ] Doctor availability prefetch at phone step
  - [ ] Patient lookup prefetch at dob step
- [ ] **Solution 7**: Semantic TTS caching
  - [ ] In-memory exact match cache
  - [ ] R2-backed template cache

**Expected improvement:** Actual latency drops to ~800-1200ms, perceived to ~200-400ms

---

## Measurement & Validation

### Metrics to Track

```typescript
interface LatencyMetrics {
  // Per-turn metrics
  userSpeechEndToFirstAudio_ms: number;      // End-to-end perceived latency
  userSpeechEndToFillerAudio_ms: number;      // Time to filler (if used)
  fillerEndToRealAudio_ms: number;            // Gap between filler and real response
  transcriptToResponseCreate_ms: number;      // Backend processing time
  responseCreateToFirstAudio_ms: number;      // OpenAI + TTS time
  functionCallChainDuration_ms: number;       // Double-inference overhead

  // Per-call aggregates
  averagePerceivedLatency_ms: number;
  p95PerceivedLatency_ms: number;
  fillerUsedCount: number;
  ttsCacheHitRate: number;
  prefetchHitRate: number;
}
```

### Logging Points

Already partially implemented in `openai-voice.provider.ts` (LATENCY logs). Extend with:

1. **Filler injection timing** — when filler audio sent vs when real response arrives
2. **TTS cache hit/miss** — track cache effectiveness
3. **Prefetch hit/miss** — track whether prefetched data was used
4. **Per-step latency** — breakdown by orchestration step

### Success Criteria

| Metric | Current | Target (Phase 1) | Target (Phase 3) |
|--------|---------|-------------------|-------------------|
| Perceived latency (avg) | ~2500ms | ~1500ms | ~400ms |
| Perceived latency (p95) | ~4000ms | ~2500ms | ~800ms |
| Actual latency (avg) | ~2500ms | ~2000ms | ~1000ms |
| First-turn (greeting) | ~1500ms | ~50ms | ~50ms |
| User frustration events | Frequent | Occasional | Rare |

---

## Technical Dependencies

| Solution | Depends On |
|----------|-----------|
| Solution 1 (filler) | ElevenLabs REST API for pre-synthesis |
| Solution 2 (single-pass) | OpenAI Realtime supporting text + function_call in same response |
| Solution 3 (EL config) | None — pure configuration |
| Solution 4 (greeting cache) | ElevenLabs REST API, agent greeting text |
| Solution 5 (async functions) | OpenAI Realtime async function calling support |
| Solution 6 (prefetch) | Booking service API |
| Solution 7 (TTS cache) | R2 storage (for persistent cache) |
| Solution 8 (VAD tuning) | None — pure configuration |

---

## Risk Register

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| Filler + real response audio overlap | Audio glitch | Medium | Queue real response, play after filler completes |
| Single-pass: LLM sometimes skips function call | Data not captured | Medium | Fallback to current flow if no function call detected |
| EL optimization level 3 degrades voice quality | Poor UX | Low | A/B test; fall back to level 2 |
| Greeting pre-cache uses wrong agent config | Wrong greeting | Low | Validate agent config before synthesis |
| Prefetched data stale by time it's used | Wrong slots shown | Medium | 60s TTL on prefetch cache, re-fetch if expired |
| Async function calls not yet available | Solution 5 blocked | High | Fall back to Solutions 1+2 |

---

## References

- [Sierra — Engineering low-latency voice agents](https://sierra.ai/blog/voice-latency)
- [Cresta — Engineering for Real-Time Voice Agent Latency](https://cresta.com/blog/engineering-for-real-time-voice-agent-latency)
- [GetStream — Speculative Tool Calling for Voice](https://getstream.io/blog/speculative-tool-calling-voice/)
- [Twilio — Core Latency in AI Voice Agents](https://www.twilio.com/en-us/blog/developers/best-practices/guide-core-latency-ai-voice-agents)
- [Gladia — Concurrent Pipelines for Voice AI](https://www.gladia.io/blog/concurrent-pipelines-for-voice-ai)
- [OpenAI — Realtime API Documentation](https://platform.openai.com/docs/guides/realtime)
- [OpenAI — Voice Agents Guide](https://platform.openai.com/docs/guides/voice-agents)
- [ElevenLabs — Latency Optimization](https://elevenlabs.io/docs/developers/best-practices/latency-optimization)
- [Picovoice — Streaming TTS for AI Agents](https://picovoice.ai/blog/streaming-text-to-speech-for-ai-agents/)
- [AssemblyAI — The 300ms Rule](https://www.assemblyai.com/blog/low-latency-voice-ai)
