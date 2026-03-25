# Home Services API

Backend API for a **home services voice agent ("Alex")** that handles job booking via phone calls. Supports 12+ trades (Electrical, Plumbing, HVAC, and more). Built on Cloudflare Workers with real-time voice AI.

## Tech Stack

- **Runtime:** Cloudflare Workers (Wrangler)
- **Framework:** Hono v4
- **Language:** TypeScript (ES2022, ESM)
- **Database:** Cloudflare D1 (SQLite)
- **Storage:** Cloudflare R2 (call recordings)
- **Real-time:** Durable Objects + WebSocket
- **Voice AI:** OpenAI Realtime API / Google Gemini
- **TTS:** ElevenLabs (optional, low-latency)
- **ASR:** Deepgram (optional, parallel recognition)
- **Validation:** Zod
- **Testing:** Vitest

## Getting Started

### Prerequisites

- Node.js 18+
- Wrangler CLI (`npm install -g wrangler`)
- Cloudflare account (for deployment)

### Setup

1. Install dependencies:
   ```bash
   cd api
   npm install
   ```

2. Create `.dev.vars` with required secrets:
   ```
   JWT_SECRET=your-jwt-secret
   OPENAI_API_KEY=sk-...
   ALLOWED_ORIGINS=http://localhost:3000
   API_BASE_URL=http://localhost:8787
   ```

   Optional providers:
   ```
   ELEVENLABS_API_KEY=...          # Enables ElevenLabs TTS
   ELEVENLABS_VOICE_ID=...        # Required if API key set
   GEMINI_API_KEY=...             # Enables Gemini voice
   DEEPGRAM_API_KEY=...           # Enables parallel ASR
   ```

3. Initialize the database:
   ```bash
   npm run db:init
   ```

4. Start development server:
   ```bash
   npm run dev
   ```

   Server runs at `http://localhost:8787`.

## Commands

```bash
npm run dev              # Start local dev server (port 8787)
npm run deploy           # Deploy to Cloudflare
npm run typecheck        # TypeScript type check
npm test                 # Run tests (vitest)
npm run test:watch       # Tests in watch mode
npm run test:coverage    # Tests with coverage report
npm run db:init          # Initialize local D1 database
npm run db:reset         # Reset local database
```

## Project Structure

```
api/
├── app.ts                    # Hono app setup, route registration
├── wrangler.toml             # Cloudflare Workers config & bindings
├── vitest.config.ts          # Test configuration
├── schemas/
│   ├── schema.sql            # Main database schema
│   ├── seed-trades.sql       # Trade catalog seed data (12 trades, 47+ services)
│   ├── seed-flows.sql        # Flow steps + prompt templates
│   ├── migrations/           # Incremental DB migrations
│   └── prompts/              # System prompts for voice agent
└── src/
    ├── types/                # Global type definitions (Env, Context, Auth)
    ├── middleware/            # Auth, CORS, validation, super-admin
    ├── shared/base/          # BaseService, BaseRepository
    ├── utils/                # Logger, JWT, password, pricing
    └── features/             # Feature modules (see below)
```

### Features

Each feature follows a standard structure:

```
api/src/features/{feature}/
├── routes/index.ts      # Hono route handlers
├── service/index.ts     # Business logic (extends BaseService)
├── repository/index.ts  # Database access (extends BaseRepository)
├── schema/index.ts      # Zod validation schemas
└── types.ts             # TypeScript type definitions
```

| Feature | Description |
|---------|-------------|
| `auth` | Login, signup, JWT token management |
| `organizations` | Organization management (super admin) |
| `users` | User management within organizations |
| `agents` | Voice agent configurations |
| `entities` | Business entities (campaigns, phone lines) |
| `dashboard` | Analytics and call statistics |
| `widget` | Public widget endpoints (no auth required) |
| `call-session` | Voice call handling (special structure, see below) |

### Call Session (Voice Agent Core)

The `call-session` feature has a specialized structure for real-time voice processing:

```
api/src/features/call-session/
├── durable-objects/         # CallSession Durable Object (WebSocket handler)
├── orchestration/           # State machine, flow control, prompts
│   ├── orchestration.engine.ts   # Central coordinator — owns all state
│   ├── flow-definitions.ts       # Step sequences per intent (BOOK_JOB)
│   ├── step-engine.ts            # Step advancement, validation, retries
│   ├── prompt-builder.ts         # Builds LLM instructions for current step
│   ├── confirmation-gate.ts      # Confirmation before job booking
│   ├── intent-resolver.ts        # Intent detection and locking
│   ├── validators.ts             # Data validation (phone, name, address)
│   └── types.ts                  # OrchestrationState, Step, CollectedData
├── engine/                  # Conversation state, speech control, response policies
├── providers/
│   ├── openai/              # OpenAI Realtime API integration
│   ├── gemini/              # Google Gemini voice integration
│   ├── elevenlabs/          # ElevenLabs TTS (optional, parallel audio)
│   └── deepgram/            # Deepgram ASR (optional, parallel recognition)
├── services/
│   ├── job/                 # Job booking and availability operations
│   └── recording/           # Call recording management
├── function-tools.ts        # LLM function tool definitions
└── repository/              # Database access for call data
```

## API Routes

| Route | Description | Auth |
|-------|-------------|------|
| `GET /` | Health check | No |
| `GET /health` | Health status | No |
| `/auth/*` | Login, signup, token refresh | Mixed |
| `/organizations/*` | Organization management | Super admin |
| `/users/*` | User management | Org admin |
| `/agents/*` | Agent configuration | Yes |
| `/entities/*` | Entity management | Yes |
| `/widget/*` | Public widget endpoints | No |
| `/dashboard/*` | Analytics and metrics | Yes |

## Architecture

### Core Design Principle

> **The LLM generates language. Code controls behavior.**

The LLM does NOT decide conversation flow, step ordering, data validation, or safety behavior. All behavior is controlled by the **Orchestration Engine** — a deterministic, code-driven state machine.

### Voice Call Flow

```
Customer calls → WebSocket → Durable Object (CallSession)
                                    │
                    ┌───────────────┼───────────────┐
                    │               │               │
              OpenAI Realtime   Deepgram ASR   ElevenLabs TTS
              (LLM + voice)    (optional)      (optional)
                    │               │               │
                    └───────────────┼───────────────┘
                                    │
                          Orchestration Engine
                          (state machine)
                                    │
                          Job Booking Services
                          (availability + create)
```

### Conversation Flow

The orchestration engine supports the **BOOK_JOB** intent with a deterministic step sequence:

- **BOOK_JOB:** service_type → problem_description → full_name → last_name → phone → service_address → preferred_time → slot_selection → final_confirmation → create_job → offer_additional_help

Flow steps and prompt templates are stored in the database (`trade_flow_steps`, `prompt_templates`) for dynamic, per-trade configuration.

## Cloudflare Bindings

Configured in `wrangler.toml`:

| Binding | Type | Description |
|---------|------|-------------|
| `DB` | D1 Database | Main application database |
| `R2_BUCKET` | R2 Storage | Call recordings storage |
| `CALL_SESSION` | Durable Object | WebSocket call session handler |

## Database

### Schema

Main schema: `schemas/schema.sql`

### Key Tables

| Table | Purpose |
|-------|---------|
| `trades` | 12 home service trades (Electrical, Plumbing, HVAC, etc.) |
| `service_catalog` | Services per trade with match_keywords for fuzzy matching |
| `trade_flow_steps` | Per-trade step sequences (universal default + trade overrides) |
| `prompt_templates` | LLM instruction templates with {{variable}} interpolation |
| `organizations` | Multi-tenant organization management |
| `organization_services` | Services an org offers (linked to catalog) |
| `workers` | Technicians/service providers per org |
| `jobs` | Booked service visits with trade/service/worker references |
| `call_history` | Call logs and analytics |

### Migrations

Located in `schemas/migrations/`:

| Migration | Description |
|-----------|-------------|
| `007_home_services.sql` | Home services schema (jobs, service_slots) |
| `008_schema_improvements.sql` | Add booked_via, duration, preferred_time to jobs |
| `009_multi_trade_foundation.sql` | Multi-trade tables (trades, catalog, flows, prompts, workers) |

### Seed Data

```bash
# After db:init, load trade catalog and flow configuration:
npx wrangler d1 execute home-services-db --local --file=./schemas/seed-trades.sql
npx wrangler d1 execute home-services-db --local --file=./schemas/seed-flows.sql
```

### Commands

```bash
npm run db:init    # Create tables from schema.sql
npm run db:reset   # Drop and recreate all tables
```

## Testing

Tests use Vitest with the orchestration engine's pure state machine design — no mocks needed.

```bash
npm test                          # Run all tests
npm test -- scenario-replay       # Run scenario replay tests only
npm run test:watch                # Watch mode
npm run test:coverage             # Coverage report
```

### Scenario Replay Tests

Located in `src/test/scenarios/`:

- `scenario-runner.ts` — Test harness that replays scripted conversations through the OrchestrationEngine
- `scenario-replay.test.ts` — Scenarios covering job booking, edge cases, corrections, and multi-step journeys

## Code Conventions

- **Imports:** Always use `.js` extension for local imports (ESM requirement)
- **Logger:** Use `createLogger(FILE)` pattern with file path constant
- **Services:** Extend `BaseService`, return `this.successResponse()` / `this.errorResponse()`
- **Repositories:** Extend `BaseRepository`, use `this.executeQuery()`
- **Validation:** Zod schemas for all API input validation
- **TypeScript:** `strict: false` in tsconfig (intentional)

See `.claude/rules/` for detailed development patterns.

## Deployment

```bash
npm run deploy
```

Deploys to Cloudflare Workers. Environment variables must be configured in the Cloudflare dashboard or via `wrangler secret put`.
