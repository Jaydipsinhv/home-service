# Home Service

**Multi-trade home services voice agent** that handles job booking, appointment management, and customer interactions via phone — powered by real-time voice AI.

Home Service's voice agent ("Alex") can book jobs, look up appointments, reschedule, and cancel — for any home service trade (electrical, plumbing, HVAC, etc.). Adding a new trade requires only seed data, no code changes.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | [Cloudflare Workers](https://workers.cloudflare.com/) |
| Framework | [Hono](https://hono.dev/) v4 |
| Language | TypeScript (ES2022 ESM) |
| Database | [D1](https://developers.cloudflare.com/d1/) (SQLite) |
| Storage | [R2](https://developers.cloudflare.com/r2/) (call recordings, transcripts) |
| Real-time | [Durable Objects](https://developers.cloudflare.com/durable-objects/) + WebSocket |
| Voice AI | OpenAI Realtime API, Google Gemini |
| TTS | ElevenLabs (optional, parallel audio synthesis) |
| ASR | Deepgram (optional, parallel speech recognition) |
| Validation | Zod |
| Auth | JWT (Jose) |
| Testing | Vitest |

## Architecture

### Core Design Philosophy

> **The LLM generates language. Code controls behavior.**

The LLM does NOT decide conversation flow, step ordering, data validation, or safety behavior. All behavior is controlled by a **deterministic orchestration engine** — a code-driven state machine that tells the LLM what to say, what tools to call, and when to advance.

### How a Call Works

```
Browser/Phone → WebSocket → Durable Object (CallSession)
                                 ↓
                          Orchestration Engine
                          ┌─────────────────┐
                          │  Flow Resolver   │ → Step sequence
                          │  Step Engine     │ → Next step logic
                          │  Prompt Builder  │ → LLM instructions
                          │  Validators      │ → Data validation
                          │  Confirmation    │ → Pre-action gate
                          └─────────────────┘
                                 ↓
                          Voice Provider (OpenAI / Gemini)
                                 ↓
                          Audio ↔ Customer
```

### Anti-Hallucination Pattern

- LLM extracts user's words as-is; backend parses, validates, and matches to internal data
- LLM never produces internal IDs, keys, or enum values
- All LLM output is treated as untrusted user input — validated server-side
- Backend implements fallback matching: ordinal → text → partial match → clarification

### Feature-Based Structure

```
api/src/features/
├── auth/              # Authentication (JWT, roles)
├── organizations/     # Multi-tenant org management
├── users/             # User accounts
├── agents/            # Agent configuration
├── entities/          # Workers, service areas
├── trades/            # Multi-trade catalog & config
├── call-session/      # Voice call handling (core)
│   ├── durable-objects/   # WebSocket session management
│   ├── orchestration/     # State machine, flow engine
│   ├── providers/         # OpenAI, Gemini, ElevenLabs, Deepgram
│   ├── engine/            # Speech control, conversation state
│   └── services/          # Job booking, trade context
├── widget/            # Embeddable call widget
└── dashboard/         # Dashboard API
```

Each feature follows the pattern:
```
feature/
├── routes/index.ts        # Hono route handlers
├── service/index.ts       # Business logic (extends BaseService)
├── repository/index.ts    # Database access (extends BaseRepository)
├── schema/index.ts        # Zod validation schemas
└── types.ts               # TypeScript definitions
```

## Getting Started

### Prerequisites

- Node.js 18+
- npm or yarn
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/) (installed as dev dependency)

### Setup

```bash
# Clone the repo
git clone <repo-url>
cd HomeService

# Install dependencies
cd api
npm install

# Create environment file
cp .dev.vars.example .dev.vars
# Fill in required keys (see Environment section below)

# Initialize the database
npm run db:init

# Start the dev server
npm run dev
```

The server runs at `http://localhost:8787`. Open `http://localhost:8787/test` for the voice call test interface.

### Environment Variables

Create `api/.dev.vars` with:

```env
# Required
JWT_SECRET=your-jwt-secret
OPENAI_API_KEY=sk-...
ALLOWED_ORIGINS=http://localhost:8787
API_BASE_URL=http://localhost:8787

# Optional — enables ElevenLabs TTS
ELEVENLABS_API_KEY=...
ELEVENLABS_VOICE_ID=...

# Optional — enables Gemini voice
GEMINI_API_KEY=...

# Optional — enables Deepgram ASR
DEEPGRAM_API_KEY=...
```

## Commands

All commands run from the `api/` directory:

| Command | Description |
|---------|-------------|
| `npm run dev` | Start local dev server (port 8787) |
| `npm run deploy` | Deploy to Cloudflare |
| `npm run typecheck` | TypeScript type checking |
| `npm test` | Run tests |
| `npm run test:watch` | Run tests in watch mode |
| `npm run test:coverage` | Run tests with coverage |
| `npm run db:init` | Initialize local D1 database |

## Database

### Schema & Seed Data

Run seed files in order after `schema.sql`:

1. `api/schemas/seed-trades.sql` — 12 trades, service categories, service catalog
2. `api/schemas/seed-flows.sql` — Universal flow steps + prompt templates
3. `api/schemas/seed-org-example.sql` — Template for onboarding a new org

### Adding a New Trade

Insert into `trades`, `service_categories`, and `service_catalog` tables. No code changes required.

### Onboarding a New Organization

1. Copy `api/schemas/seed-org-example.sql`
2. Enable trades via `organization_trades`
3. Add services with `match_keywords`
4. Create workers and entities

### Schema Migrations

Schema changes use migration files (never drop/recreate):

```bash
# Create migration
# api/schemas/migrations/YYYY-MM-DD_description.sql

# Run migration
npx wrangler d1 execute home-services-db --local --file=schemas/migrations/2026-03-17_add-column.sql
```

## Voice Agent Flows

### BOOK_JOB Flow
```
greeting → service_type → problem_description → full_name → phone
→ service_address → preferred_time → slot_selection → final_confirmation
→ create_job → offer_additional_help → end_call
```

### MANAGE_APPOINTMENT Flow
```
appointment_lookup → appointment_select → appointment_action
→ [reschedule branch] reschedule_time → reschedule_slot_selection
    → confirm_reschedule → execute_reschedule
→ [cancel branch] confirm_cancel → execute_cancel
→ appointment_post_action → end_call
```

## Deployment

```bash
cd api
npm run deploy
```

Deploys to Cloudflare Workers. See `api/wrangler.toml` for environment-specific configuration.

## Documentation

- [CLAUDE.md](CLAUDE.md) — Development guide and code conventions
- [VOICE_AGENT_DOCS.md](VOICE_AGENT_DOCS.md) — Detailed voice agent architecture
- [documents/](documents/) — Additional project documentation

## License

Proprietary. All rights reserved.
