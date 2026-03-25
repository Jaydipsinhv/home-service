# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Loqua is a **multi-trade home services voice agent** ("Alex") that handles job booking via phone. Supports any home service trade (electrical, plumbing, HVAC, etc.) — adding a new trade requires only seed data. Built on Cloudflare Workers with real-time voice AI capabilities.

**Tech Stack:** Cloudflare Workers (Wrangler), Hono v4, TypeScript (ES2022 ESM), D1 (SQLite), R2 storage, Durable Objects + WebSocket, OpenAI Realtime API / Google Gemini, ElevenLabs TTS, Deepgram ASR, Zod validation.

## Commands

All commands run from the `api/` directory:

```bash
npm run dev          # Start local dev server (port 8787)
npm run deploy       # Deploy to Cloudflare
npm run typecheck    # TypeScript check
npm test             # Run tests (vitest)
npm run test:watch   # Run tests in watch mode
npm run test:coverage # Run tests with coverage
npm run db:init      # Initialize local D1 database
npm run db:reset     # Reset local database
```

## Architecture

### Core Design Philosophy

> **The LLM generates language. Code controls behavior.**

The LLM does NOT decide conversation flow, step ordering, data validation, or safety behavior. All controlled by the **Orchestration Engine** - a deterministic, code-driven state machine.

### LLM vs Backend Responsibility (Anti-Hallucination Pattern)

- LLM extracts user's words as-is; backend parses, validates, matches to internal data
- Never require LLM to produce internal IDs, keys, or enum values
- Treat LLM output as untrusted user input - validate everything server-side
- Backend implements fallback matching: ordinal → text → partial match → clarification

### Feature-Based Structure

```
api/src/features/{feature-name}/
├── routes/index.ts      # Hono route handlers
├── service/index.ts     # Business logic (extends BaseService)
├── repository/index.ts  # Database access (extends BaseRepository)
├── schema/index.ts      # Zod validation schemas
└── types.ts             # TypeScript definitions
```

**Features:** auth, organizations, users, agents, entities, widget, call-session, trades

### Orchestration Engine (Voice Agent Core)

Located in `api/src/features/call-session/orchestration/`:

| File | Purpose |
|------|---------|
| `orchestration.engine.ts` | Central coordinator - owns all state |
| `flow-definitions.ts` | Step sequences + FlowResolver (DB-driven or hardcoded fallback) |
| `step-engine.ts` | Step advancement, validation, retry logic |
| `prompt-builder.ts` | Builds LLM instructions for current step |
| `template-interpolator.ts` | `{{variable}}` replacement for DB prompt templates |
| `confirmation-gate.ts` | Manages confirmation before job booking actions |
| `intent-resolver.ts` | Intent detection — hardcoded + dynamic trade keywords |
| `validators.ts` | Data validation (phone, name, address) |
| `types.ts` | OrchestrationState, Step, CollectedData types |

### Call Session Components

Located in `api/src/features/call-session/`:

- `durable-objects/` - CallSession Durable Object (WebSocket handler)
- `providers/openai/` - OpenAI Realtime API integration
- `providers/elevenlabs/` - ElevenLabs TTS (optional, parallel audio synthesis)
- `providers/deepgram/` - Deepgram ASR (optional, parallel speech recognition)
- `providers/gemini/` - Gemini voice integration
- `engine/` - Conversation state, speech control, and response policy engines
- `services/job/` - Job booking and availability operations
- `services/trade-context.service.ts` - TradeContext: loads trade config for a session
- `services/service-matching.service.ts` - Matches customer text to trades/services

### Trades Feature (Multi-Trade Data Layer)

Located in `api/src/features/trades/`:

```
trades/
├── routes/index.ts                          # 18 REST endpoints (catalog, org config, workers, prompts)
├── service/
│   ├── trades-catalog.service.ts            # Read-only trade catalog
│   ├── organization-config.service.ts       # Org trades + services CRUD
│   ├── workers.service.ts                   # Workers + trade assignments CRUD
│   └── prompts.service.ts                   # Prompt override CRUD
├── repository/
│   ├── trades.repository.ts                 # System trade catalog
│   ├── service-catalog.repository.ts        # Service categories + catalog
│   ├── flow-steps.repository.ts             # trade_flow_steps (DB-driven flows)
│   ├── prompt-templates.repository.ts       # 3-tier prompt resolution
│   ├── organization-trades.repository.ts    # Which trades an org offers
│   ├── organization-services.repository.ts  # Org service offerings
│   └── workers.repository.ts               # Workers + worker_trades
├── schema/index.ts                          # Zod validation schemas
└── types.ts                                 # DB row interfaces
```

**Key pattern:** Prompt resolution is 3-tier — org override → trade-specific → universal (trade_id=NULL).

### Base Classes

- **BaseService** (`api/src/shared/base/base.service.ts`): Provides `successResponse()`, `errorResponse()`, access to `this.user`, `this.body`
- **BaseRepository** (`api/src/shared/base/base.repository.ts`): Provides `executeQuery()` with D1 database access

## Code Conventions

### Imports
Always use `.js` extension for local imports (ESM requirement):
```typescript
import { BaseService } from '../../../shared/base/base.service.js';
```

### Logger Pattern
```typescript
const FILE = 'features/{feature}/service/index.ts';
const logger = createLogger(FILE);
logger.info('methodName', 'Message');
logger.error('methodName', error as Error, { context });
```

### TypeScript
- `strict: false` in tsconfig (don't change)
- Use Zod for runtime validation, TypeScript for compile-time
- Always return `this.successResponse()` / `this.errorResponse()` from services

## Prompt Builder Rules

**CRITICAL:** When modifying `prompt-builder.ts`, ONLY modify the specific case/step you are working on. Each case in `getStepInstructions()` is independent - do NOT touch other cases.

Available step cases: `greeting`, `clarify_intent`, `trade_selection`, `service_type`, `problem_description`, `full_name`, `first_name`, `last_name`, `phone`, `service_address`, `preferred_time`, `slot_selection`, `final_confirmation`, `create_job`, `offer_additional_help`, `end_call`, `escalate`

## Environment

Required in `api/.dev.vars`:
- JWT_SECRET
- OPENAI_API_KEY
- ELEVENLABS_API_KEY (optional - enables ElevenLabs TTS)
- ELEVENLABS_VOICE_ID (optional - required if API key set)
- GEMINI_API_KEY (optional)
- ALLOWED_ORIGINS
- API_BASE_URL

See `api/wrangler.toml` for all bindings and environment config.

## Rules

Strict development patterns are documented in `.claude/rules/`:

| Rule | Description |
|------|-------------|
| [01-core-principle.md](.claude/rules/01-core-principle.md) | LLM generates language, code controls behavior |
| [02-anti-hallucination.md](.claude/rules/02-anti-hallucination.md) | Prevent LLM from inventing data |
| [03-orchestration-engine.md](.claude/rules/03-orchestration-engine.md) | State machine and flow control |
| [04-prompt-builder.md](.claude/rules/04-prompt-builder.md) | Rules for modifying prompts |
| [05-code-conventions.md](.claude/rules/05-code-conventions.md) | TypeScript, imports, patterns |
| [06-feature-structure.md](.claude/rules/06-feature-structure.md) | Feature directory structure |
| [07-speech-engine.md](.claude/rules/07-speech-engine.md) | Speech engine boundaries, Deepgram ASR, dual-provider sync |
| [08-elevenlabs-tts.md](.claude/rules/08-elevenlabs-tts.md) | ElevenLabs TTS integration, mark sync, pre-caching |

## Database & Seed Data

Seed data files (run in order after `schema.sql`):
1. `api/schemas/seed-trades.sql` — 12 trades, service categories, service catalog
2. `api/schemas/seed-flows.sql` — Universal flow steps + prompt templates
3. `api/schemas/seed-org-example.sql` — Template for onboarding a new org

**Adding a new trade:** Insert into `trades`, `service_categories`, `service_catalog` tables. No code changes needed.

**Onboarding a new org:** Copy `seed-org-example.sql`, enable trades via `organization_trades`, add services with `match_keywords`, create workers + entities.

## Key Documentation

- `VOICE_AGENT_DOCS.md` - Detailed voice agent architecture and flows
- `api/schemas/prompts/` - System prompts
- `documents/` - Project documentation
