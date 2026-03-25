# ⚡ Loqua Home Services Voice Agent

> A production-grade voice agent for home service companies that handles job booking via phone. The agent ("Alex") sounds like a calm, human service coordinator — not a robotic IVR system.

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Orchestration Engine](#orchestration-engine)
- [How It Works](#how-it-works)
- [Anti-Hallucination Pattern](#anti-hallucination-pattern)
- [Features](#features)
- [Key Files](#key-files)
- [Configuration](#configuration)
- [Safety Guardrails](#safety-guardrails)
- [Response Policies](#response-policies)
- [Data Validation](#data-validation)
- [Job Booking Flow](#job-booking-flow)
- [Testing](#testing)
- [Speech Recognition (Deepgram ASR)](#speech-recognition-deepgram-asr)
- [Text-to-Speech (ElevenLabs TTS)](#text-to-speech-elevenlabs-tts)
- [Recent Improvements](#recent-improvements-january--february-2026)

---

## Overview

### What We Built

A **deterministic, code-driven voice agent** for home service companies that:
- Sounds human — warm persona, natural pacing, acknowledges emotions
- Is safe — never diagnoses electrical issues or estimates pricing, never hallucinates data
- Is accurate — strict validation, explicit confirmation before actions
- Is resilient — handles confusion, frustration, errors gracefully

### Design Philosophy

> **The LLM generates language. Code controls behavior.**

The LLM does NOT decide:
- Conversation flow or step ordering
- Data validation rules
- Confirmation requirements
- Emotional tone or pacing
- Safety behavior

All of these are controlled by the **Orchestration Engine** — a deterministic, code-driven state machine that is the single source of truth.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         CUSTOMER PHONE CALL                               │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                          Browser Audio (24kHz PCM16)
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      CALL SESSION (Durable Object)                       │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  Audio Packet ──┬──────────────────────────────────────────────────      │
│                 │                                                         │
│    ┌────────────▼────────────┐     ┌──────────────────────────────┐     │
│    │  OpenAI Realtime API    │     │  Deepgram ASR (Parallel)     │     │
│    │  (VAD + LLM)            │     │  (Speech Recognition)        │     │
│    │                         │     │                              │     │
│    │  • Server VAD           │     │  • Streaming STT (nova-2)   │     │
│    │  • Function Calling     │     │  • Turn State Machine        │     │
│    │  • Text Generation      │     │  • Barge-In Detection        │     │
│    │  • Response Management  │     │  • Hesitation Tracking       │     │
│    └────────────┬────────────┘     └──────────────┬───────────────┘     │
│                 │                                  │                      │
│        text.delta / text.done              onBargeIn / onFinalTranscript │
│                 │                                  │                      │
│                 ▼                                  │                      │
│    ┌─────────────────────────┐                     │                     │
│    │  ElevenLabs TTS         │                     │                     │
│    │  (Optional, Parallel)   │                     │                     │
│    │                         │                     │                     │
│    │  • WebSocket Streaming  │                     │                     │
│    │  • PCM 24kHz Audio Out  │                     │                     │
│    │  • Mark-Based Sync      │                     │                     │
│    │  • Pre-Cached Greeting  │                     │                     │
│    └────────────┬────────────┘                     │                     │
│                 │                                  │                      │
│          audio chunks                              │                     │
│                 │     ┌────────────────────────────┘                      │
│                 ▼     ▼                                                   │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │              ORCHESTRATION ENGINE (Single Source of Truth)       │    │
│  ├──────────────────┬──────────────────┬───────────────────────────┤    │
│  │  Flow Control    │  Step Engine     │  Prompt Builder           │    │
│  │                  │                  │                           │    │
│  │  • Intent Lock   │  • Step Order    │  • Question Templates     │    │
│  │  • State Mgmt    │  • Validation    │  • Context Instructions   │    │
│  │  • Turn Count    │  • Data Capture  │  • Simplification Rules   │    │
│  │  • Confirmation  │  • Retry Logic   │  • Emotional Adaptation   │    │
│  └──────────────────┴──────────────────┴───────────────────────────┘    │
│                                                                          │
│  ┌──────────────────┬──────────────────┬───────────────────────────┐    │
│  │  Speech Control  │  Conversation    │  Response                  │    │
│  │  Engine          │  State Engine    │  Policy Engine             │    │
│  │                  │                  │                            │    │
│  │  • Turn State    │  • Emotion       │  • LISTEN_ONLY             │    │
│  │  • Barge-In      │  • Confusion     │  • CALM_ACKNOWLEDGE        │    │
│  │  • Hesitation    │  • Urgency       │  • REASSURE_THEN_ASK       │    │
│  │  • Confidence    │  • Repetition    │  • SIMPLE_CLARIFY          │    │
│  │  • Step Timing   │  • Frustration   │  • CONFIRM_SLOWLY          │    │
│  └──────────────────┴──────────────────┴───────────────────────────┘    │
│                                                                          │
│              ┌──────────────────────────────┐                           │
│              │    Browser WebSocket          │                           │
│              │  audio.data → playback        │                           │
│              │  mark → playback complete     │                           │
│              └──────────────────────────────┘                           │
│                                                                          │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         JOB SERVICE                                      │
│                        create_job │ lookup                               │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                           D1 DATABASE                                    │
│                    jobs │ technicians │ time_slots                       │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Orchestration Engine

The **Orchestration Engine** is the central coordinator that owns all state and flow control. It is the **single source of truth** for conversation state.

### Core Principles

1. **Backend controls the conversation flow** — steps are never skipped
2. **LLM only asks the NEXT required question** — no jumping ahead
3. **Structured data must be validated in code** — LLM cannot bypass validation
4. **No step may be skipped accidentally** — deterministic step progression
5. **Job actions require explicit confirmation** — confirmation gate before actions
6. **Graceful failure is mandatory** — escalation after repeated failures

### Key Components

| Component | Purpose |
|-----------|---------|
| `OrchestrationEngine` | Central coordinator - owns all state |
| `flow-definitions.ts` | Defines ordered step sequences for each flow |
| `step-engine.ts` | Advances steps, validates data, handles retries |
| `prompt-builder.ts` | Builds LLM instructions for current step |
| `confirmation-gate.ts` | Manages confirmation before critical actions |
| `intent-resolver.ts` | Detects and locks conversation intent |
| `validators.ts` | Validates captured data (phone, name, address, etc.) |

### State Structure

```typescript
interface OrchestrationState {
  sessionId: string;
  intent: 'BOOK_JOB' | 'UNKNOWN';
  intentLocked: boolean;          // Once locked, intent cannot change
  step: Step;                     // Current step in the flow
  previousStep?: Step;            // For back navigation
  collectedData: CollectedData;   // All captured customer data
  confirmation: ConfirmationState;
  retryCountByField: Record<string, number>;
  validationErrors: ValidationErrors;
  flowComplete: boolean;
  shouldEndCall: boolean;
  turnCount: number;
  needsEscalation: boolean;
}
```

### Flow Definitions

The system uses a single job booking flow:

**BOOK_JOB Flow:**
```
service_type → problem_description → full_name → service_address → phone →
preferred_time → slot_selection → final_confirmation →
create_job* → offer_additional_help → end_call
```

> **\*** = **Silent Steps** — Agent stays silent while backend processes the action. These steps execute without speaking, then resume conversation with success/failure message.

### Step Definitions

Each step has:
- `id` — Unique step identifier
- `collects` — Field(s) this step captures
- `questionTemplate` — Default question to ask
- `simplifiedQuestion` — Simpler version (used after retries)
- `validator` — Validation function to use
- `maxRetries` — Before escalation

Example:
```typescript
const STEP_DEFINITIONS = {
  service_address: {
    id: 'service_address',
    collects: 'service_address',
    questionTemplate: 'What is the address where you need the service?',
    simplifiedQuestion: 'What address should the electrician come to?',
    skippable: false,
    maxRetries: 3,
    validator: 'address'
  }
  // ...
};
```

---

## How It Works

### 1. Customer Calls → Audio Streams In
- WebSocket connection established to OpenAI Realtime API
- Parallel Deepgram ASR connection opened (if `DEEPGRAM_API_KEY` configured)
- Parallel ElevenLabs TTS connection opened (if `ELEVENLABS_API_KEY` configured)
- Audio packets are forwarded to providers simultaneously:
  - **OpenAI**: VAD + LLM reasoning (text-only mode when ElevenLabs active)
  - **ElevenLabs**: Text-to-speech synthesis (receives OpenAI text, generates audio)
  - **Deepgram**: Streaming speech-to-text + turn state + barge-in detection
  - **R2 Storage**: Recording for audit/playback

### 2. Orchestration Engine Processes Turn

On each user turn:
1. **Intent Resolution** — Detect intent (BOOK_JOB) and lock it
2. **Data Capture** — Process any captured data from LLM function calls
3. **Step Validation** — Validate captured data against step requirements
4. **Step Advancement** — Determine next required step
5. **Prompt Building** — Build instructions for LLM with current step's question
6. **Action Execution** — Execute job actions after confirmation

### 3. Step Enforcement

The orchestration engine enforces strict step ordering:
- LLM receives explicit instructions: "Ask ONLY this question"
- Out-of-order data capture is rejected
- Each step must complete before advancing

```typescript
// Step enforcement in prompt
⛔ CRITICAL RULES:
1. Ask ONLY the ONE question specified below.
2. Do NOT ask for information already collected.
3. Do NOT skip steps. The backend controls the flow.
```

### 4. Confirmation Gate

Before any job action:
1. All required data must be collected
2. Summary is presented: "You'd like to book [details], correct?"
3. Explicit "yes" required before action
4. Rejection → go back to correct field
5. If correction needed, clears downstream data and restarts from corrected field

### 5. Silent Steps (Action Execution)

During action execution, the agent stays silent while the backend processes:

| Silent Step | Purpose |
|-------------|---------|
| `create_job` | Create new service job record |

After silent execution:
- Success → Agent announces confirmation number and details
- Failure → Agent explains issue and offers alternatives
- Agent resumes conversation with next step (`offer_additional_help`)

### 7. Post-Action Follow-up

After every completed action:
1. Confirmation details provided (with confirmation number)
2. "Is there anything else I can help you with?"
3. Additional questions logged for service manager
4. Graceful farewell

### 8. Speech Control & Turn Detection (Deepgram)

When Deepgram is connected, the **SpeechControlEngine** manages an explicit turn state machine:

```
LISTENING → USER_SPEAKING → USER_HESITATING → USER_DONE → AGENT_SPEAKING
                                                              │
                                                         (barge-in?)
                                                              │
                                                         USER_SPEAKING
```

| Signal | Source | Action |
|--------|--------|--------|
| Interim transcript | Deepgram | Transition to USER_SPEAKING |
| 800ms gap between interims | Timer | Transition to USER_HESITATING |
| Final transcript (confidence >= 0.7) | Deepgram | Transition to USER_DONE, emit callback |
| Speech during AGENT_SPEAKING | Deepgram | Barge-in: cancel TTS, return to USER_SPEAKING |
| Hesitation timeout (step-aware) | Timer | Transition to USER_DONE |

### 9. Signal Extraction & Response Policy

The emotional layer runs alongside orchestration, driven by semantic keyword detection and event-driven updates:

| Signal | Examples |
|--------|----------|
| Emotion | "worried", "concerned", "scared", "stressed" |
| Frustration | "already told you", "again", "how many times" |
| Urgency | "emergency", "fire", "sparking", "smoke" |
| Affirmative | "yes", "correct", "that's right", "book it" |

Response policies adapt tone without changing flow:
- `REASSURE_THEN_ASK` — For anxious customers
- `SIMPLE_CLARIFY` — For confused customers
- `CONFIRM_SLOWLY` — For repetition/confirmation
- `ESCALATE_TO_HUMAN` — For high urgency/frustration

---

## Anti-Hallucination Pattern

LLMs hallucinate — they invent data, IDs, and values. The system is designed to account for this.

### Responsibility Matrix

| Task | LLM Does | Backend Does |
|------|----------|--------------|
| Data extraction | Extract user's words as-is | Parse, validate, match to internal data |
| Selection | Pass user's description | Match description to actual records |
| Validation | None | All validation in code |
| ID handling | Pass user-spoken identifiers | Map to internal IDs |

### Key Rules

1. **Never require LLM to produce internal identifiers**
   - No database IDs, foreign keys, or exact enum values
   - User says "the first one" → backend matches to slot ID

2. **Implement fallback matching in backend**
   ```
   ordinal ("the first one") → text match → partial match → ask for clarification
   ```

3. **Treat LLM output as untrusted user input**
   - Validate everything server-side
   - Never trust extracted data without validation

4. **Function tools capture what user SAID, not what system NEEDS**
   ```typescript
   // WRONG - requires LLM to produce exact ID
   capture_slot_selection(slot_id: string)

   // CORRECT - captures user's words
   capture_slot_selection(user_selection: string, ordinal?: number)
   // Backend matches "the morning one" or "first" to actual slot
   ```

---

## Features

### ✅ Deterministic Flow Control
- Steps are **never skipped** — backend enforces order
- Data is **validated in code** — not LLM guesswork
- Actions require **explicit confirmation** — no accidental job bookings

### ✅ Single Source of Truth
- `OrchestrationEngine` owns all conversation state
- No conflicting state trackers or services
- Consistent data across all components

### ✅ Graceful Error Recovery
- Simplified questions after retries
- Human escalation after repeated failures
- Connection error handling with retry UI

### ✅ Post-Action Follow-up
- Detailed confirmation after job booking
- "Anything else I can help with?"
- Additional questions logged for staff review

### ✅ Emotional Intelligence
| Scenario | Agent Behavior |
|----------|----------------|
| Customer anxious | Slows down, reassures first, then asks |
| Customer confused | Simplifies language, shorter sentences |
| Customer frustrated | Acknowledges frustration, offers human help |
| Customer confirms ("yes") | Proceeds immediately, no extra delay |
| Customer emotional but unclear | Just listens — "Okay..." — doesn't push |

### ✅ Emotional Inertia (Gradual Decay)
- Emotion escalates gradually: `neutral → anxious → distressed`
- Emotion decays naturally: 2-3 calm turns to return to neutral
- Prevents jarring tone shifts

---

## Key Files

### Orchestration Layer
| File | Purpose |
|------|---------|
| `orchestration/orchestration.engine.ts` | Central coordinator — single source of truth |
| `orchestration/types.ts` | State types, step types, collected data interface |
| `orchestration/flow-definitions.ts` | Step sequences for the job booking flow (BOOK_JOB) |
| `orchestration/step-engine.ts` | Step advancement, validation, retry logic |
| `orchestration/prompt-builder.ts` | Builds LLM instructions for each step |
| `orchestration/confirmation-gate.ts` | Manages confirmation before actions |
| `orchestration/intent-resolver.ts` | Intent detection and locking |
| `orchestration/validators.ts` | Data validation (phone, name, address) |

### Call Session
| File | Purpose |
|------|---------|
| `durable-objects/call-session.do.ts` | Main Durable Object — WebSocket handler |
| `providers/openai/openai-voice.provider.ts` | OpenAI Realtime API integration (VAD + LLM, text-only when ElevenLabs active) |
| `providers/elevenlabs/elevenlabs-tts.client.ts` | ElevenLabs WebSocket TTS client (optional, parallel audio synthesis) |
| `providers/deepgram/deepgram-asr.client.ts` | Deepgram streaming ASR client (optional, parallel STT) |
| `function-tools.ts` | LLM function definitions (capture_customer_data, etc.) |

### Speech & Conversation Intelligence
| File | Purpose |
|------|---------|
| `engine/speech-control.engine.ts` | Turn state machine, barge-in, hesitation (Deepgram) |
| `engine/conversation-state.engine.ts` | Tracks emotion, confusion, urgency per turn |
| `engine/response-policy.engine.ts` | Selects HOW to respond based on state |

### Services
| File | Purpose |
|------|---------|
| `services/job/job.service.ts` | Job creation and lookup operations |
| `services/job/job.factory.ts` | Factory pattern for provider selection (local/external) |
| `services/job/local-job.provider.ts` | D1 database implementation |
| `services/safety.service.ts` | Blocks electrical diagnoses, pricing estimates |

### Development Rules (`.claude/rules/`)
| File | Purpose |
|------|---------|
| `01-core-principle.md` | LLM generates language, code controls behavior |
| `02-anti-hallucination.md` | Patterns to prevent LLM from inventing data |
| `03-orchestration-engine.md` | State machine and flow control |
| `04-prompt-builder.md` | Rules for modifying voice agent prompts |
| `05-code-conventions.md` | TypeScript, imports, logger patterns |
| `06-feature-structure.md` | Feature directory structure |
| `07-speech-engine.md` | Speech engine boundaries, Deepgram ASR, dual-provider sync |
| `08-elevenlabs-tts.md` | ElevenLabs TTS integration, mark sync, pre-caching |

---

## Configuration

### Voice Settings (OpenAI Realtime API)
```typescript
{
  model: 'gpt-4o-realtime-preview-2024-12-17',
  voice: 'marin',          // Warm service coordinator persona
  modalities: ['text', 'audio'],  // Switched to ['text'] when ElevenLabs active
  temperature: 0.6,        // Minimum for realtime API
  turnDetection: {
    type: 'server_vad',
    threshold: 0.7,        // Higher threshold to reduce false triggers
    prefix_padding_ms: 300,
    silence_duration_ms: 1000,  // Wait longer for natural pauses
    create_response: false      // We control response timing
  }
}
```

> **Note:** When ElevenLabs TTS is active, `modalities` is switched to `['text']` via `setTextOnlyMode(true)`. OpenAI generates text only; ElevenLabs handles audio synthesis.

### Deepgram ASR Settings (Parallel Speech Recognition)
```typescript
// Initialized when DEEPGRAM_API_KEY is present (optional, non-fatal if absent)
{
  apiKey: env.DEEPGRAM_API_KEY,
  model: env.DEEPGRAM_MODEL || 'nova-2',
  sampleRate: 24000,          // Match browser audio format
  encoding: 'linear16',       // PCM 16-bit
  channels: 1,                // Mono
  interimResults: true,        // Streaming partial transcripts
  punctuate: true,             // Auto-punctuation
  smartFormat: true,           // Auto-format numbers, dates, currencies
  endpointing: 1000            // Silence detection (ms), adjustable per step
}
```

### Step-Aware Timing
```typescript
// StepDefinition fields that control hesitation tolerance:
interface StepDefinition {
  // ... existing fields ...
  allowHesitation?: boolean;       // Allow extra think-time
  hesitationTimeoutMs?: number;    // Custom timeout (ms)
}

// Examples:
// Address step: allowHesitation: true,  hesitationTimeoutMs: 3000
// Phone step:   allowHesitation: true,  hesitationTimeoutMs: 2500
// Greeting:    (default) 1500ms hesitation timeout
```

### Response Timing
```typescript
const RESPONSE_TIMING = {
  listenOnly: { min: 300, max: 400 },
  normal: { min: 400, max: 600 },
  emotional: { min: 600, max: 800 },
  confirmation: { min: 700, max: 900 },
  errorRecovery: { min: 600, max: 800 },
  distressed: { min: 800, max: 1000 },
  acknowledgementGap: { min: 300, max: 500 }
};
```

---

## Safety Guardrails

### Emergency Call Protection (Critical)

**The agent will NEVER hang up on a customer during an emergency.**

#### Forced Emergency Response
When `urgency === 'high'` is detected (dynamically, not hardcoded), the system:
1. **Bypasses** the normal job booking prompt entirely
2. **Sends ONLY** the emergency instruction to the LLM
3. **Forces** the agent to deliver the emergency message first

```typescript
// When urgency === 'high' (e.g., fire, sparking, smoke, burning smell):
// Agent says:
"I hear that you need urgent help. If there is an active fire, sparking,
or smoke, please hang up right now and call 911 - they can help you faster than I can.
If you're able to stay on the line and would like to continue with booking,
I'm here. What would you like to do?"
```

#### End Call Blocking
When the LLM attempts to call `end_call` during a high-urgency situation:
1. **Blocks** the end_call function
2. **Sends** safety response instead
3. **Logs** the blocked attempt for audit

### Electrical Safety (Code-Enforced)

| Concern | Solution |
|---------|----------|
| Electrical diagnoses | Hard-blocked — never diagnoses electrical issues remotely |
| Pricing estimates | Hard-blocked — never estimates costs or quotes |
| "You'll be fine" | Blocked — never gives false reassurance |
| DIY advice | Blocked — never recommends self-repair of electrical systems |
| Emergency detection | Detects urgency words (fire, sparking, smoke) → advises calling 911 |
| Premature call ending | Blocked during emergencies |

### Blocked Phrases
```typescript
const BLOCKED_PATTERNS = [
  /you('ll| will) be (fine|okay|alright)/i,
  /don't worry/i,
  /it's (probably )?nothing/i,
  /you should (try|just)/i,
  /sounds like (it's|you have|the problem is)/i,
  /that('ll| will) cost (about|around)/i,
  // ... more patterns
];
```

---

## Response Policies

### LISTEN_ONLY
- **Purpose**: Acknowledge emotion without advancing task
- **Trigger**: Emotion detected, no clear intent
- **Templates**: "Okay…", "I understand.", "Alright."

### CALM_ACKNOWLEDGE
- **Purpose**: Standard calm acknowledgment
- **Trigger**: Normal flow, no distress
- **Templates**: "Okay, I understand.", "That's alright.", "No problem at all."

### REASSURE_THEN_ASK
- **Purpose**: Extra reassurance before asking
- **Trigger**: Anxious or distressed customer
- **Templates**: "I'm here to help you.", "Take your time, no rush."

### SIMPLE_CLARIFY
- **Purpose**: Simplified language for confused customers
- **Trigger**: Confusion level 2, or error recovery
- **Templates**: "Let me make this simpler.", "Just one thing at a time."

### CONFIRM_SLOWLY
- **Purpose**: Slow, deliberate confirmation
- **Trigger**: Before job booking, or customer repeated themselves
- **Templates**: "Alright… just to confirm…", "Let me make sure I have this right…"

### ESCALATE_TO_HUMAN
- **Purpose**: Offer human transfer
- **Trigger**: High urgency, repeated failures, or frustration
- **Templates**: "I'd like to connect you with someone who can help directly."

---

## Data Validation

### Service Address
- Requires street address at minimum
- NEVER assumes or infers missing parts
- Validated for basic address structure

### Phone Number
- Must be 10 digits
- Asks for full number if incomplete
- Read back for confirmation

### Name
- Captured via `full_name` step (both first and last)
- Falls back to separate `first_name`/`last_name` if needed
- Validated against placeholder patterns

### Confirmation Rule
- Explicit "yes" required before any job action
- Pattern: "So that's [Service Type] at [Address] on [Day] at [Time], correct?"
- Wait for clear confirmation before calling `create_job`

---

## Job Booking Flow

### Book Job (BOOK_JOB_FLOW)
1. **service_type** — "What type of electrical service do you need?"
2. **problem_description** — "Can you describe the issue you're experiencing?"
3. **full_name** — "May I have your full name please?"
4. **service_address** — "What is the address where you need the service?"
5. **phone** — "What is the best phone number to reach you?"
6. **preferred_time** — "Do you have a preferred day or time?"
7. **slot_selection** — Present available time slots, capture selection
8. **final_confirmation** — Summary + "Is everything correct?"
9. **create_job** *(silent)* — Execute job creation
10. **offer_additional_help** — "Is there anything else I can help you with?"
11. **end_call** — Graceful farewell

---

## Testing

### Run Tests
```bash
cd api
npm test
```

### Test Scenarios
- ✅ Job booking flow with all steps
- ✅ Step enforcement (no skipping)
- ✅ Data validation (phone, name, address)
- ✅ Confirmation gate (yes/no/correction)
- ✅ Post-action follow-up
- ✅ Distressed customer handling
- ✅ Confused elderly user
- ✅ Repeated clarifications
- ✅ Silence and hesitation
- ✅ Affirmative responses during confirmation
- ✅ Emergency phrase detection

### Verify
- No hallucination of data
- Steps execute in correct order
- Correct pacing per emotional state
- Calm tone maintained
- Safe behavior (no electrical diagnoses or pricing estimates)

---

## Speech Recognition (Deepgram ASR)

The system uses **Deepgram Nova-2** as a parallel speech recognition provider alongside OpenAI's built-in VAD. This provides deterministic, code-controlled signals for turn management, barge-in detection, and hesitation handling.

### Why Parallel ASR?

OpenAI's Realtime API handles VAD + LLM + TTS in one pipeline, but provides limited control over speech timing decisions. Deepgram runs in parallel to give the backend precise, code-driven control over:

| Capability | OpenAI (existing) | Deepgram (new) |
|------------|-------------------|----------------|
| Speech-to-text | Internal (Whisper) | Streaming (Nova-2) |
| Turn detection | Server VAD (configurable) | Explicit state machine |
| Barge-in detection | Limited | 300ms cooldown + confidence-based |
| Hesitation handling | Fixed silence timeout | Per-step configurable timeouts |
| Confidence scoring | Not exposed | 0.0-1.0 per transcript + per word |

### Architecture: Input Signal Only

Deepgram is a **signal provider**, not a decision maker:

```
Browser Audio (24kHz PCM16)
    │
    ├──→ OpenAI Realtime API  (VAD, LLM, TTS, function calling)
    │
    ├──→ DeepgramASRClient    (streaming STT, structured events)
    │        │
    │        ▼
    │    SpeechControlEngine  (turn state machine, barge-in, timing)
    │        │
    │        ├── onFinalTranscript  → logging/comparison
    │        ├── onBargeIn          → cancel OpenAI TTS
    │        └── onError            → non-fatal logging
    │
    └──→ R2 Storage            (recording for audit)
```

### Turn State Machine

The `SpeechControlEngine` maintains an explicit 5-state turn machine:

| State | Meaning | Transition Trigger |
|-------|---------|-------------------|
| `LISTENING` | Waiting for user speech | Initial state / after USER_DONE |
| `USER_SPEAKING` | Interim transcript received | Deepgram interim event |
| `USER_HESITATING` | No new interim for 800ms | Interim gap timer fires |
| `USER_DONE` | Final transcript accepted | Confidence >= 0.7 final |
| `AGENT_SPEAKING` | TTS output active | VoiceProvider speaking callback |

### Barge-In Detection

When the user speaks while the agent is talking:
1. SpeechControlEngine detects speech activity during `AGENT_SPEAKING`
2. 300ms cooldown prevents false triggers from buffered audio
3. After cooldown, speech triggers `onBargeIn()` callback
4. Durable Object coordinates multi-provider shutdown:
   - `voiceProvider.cancelResponse()` — stop OpenAI text generation
   - `elevenLabsTTS?.interrupt()` — close ElevenLabs WS, schedule reconnect
   - Invalidate pending marks, reset speaking state immediately
5. Turn state returns to `USER_SPEAKING`

### Confidence Threshold

Final transcripts below **0.7 confidence** are rejected. The turn state returns to `LISTENING` and the system waits for a higher-quality utterance. This prevents low-quality transcripts from corrupting the orchestration flow.

### Graceful Degradation

Deepgram is **optional**. If `DEEPGRAM_API_KEY` is not configured or connection fails:
- The system continues with OpenAI's built-in VAD
- No barge-in detection from SpeechControlEngine (OpenAI handles its own)
- No parallel transcript logging
- Connection failure is **non-fatal** — logged as a warning, call continues

### Environment Configuration

```bash
# Required in .dev.vars (not checked in):
DEEPGRAM_API_KEY=your_api_key_here

# Optional (defaults to 'nova-2'):
DEEPGRAM_MODEL=nova-2
```

---

## Text-to-Speech (ElevenLabs TTS)

The system uses **ElevenLabs** as an optional, parallel TTS provider that replaces OpenAI's native audio generation with lower-latency voice synthesis.

### Why Parallel TTS?

OpenAI's Realtime API bundles LLM + TTS in one pipeline, but the audio generation adds latency. By splitting the pipeline — OpenAI generates **text only**, ElevenLabs converts to **audio** — we achieve faster time-to-first-audio.

| Metric | OpenAI TTS (default) | ElevenLabs TTS |
|--------|---------------------|----------------|
| Time-to-first-audio | ~1.5-2.5s | ~1.0-1.5s |
| Pre-cached greeting | N/A (LLM-generated) | ~50ms (REST pre-synthesis) |
| Voice quality | Good | Configurable (stability, similarity, speed) |
| Barge-in recovery | Automatic | Interrupt + reconnect (~500ms) |

### How It Works

```
OpenAI Realtime API (text-only mode)
        │
        ├─ response.text.delta ──→ elevenLabsTTS.sendText()
        ├─ response.text.done  ──→ elevenLabsTTS.flush()
        └─ response.audio.delta ──→ SUPPRESSED
                                          │
                                    ElevenLabs WebSocket
                                          │
                                    PCM 24kHz audio chunks
                                          │
                                    Browser WebSocket
                                          │
                                    mark returned on playback complete
```

1. **Text-Only Mode** — When ElevenLabs is active, OpenAI is switched to `modalities: ['text']`. It generates text only, no audio.
2. **Streaming Text** — OpenAI streams text tokens via `response.text.delta`. Each token is forwarded to ElevenLabs `sendText()`.
3. **Flush** — When OpenAI finishes (`response.text.done`), ElevenLabs is flushed to generate remaining audio.
4. **Audio Delivery** — ElevenLabs streams PCM audio chunks back, which are sent to the browser.
5. **Mark Sync** — After all audio is generated, a mark is sent to the browser. When playback finishes, the browser returns the mark, signaling turn completion.

### Pre-Cached Greeting

The greeting is synthesized via **REST API** during initialization, in parallel with provider setup:
- Greeting audio available in ~50ms (pre-cached) vs ~1.5s (LLM inference + TTS)
- Sent to browser in 4800-byte chunks (~100ms at 24kHz)
- If REST synthesis fails, the system falls back to LLM-generated greeting

### Mark-Based Playback Synchronization

Audio playback completion is tracked via **marks** — named events that flow through the pipeline:

1. **Generation done** → Durable Object creates mark (`el-response-{N}`)
2. **Mark sent to browser** → queued after final audio chunk
3. **Browser returns mark** → playback complete
4. **State reset** → speaking state cleared, ready for next turn

**Stale Mark Protection:** After barge-in, old marks from interrupted responses are invalidated to prevent corrupted state.

### Barge-In Handling

When the user interrupts (detected by Deepgram):
1. Invalidate pending ElevenLabs marks
2. Stop OpenAI text generation (`cancelResponse()`)
3. Interrupt ElevenLabs (`interrupt()` — closes WebSocket, schedules reconnect)
4. Reset speaking state immediately (don't wait for mark)

### Graceful Degradation

ElevenLabs is **optional**. If `ELEVENLABS_API_KEY` is not configured or connection fails:
- OpenAI generates both text AND audio (default behavior)
- No mark-based synchronization needed (OpenAI handles its own audio)
- Connection failure is **non-fatal** — logged as warning, call continues

### Environment Configuration

```bash
# Required in .dev.vars (not checked in):
ELEVENLABS_API_KEY=your_api_key_here
ELEVENLABS_VOICE_ID=your_voice_id_here

# Optional:
ELEVENLABS_MODEL=eleven_flash_v2_5  # default
```

### Voice Settings

```typescript
{
  stability: 0.5,           // 0-1, voice consistency
  similarityBoost: 0.75,    // 0-1, voice similarity to original
  speed: 1.0                // 0.5-2.0, playback speed
}
```

### WebSocket Settings

| Setting | Value | Notes |
|---------|-------|-------|
| `inactivity_timeout` | 180s | Max allowed (default 20s too short for voice agent) |
| `chunk_length_schedule` | [50, 75, 100, 150] | Controls audio generation chunking |
| `output_format` | pcm_24000 | 24kHz PCM 16-bit, matches browser format |

### Cost

ElevenLabs charges per 1000 characters (Scale plan: $0.18/1k chars). Character count is tracked per session via `getCharactersSent()` for cost attribution.

---

## Recent Improvements (January & February 2026)

### ElevenLabs TTS Integration (February 2026)
- **Parallel TTS provider** — ElevenLabs runs alongside OpenAI for lower-latency audio synthesis
- **Text-only mode** — OpenAI switched to text-only when ElevenLabs active, reducing OpenAI response time
- **Pre-cached greeting** — Greeting synthesized via REST during init (~50ms vs ~1.5s)
- **Mark-based synchronization** — Playback completion tracked via marks returned from browser
- **Stale mark protection** — Interrupted response marks invalidated to prevent state corruption
- **WebSocket streaming** — Real-time text-to-audio via ElevenLabs WebSocket with `chunk_length_schedule`
- **Barge-in coordination** — Multi-provider shutdown: OpenAI cancel + ElevenLabs interrupt + mark invalidation
- **Graceful degradation** — Falls back to OpenAI TTS if ElevenLabs unavailable
- **Cost tracking** — Per-session character counting for cost attribution
- **continuationType architecture** — Steps define `brief`, `present`, or `silent` response behavior

### Deepgram ASR Integration (February 2026)
- **Parallel speech recognition** — Deepgram Nova-2 runs alongside OpenAI for deterministic turn control
- **SpeechControlEngine** — New turn state machine (LISTENING/USER_SPEAKING/USER_HESITATING/USER_DONE/AGENT_SPEAKING)
- **Barge-in detection** — User interruptions detected via Deepgram with 300ms cooldown to prevent false triggers
- **Step-aware hesitation** — Per-step configurable timeouts (e.g., address gets 3000ms think-time)
- **Confidence thresholding** — Transcripts below 0.7 confidence rejected to reduce noise
- **Event-driven state tracking** — ConversationStateEngine refactored from heuristic-based to event-driven signals
- **Graceful degradation** — System continues without Deepgram if API key missing or connection fails

### Tone & Conversation Quality (January 2026)
- **Human-like prompts** — Removed robotic phrasing, added conversational examples
- **Emotional context integration** — Agent adapts tone based on detected emotion/confusion
- **SSML pause optimization** — Better pacing with natural pauses between phrases

### Flow Improvements (January 2026)
- **Silent steps** — Agent stays quiet during backend processing (job creation, etc.)
- **Anti-hallucination patterns** — Strict backend validation, LLM captures user words only
- **Intent locking** — Once detected, intent cannot change mid-call

### Architecture (January 2026)
- **`.claude/rules/` directory** — Governance documents for AI-assisted development
- **Job service refactor** — Factory pattern for provider selection (local/external)
- **Enhanced validators** — Improved phone, name, address, and slot validation

---

## Future Improvements

### Planned
- [ ] SOC 2 certification
- [ ] Multi-language support (Spanish, Mandarin)
- [ ] SMS confirmation follow-up
- [ ] Analytics dashboard (completion rates, drop-offs)
- [ ] Service area / zip code validation

### Architecture Ready For
- [ ] Multi-party calls (property manager calling for tenant)
- [ ] Custom personas per service company
- [ ] Voice biometrics for customer verification
- [x] ~~ElevenLabs TTS integration~~ — **Implemented** (February 2026)
- [ ] Telephony relay server (8kHz mulaw audio format support in Deepgram client)
- [ ] Per-agent voice selection (ElevenLabs voice ID from agent config)
- [ ] Re-enable pre-cached filler audio (infrastructure built, currently disabled)

---

## License

Proprietary — Loqua Inc.

---

*Last updated: February 26, 2026*
