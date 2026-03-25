# Loqua Dashboard API Documentation

**Base URL:** `{API_BASE_URL}/dashboard`
**Authentication:** All endpoints require JWT Bearer token via `Authorization: Bearer <token>`
**Content-Type:** `application/json` (unless noted otherwise)

---

## Common Query Parameters

These parameters are shared across most endpoints:

| Parameter   | Type     | Default | Description |
|-------------|----------|---------|-------------|
| `period`    | `string` | `30d`   | Preset period: `today`, `7d`, `30d`, `90d` |
| `startDate` | `string` | —       | Custom start date (`YYYY-MM-DD`). Overrides `period` when used with `endDate` |
| `endDate`   | `string` | —       | Custom end date (`YYYY-MM-DD`). Overrides `period` when used with `startDate` |
| `entityId`  | `number` | —       | Filter by specific entity (clinic/location) ID |

Pagination parameters (for list endpoints):

| Parameter | Type     | Default | Description |
|-----------|----------|---------|-------------|
| `page`    | `number` | `1`     | Page number (1-indexed) |
| `limit`   | `number` | `20`    | Items per page (max: 100) |
| `status`  | `string` | —       | Filter by status |

---

## Response Envelope

All JSON responses follow this structure:

```json
{
  "success": true,
  "data": { ... }
}
```

Error responses:

```json
{
  "success": false,
  "error": "Error message"
}
```

---

## 1. Overview

### `GET /dashboard/overview`

Summary cards with today's live counters, period aggregates, and period-over-period comparison deltas.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId`

**Response:**

```json
{
  "success": true,
  "data": {
    "overview": {
      "today": {
        "totalCalls": 12,
        "completedCalls": 10,
        "bookedCalls": 6,
        "avgDurationSeconds": 145,
        "totalCost": 2.34,
        "appointmentsBooked": 6
      },
      "period": {
        "label": "30d",
        "totalCalls": 350,
        "completedCalls": 310,
        "bookedCalls": 180,
        "abandonedCalls": 20,
        "escalatedCalls": 5,
        "successRate": 88.57,
        "avgDurationSeconds": 152,
        "totalCost": 68.42,
        "costPerCall": 0.20,
        "costPerBooking": 0.38,
        "appointmentsBooked": 180,
        "conversionRate": 51.43,
        "activeEntities": 3,
        "outcomeBreakdown": [
          { "outcome": "booked", "count": 180, "percentage": 51.4 },
          { "outcome": "abandoned", "count": 20, "percentage": 5.7 },
          { "outcome": "completed_no_action", "count": 100, "percentage": 28.6 },
          { "outcome": "escalated", "count": 5, "percentage": 1.4 },
          { "outcome": "failed", "count": 15, "percentage": 4.3 },
          { "outcome": "unknown", "count": 30, "percentage": 8.6 }
        ]
      },
      "change": {
        "totalCalls": { "value": 50, "percentage": 16.67, "direction": "up" },
        "completedCalls": { "value": 40, "percentage": 14.81, "direction": "up" },
        "bookedCalls": { "value": 20, "percentage": 12.5, "direction": "up" },
        "successRate": { "value": 2.1, "percentage": 2.43, "direction": "up" },
        "conversionRate": { "value": -1.5, "percentage": -2.83, "direction": "down" },
        "avgDurationSeconds": { "value": 5, "percentage": 3.4, "direction": "up" },
        "totalCost": { "value": 8.5, "percentage": 14.19, "direction": "up" },
        "costPerCall": { "value": -0.01, "percentage": -4.76, "direction": "down" },
        "costPerBooking": { "value": 0.02, "percentage": 5.56, "direction": "up" }
      },
      "previousPeriod": {
        "startDate": "2025-12-11",
        "endDate": "2026-01-10"
      }
    }
  }
}
```

**Delta Metric Shape:**

| Field       | Type     | Description |
|-------------|----------|-------------|
| `value`     | `number` | Absolute difference (current - previous) |
| `percentage`| `number` | Percentage change from previous period |
| `direction` | `string` | `"up"`, `"down"`, or `"flat"` |

**Suggested UI:** Summary cards with sparkline or arrow indicators using `change.direction`.

---

## 2. Call Analytics

### `GET /dashboard/calls`

Comprehensive call analytics: distributions, trends, peak hours, duration buckets.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId`, `callType`

**Response:**

```json
{
  "success": true,
  "data": {
    "calls": {
      "byStatus": [
        { "status": "completed", "count": 310, "percentage": 88.6 },
        { "status": "failed", "count": 15, "percentage": 4.3 },
        { "status": "busy", "count": 10, "percentage": 2.9 },
        { "status": "no-answer", "count": 15, "percentage": 4.3 }
      ],
      "byType": [
        { "type": "web", "count": 200, "percentage": 57.1 },
        { "type": "inbound", "count": 120, "percentage": 34.3 },
        { "type": "outbound", "count": 30, "percentage": 8.6 }
      ],
      "byEntity": [
        { "entityId": 1, "entityName": "Downtown Clinic", "count": 150 },
        { "entityId": 2, "entityName": "Uptown Clinic", "count": 120 },
        { "entityId": 3, "entityName": "Eastside Clinic", "count": 80 }
      ],
      "volumeOverTime": [
        { "date": "2026-01-15", "count": 12 },
        { "date": "2026-01-16", "count": 15 }
      ],
      "successFailureTrend": [
        {
          "date": "2026-01-15",
          "total": 12,
          "successful": 10,
          "failed": 2,
          "successRate": 83.33
        }
      ],
      "peakHours": [
        { "hour": 9, "count": 45 },
        { "hour": 10, "count": 52 },
        { "hour": 14, "count": 48 }
      ],
      "durationDistribution": [
        { "bucket": "0-60s", "count": 30 },
        { "bucket": "1-3min", "count": 150 },
        { "bucket": "3-5min", "count": 120 },
        { "bucket": "5-10min", "count": 40 },
        { "bucket": "10min+", "count": 10 }
      ],
      "avgDurationByType": [
        { "type": "web", "avgDuration": 145, "count": 200 },
        { "type": "inbound", "avgDuration": 180, "count": 120 }
      ]
    }
  }
}
```

**Suggested Charts:**
- `byStatus` / `byType` → Pie or donut chart
- `byEntity` → Horizontal bar chart
- `volumeOverTime` → Line/area chart (daily)
- `successFailureTrend` → Stacked bar chart (daily)
- `peakHours` → Bar chart (0-23 hours)
- `durationDistribution` → Histogram
- `avgDurationByType` → Grouped bar chart

---

## 3. Recent Calls (Paginated)

### `GET /dashboard/calls/recent`

Paginated list of recent calls with masked PII.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId`, `page`, `limit`, `status`

**Response:**

```json
{
  "success": true,
  "data": {
    "calls": [
      {
        "id": 42,
        "callSid": "CS_abc123",
        "entityName": "Downtown Clinic",
        "callType": "web",
        "callStatus": "completed",
        "callOutcome": "booked",
        "callDuration": 185,
        "totalCost": 0.24,
        "intent": "BOOK",
        "patientName": "John S.",
        "callStart": "2026-02-10T09:15:00Z",
        "lastStep": "offer_additional_help",
        "hasSummary": true,
        "hasTranscript": true,
        "hasEvents": true
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 350,
      "totalPages": 18
    }
  }
}
```

**Notes:**
- `patientName` is masked: "John S." (first name + last initial)
- `hasSummary` / `hasTranscript` / `hasEvents` are boolean flags — use to conditionally show action buttons (play audio, view transcript, etc.)

---

## 4. Call Detail

### `GET /dashboard/calls/:id`

Full detail for a single call including cost breakdown, events, and captured data.

**Path Parameters:** `id` (integer) — Call history ID

**Response:**

```json
{
  "success": true,
  "data": {
    "call": {
      "id": 42,
      "callSid": "CS_abc123",
      "entityName": "Downtown Clinic",
      "callType": "web",
      "callStatus": "completed",
      "callStart": "2026-02-10T09:15:00Z",
      "callEnd": "2026-02-10T09:18:05Z",
      "callDuration": 185,
      "totalCost": 0.24,
      "costBreakdown": {
        "openai": 0.18,
        "transcript": 0.04,
        "outcome": 0.02,
        "deepgram": 0.01,
        "elevenlabs": 0.03
      },
      "summary": "Patient John booked an appointment with Dr. Smith for a dental cleaning on Feb 15 at 10:00 AM.",
      "capturedData": {
        "full_name": "John Smith",
        "visit_reason": "dental cleaning",
        "patient_type": "returning",
        "phone": "***-***-90",
        "dob": "****-**-26",
        "scheduling_preference": "morning next week"
      },
      "events": [
        {
          "type": "step_change",
          "from": "greeting",
          "to": "clarify_intent",
          "timestamp": "2026-02-10T09:15:05Z"
        },
        {
          "type": "error",
          "category": "validation",
          "severity": "warning",
          "message": "Invalid DOB format, retrying"
        }
      ],
      "hasAudio": true,
      "hasTranscript": true
    }
  }
}
```

**Notes:**
- `phone` and `dob` are masked for privacy
- `hasAudio` / `hasTranscript` — use to conditionally render audio player / transcript viewer
- `events` is the raw event log (may be large); use for debugging timeline

---

## 5. Call Audio Playback

### `GET /dashboard/calls/:id/audio`

Stream call audio (WAV) directly from R2 storage. Returns binary audio, not JSON.

**Path Parameters:** `id` (integer) — Call history ID

**Query Parameters:**

| Parameter | Type     | Default    | Values |
|-----------|----------|------------|--------|
| `type`    | `string` | `combined` | `combined` (full call), `user` (patient only), `ai` (agent only) |

**Response:** Binary WAV stream

**Response Headers:**

| Header               | Value |
|----------------------|-------|
| `Content-Type`       | `audio/wav` |
| `Content-Length`     | File size in bytes |
| `Accept-Ranges`     | `bytes` |
| `Content-Disposition`| `inline; filename="call-42-combined.wav"` |
| `Cache-Control`     | `private, max-age=3600` |

**Error Response (JSON):**
```json
{ "success": false, "error": "No audio available for this call" }
```

**Frontend Usage:**

```html
<audio controls>
  <source src="/dashboard/calls/42/audio?type=combined" type="audio/wav" />
</audio>
```

```typescript
// Or fetch programmatically
const response = await fetch(`/dashboard/calls/${callId}/audio?type=combined`, {
  headers: { Authorization: `Bearer ${token}` }
});
const blob = await response.blob();
const audioUrl = URL.createObjectURL(blob);
```

---

## 6. Call Transcript

### `GET /dashboard/calls/:id/transcript`

Retrieve the call transcript stored in R2.

**Path Parameters:** `id` (integer) — Call history ID

**Response:**

```json
{
  "success": true,
  "data": {
    "transcript": {
      "callId": 42,
      "text": "Hi, I'd like to book an appointment for a dental cleaning...",
      "language": "en",
      "duration": 185.5,
      "segments": [
        {
          "speaker": "agent",
          "text": "Thank you for calling Downtown Clinic. How can I help you today?",
          "start": 0.0,
          "end": 3.5
        },
        {
          "speaker": "user",
          "text": "Hi, I'd like to book an appointment for a dental cleaning.",
          "start": 4.0,
          "end": 7.2
        }
      ],
      "model": "whisper-1",
      "created": "2026-02-10T09:18:10Z"
    }
  }
}
```

**Notes:**
- `segments` may contain either speaker-labeled segments or individual words depending on transcription model
- `text` is the full concatenated transcript text
- Returns 404 if no transcript was recorded

---

## 7. Appointment Analytics

### `GET /dashboard/appointments`

Appointment analytics: status distribution, conversion, visit reasons, doctor breakdown, booking trend.

**Query Parameters:** `period`, `startDate`, `endDate`

**Response:**

```json
{
  "success": true,
  "data": {
    "appointments": {
      "byStatus": [
        { "status": "scheduled", "count": 150 },
        { "status": "completed", "count": 80 },
        { "status": "cancelled", "count": 20 },
        { "status": "rescheduled", "count": 10 }
      ],
      "conversionRate": 51.43,
      "topVisitReasons": [
        { "reason": "dental cleaning", "count": 60 },
        { "reason": "checkup", "count": 45 },
        { "reason": "tooth pain", "count": 25 }
      ],
      "byDoctor": [
        { "doctorName": "Dr. Smith", "count": 80 },
        { "doctorName": "Dr. Johnson", "count": 65 },
        { "doctorName": "Dr. Williams", "count": 35 }
      ],
      "bookingTrend": [
        { "date": "2026-01-15", "booked": 8, "cancelled": 1 },
        { "date": "2026-01-16", "booked": 6, "cancelled": 0 }
      ]
    }
  }
}
```

**Suggested Charts:**
- `byStatus` → Donut chart
- `topVisitReasons` → Horizontal bar chart
- `byDoctor` → Bar chart
- `bookingTrend` → Dual-line chart (booked vs cancelled)
- `conversionRate` → Gauge or KPI card

---

## 8. Recent Appointments (Paginated)

### `GET /dashboard/appointments/recent`

Paginated list of recent appointments with masked patient names.

**Query Parameters:** `period`, `startDate`, `endDate`, `page`, `limit`, `status`

**Response:**

```json
{
  "success": true,
  "data": {
    "appointments": [
      {
        "id": 15,
        "confirmationNumber": "APT-2026-0215",
        "doctorName": "Dr. Smith",
        "appointmentDate": "2026-02-15",
        "appointmentTime": "10:00",
        "patientName": "John S.",
        "reasonForVisit": "dental cleaning",
        "status": "scheduled",
        "bookedVia": "voice",
        "createdAt": "2026-02-10T09:18:05Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 180,
      "totalPages": 9
    }
  }
}
```

---

## 9. Entity Comparison

### `GET /dashboard/entities/compare`

Side-by-side performance comparison across all entities (clinics/locations).

**Query Parameters:** `period`, `startDate`, `endDate`

**Response:**

```json
{
  "success": true,
  "data": {
    "entities": [
      {
        "entityId": 1,
        "entityName": "Downtown Clinic",
        "entityType": "clinic",
        "totalCalls": 150,
        "completedCalls": 135,
        "bookedCalls": 80,
        "conversionRate": 53.33,
        "avgDurationSeconds": 145,
        "totalCost": 29.40,
        "costPerCall": 0.20,
        "costPerBooking": 0.37,
        "errorRate": 2.67,
        "escalationRate": 1.33,
        "failureRate": 3.33
      },
      {
        "entityId": 2,
        "entityName": "Uptown Clinic",
        "entityType": "clinic",
        "totalCalls": 120,
        "completedCalls": 105,
        "bookedCalls": 60,
        "conversionRate": 50.0,
        "avgDurationSeconds": 160,
        "totalCost": 24.00,
        "costPerCall": 0.20,
        "costPerBooking": 0.40,
        "errorRate": 4.17,
        "escalationRate": 2.5,
        "failureRate": 5.0
      }
    ]
  }
}
```

**Suggested UI:** Comparison table or multi-bar chart. Highlight best/worst performers.

---

## 10. Conversion Funnel

### `GET /dashboard/funnel`

Booking conversion funnel: stages, step abandonment, cost-per-booking, escalations, end-call reasons, field friction.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId`

**Response:**

```json
{
  "success": true,
  "data": {
    "funnel": {
      "bookingFunnel": {
        "totalCalls": 350,
        "reachedIntent": 320,
        "intentBook": 250,
        "reachedDataCollection": 240,
        "reachedScheduling": 210,
        "reachedSlotSelection": 200,
        "reachedConfirmation": 190,
        "booked": 180
      },
      "stepAbandonment": [
        { "step": "visit_reason", "count": 10, "percentage": 25.0 },
        { "step": "dob", "count": 8, "percentage": 20.0 },
        { "step": "phone", "count": 6, "percentage": 15.0 },
        { "step": "slot_selection", "count": 6, "percentage": 15.0 },
        { "step": "scheduling_preference", "count": 5, "percentage": 12.5 },
        { "step": "final_confirmation", "count": 5, "percentage": 12.5 }
      ],
      "costPerBooking": 0.38,
      "escalations": {
        "total": 5,
        "byReason": [
          { "reason": "max_retries_exceeded", "count": 3 },
          { "reason": "patient_requested", "count": 2 }
        ]
      },
      "endCallReasons": [
        { "reason": "ai_ended", "count": 280, "percentage": 80.0 },
        { "reason": "user_hangup", "count": 40, "percentage": 11.4 },
        { "reason": "farewell_timeout", "count": 15, "percentage": 4.3 },
        { "reason": "browser_disconnect", "count": 10, "percentage": 2.9 },
        { "reason": "connection_error", "count": 5, "percentage": 1.4 }
      ],
      "fieldFriction": [
        { "field": "dob", "totalRetries": 24, "callsAffected": 12, "avgRetriesPerCall": 2.0 },
        { "field": "phone", "totalRetries": 15, "callsAffected": 10, "avgRetriesPerCall": 1.5 },
        { "field": "full_name", "totalRetries": 5, "callsAffected": 5, "avgRetriesPerCall": 1.0 }
      ]
    }
  }
}
```

**Funnel Stage Order (top → bottom):**
1. `totalCalls` — All calls received
2. `reachedIntent` — Intent was identified
3. `intentBook` — Intent was BOOK specifically
4. `reachedDataCollection` — Started collecting patient data
5. `reachedScheduling` — Reached scheduling preference step
6. `reachedSlotSelection` — Reached slot selection
7. `reachedConfirmation` — Reached final confirmation
8. `booked` — Successfully booked

**Suggested Charts:**
- `bookingFunnel` → Funnel/waterfall chart
- `stepAbandonment` → Horizontal bar chart (which steps lose users)
- `endCallReasons` → Pie/donut chart
- `fieldFriction` → Table sorted by totalRetries (highlights UX friction points)

---

## 11. Failure Analytics

### `GET /dashboard/failures`

Failure analysis: success/failure trend, failure breakdown, success rate by call type, failed calls list.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId`, `callType`, `page`, `limit`

**Response:**

```json
{
  "success": true,
  "data": {
    "failures": {
      "summary": {
        "totalCalls": 350,
        "totalFailed": 40,
        "failureRate": 11.43,
        "successRate": 88.57
      },
      "trend": [
        {
          "date": "2026-01-15",
          "total": 12,
          "successful": 10,
          "failed": 2,
          "other": 0,
          "successRate": 83.33,
          "failureRate": 16.67
        }
      ],
      "failureBreakdown": [
        { "status": "failed", "count": 15, "percentage": 37.5 },
        { "status": "busy", "count": 10, "percentage": 25.0 },
        { "status": "no-answer", "count": 15, "percentage": 37.5 }
      ],
      "byCallType": [
        {
          "type": "web",
          "total": 200,
          "successful": 180,
          "failed": 20,
          "successRate": 90.0,
          "failureRate": 10.0
        },
        {
          "type": "inbound",
          "total": 120,
          "successful": 100,
          "failed": 20,
          "successRate": 83.33,
          "failureRate": 16.67
        }
      ],
      "failedCalls": [
        {
          "id": 55,
          "callSid": "CS_xyz789",
          "entityName": "Uptown Clinic",
          "callType": "inbound",
          "callStatus": "failed",
          "callOutcome": "failed",
          "callDuration": 12,
          "callStart": "2026-02-09T14:30:00Z",
          "intent": "BOOK",
          "lastStepReached": "dob",
          "errorCount": 2,
          "errors": [
            {
              "category": "validation",
              "severity": "error",
              "message": "DOB validation failed after max retries"
            }
          ]
        }
      ],
      "pagination": {
        "page": 1,
        "limit": 20,
        "total": 40,
        "totalPages": 2
      }
    }
  }
}
```

**Suggested Charts:**
- `summary` → KPI cards (success rate gauge, failure count)
- `trend` → Stacked area chart (daily successful vs failed)
- `failureBreakdown` → Pie/donut chart
- `byCallType` → Grouped bar chart (success rate comparison)
- `failedCalls` → Data table with expandable error details

---

## 12. Cost Analytics

### `GET /dashboard/costs`

Cost breakdown and daily trend by provider.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId`

**Response:**

```json
{
  "success": true,
  "data": {
    "costs": {
      "total": 68.42,
      "breakdown": {
        "openai": 52.10,
        "transcript": 10.32,
        "outcome": 6.00,
        "deepgram": 1.85,
        "elevenlabs": 4.20
      },
      "avgPerCall": 0.22,
      "trend": [
        {
          "date": "2026-01-15",
          "total": 2.70,
          "openai": 1.80,
          "transcript": 0.40,
          "outcome": 0.20,
          "deepgram": 0.06,
          "elevenlabs": 0.24
        }
      ]
    }
  }
}
```

**Cost Categories:**
- `openai` — OpenAI Realtime API usage (LLM + voice)
- `transcript` — Whisper transcription costs
- `outcome` — Post-call processing costs (summary generation)
- `deepgram` — Deepgram streaming ASR costs (Nova-2: $0.0058/min, Flux: $0.0077/min)
- `elevenlabs` — ElevenLabs TTS costs ($0.18/1000 characters)

**Suggested Charts:**
- `breakdown` → Donut chart
- `trend` → Stacked area chart (daily by category)
- `total` / `avgPerCall` → KPI cards

---

## 13. Quality Metrics

### `GET /dashboard/quality`

Quality indicators: intent distribution, patient types, avg turns, error/escalation rates.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId`

**Response:**

```json
{
  "success": true,
  "data": {
    "quality": {
      "qualityScore": {
        "overall": 82,
        "completionRate": 90,
        "noEscalationRate": 97,
        "lowErrorRate": 96,
        "bookingConversion": 67,
        "efficiency": 65
      },
      "intentDistribution": [
        { "intent": "BOOK", "count": 250, "percentage": 71.4 },
        { "intent": "RESCHEDULE", "count": 50, "percentage": 14.3 },
        { "intent": "CANCEL", "count": 30, "percentage": 8.6 },
        { "intent": "CHECK", "count": 15, "percentage": 4.3 },
        { "intent": "UNKNOWN", "count": 5, "percentage": 1.4 }
      ],
      "patientTypeSplit": {
        "new": 180,
        "returning": 120
      },
      "avgTurnsPerCall": 8.5,
      "callsWithErrors": 15,
      "errorRate": 4.29,
      "totalEscalations": 5,
      "escalationRate": 1.43,
      "escalationReasons": [
        { "reason": "max_retries_exceeded", "count": 3 },
        { "reason": "patient_requested", "count": 2 }
      ]
    }
  }
}
```

**Quality Score Weights:**
| Component | Weight | Scoring |
|-----------|--------|---------|
| `completionRate` | 30% | completed / total → 0-100 |
| `noEscalationRate` | 20% | (1 - escalation_rate) → 0-100 |
| `lowErrorRate` | 20% | (1 - error_rate) → 0-100 |
| `bookingConversion` | 20% | normalized so 30%+ conversion = 100 |
| `efficiency` | 10% | avg turns: 5 = 100, 15+ = 0, linear |

**Suggested Charts:**
- `qualityScore.overall` → Large gauge/radial chart (hero metric)
- `qualityScore.*` → Radar/spider chart showing all 5 dimensions
- `intentDistribution` → Donut chart
- `patientTypeSplit` → Simple pie (new vs returning)
- `avgTurnsPerCall` / `errorRate` / `escalationRate` → KPI cards
- `escalationReasons` → Small bar chart

---

## 14. CSV Exports

### `GET /dashboard/export/calls`

Download call data as CSV file.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId`, `callType`, `limit` (max 1000)

**Response:** CSV file download

**Response Headers:**

| Header               | Value |
|----------------------|-------|
| `Content-Type`       | `text/csv; charset=utf-8` |
| `Content-Disposition`| `attachment; filename="calls-2026-01-11-to-2026-02-10.csv"` |

**CSV Columns:**

| Column | Description |
|--------|-------------|
| ID | Call history ID |
| Call SID | Unique call session identifier |
| Entity | Clinic/location name |
| Type | `web`, `inbound`, `outbound` |
| Status | `completed`, `failed`, `busy`, `no-answer` |
| Outcome | `booked`, `rescheduled`, `cancelled`, `checked`, `abandoned`, `escalated`, `failed`, `completed_no_action` |
| Intent | `BOOK`, `RESCHEDULE`, `CANCEL`, `CHECK`, `UNKNOWN` |
| Patient Type | `new`, `returning` |
| Duration (s) | Call duration in seconds |
| Start | Call start timestamp |
| End | Call end timestamp |
| Last Step | Final orchestration step reached |
| Total Cost | Total call cost (USD) |
| OpenAI Cost | OpenAI provider cost |
| Transcript Cost | Transcription cost |
| Outcome Cost | Post-call processing cost |
| Deepgram Cost | Deepgram ASR cost |
| ElevenLabs Cost | ElevenLabs TTS cost |
| Turn Count | Number of conversation turns |
| Error Count | Number of errors during call |
| Escalated | `Yes` / `No` |
| Patient Name | Masked: "John S." |
| Phone | Masked: "***-***-90" |
| DOB | Masked: "****-**-26" |

**Frontend Usage:**

```typescript
const response = await fetch(
  `/dashboard/export/calls?period=30d&limit=500`,
  { headers: { Authorization: `Bearer ${token}` } }
);
const blob = await response.blob();
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = 'calls.csv';
a.click();
```

---

### `GET /dashboard/export/appointments`

Download appointment data as CSV file.

**Query Parameters:** `period`, `startDate`, `endDate`, `status`, `limit` (max 1000)

**Response:** CSV file download

**CSV Columns:**

| Column | Description |
|--------|-------------|
| ID | Appointment ID |
| Confirmation # | Booking confirmation number |
| Doctor | Doctor name |
| Date | Appointment date (`YYYY-MM-DD`) |
| Time | Appointment time (`HH:MM`) |
| Patient Name | Masked: "John S." |
| Phone | Masked: "***-***-90" |
| DOB | Masked: "****-**-26" |
| Reason | Reason for visit |
| Status | `scheduled`, `completed`, `cancelled`, `rescheduled` |
| Booked Via | `voice`, `web`, `phone`, `manual` |
| Created | Booking creation timestamp |

---

## 15. ROI & Savings Calculator

### `GET /dashboard/roi`

Computes cost savings vs human receptionists from existing call data. Answers "how much money does Loqua save?"

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId` + custom:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `humanCostPerCall` | `number` | `8.50` | Estimated cost of a human handling one call (USD) |
| `humanCostPerHour` | `number` | `22` | Hourly rate for a human receptionist (USD) |

**Response:**

```json
{
  "success": true,
  "data": {
    "roi": {
      "assumptions": {
        "humanCostPerCall": 8.50,
        "humanCostPerHour": 22,
        "humanInefficiencyMultiplier": 1.5,
        "workingHoursPerDay": 8
      },
      "metrics": {
        "aiCostPerCall": 0.42,
        "savingsPerCall": 8.08,
        "totalSavings": 2828.00,
        "totalHumanEquivalent": 2975.00,
        "savingsPercentage": 95.06,
        "roiPercentage": 1923.81,
        "annualProjection": 34413.33
      },
      "volume": {
        "totalCalls": 350,
        "totalAiCost": 147.00,
        "hoursHandled": 29.17,
        "humanHoursEquivalent": 43.75,
        "humanFTEEquivalent": 0.25
      },
      "period": {
        "startDate": "2026-01-11",
        "endDate": "2026-02-09",
        "daysInPeriod": 30
      },
      "change": {
        "totalSavings": { "value": 450.00, "percentage": 18.93, "direction": "up" },
        "savingsPercentage": { "value": 2.10, "percentage": 2.26, "direction": "up" },
        "roiPercentage": { "value": 150.00, "percentage": 8.46, "direction": "up" },
        "aiCostPerCall": { "value": -0.03, "percentage": -6.67, "direction": "down" }
      },
      "previousPeriod": {
        "startDate": "2025-12-12",
        "endDate": "2026-01-10"
      }
    }
  }
}
```

**Key Formulas:**
- `aiCostPerCall` = totalAiCost / totalCalls
- `savingsPerCall` = humanCostPerCall - aiCostPerCall
- `totalSavings` = savingsPerCall × totalCalls
- `roiPercentage` = (totalSavings / totalAiCost) × 100
- `humanFTEEquivalent` = humanHoursEquivalent / (8 × workingDays)
- `annualProjection` = (totalSavings / daysInPeriod) × 365

**Suggested Charts:**
- `totalSavings` + `annualProjection` → Hero KPI cards with $ values
- `savingsPercentage` → Large percentage gauge
- `humanFTEEquivalent` → "X FTEs replaced" visual
- AI Cost vs Human Cost → Stacked comparison bar

---

## 16. Investor Summary KPIs

### `GET /dashboard/summary`

Everything needed for one investor slide. Four KPI groups with period-over-period deltas.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId` + custom:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `humanCostPerCall` | `number` | `8.50` | For computing savings vs human cost |

**Response:**

```json
{
  "success": true,
  "data": {
    "summary": {
      "volume": {
        "totalCalls": 350,
        "completedCalls": 315,
        "bookedCalls": 70,
        "activeEntities": 5
      },
      "performance": {
        "successRate": 90.00,
        "conversionRate": 20.00,
        "avgDurationSeconds": 180
      },
      "cost": {
        "totalCost": 147.00,
        "avgCostPerCall": 0.42,
        "avgCostPerBooking": 2.10,
        "savingsVsHuman": 2828.00
      },
      "quality": {
        "qualityScore": 82,
        "avgTurnsPerCall": 8.5,
        "escalationRate": 1.43,
        "errorRate": 4.29
      },
      "period": {
        "label": "30d",
        "startDate": "2026-01-11",
        "endDate": "2026-02-09"
      },
      "change": {
        "totalCalls": { "value": 50, "percentage": 16.67, "direction": "up" },
        "completedCalls": { "value": 45, "percentage": 16.67, "direction": "up" },
        "bookedCalls": { "value": 10, "percentage": 16.67, "direction": "up" },
        "successRate": { "value": 2.00, "percentage": 2.27, "direction": "up" },
        "conversionRate": { "value": 1.50, "percentage": 8.11, "direction": "up" },
        "totalCost": { "value": 12.00, "percentage": 8.89, "direction": "up" },
        "costPerCall": { "value": -0.03, "percentage": -6.67, "direction": "down" },
        "qualityScore": { "value": 3, "percentage": 3.80, "direction": "up" }
      },
      "previousPeriod": {
        "startDate": "2025-12-12",
        "endDate": "2026-01-10"
      }
    }
  }
}
```

**Suggested Layout (Investor Slide):**
- **Row 1 — Volume:** 4 KPI cards (totalCalls, completedCalls, bookedCalls, activeEntities) with delta arrows
- **Row 2 — Performance:** 3 KPI cards (successRate %, conversionRate %, avgDuration) with delta arrows
- **Row 3 — Cost:** 4 KPI cards (totalCost, costPerCall, costPerBooking, savingsVsHuman) with delta arrows
- **Row 4 — Quality:** Quality score gauge (0-100) + 3 small KPIs (turns, escalation%, error%)

---

## 17. Error Analytics

### `GET /dashboard/errors`

Per-error tracking across conversations. Shows which third-party providers are failing, error trends over time, and which conversations were affected. Errors are collected in-memory during calls and flushed to the `conversation_errors` table at session end.

**Query Parameters:** `period`, `startDate`, `endDate`, `entityId`, `page`, `limit`

**Response:**

```json
{
  "success": true,
  "data": {
    "errors": {
      "summary": {
        "totalErrors": 47,
        "affectedConversations": 12,
        "criticalCount": 2,
        "highCount": 8,
        "mediumCount": 28,
        "lowCount": 9,
        "recoveryRate": 85.11
      },
      "byProvider": [
        { "provider": "elevenlabs", "count": 28, "affectedSessions": 8 },
        { "provider": "openai", "count": 15, "affectedSessions": 6 },
        { "provider": "deepgram", "count": 4, "affectedSessions": 3 }
      ],
      "topErrors": [
        { "provider": "elevenlabs", "errorCode": "system_busy", "severity": "medium", "count": 18 },
        { "provider": "openai", "errorCode": "EMPTY_RESPONSE", "severity": "medium", "count": 7 },
        { "provider": "elevenlabs", "errorCode": "input_timeout_exceeded", "severity": "low", "count": 6 },
        { "provider": "deepgram", "errorCode": "connection_failed", "severity": "high", "count": 3 }
      ],
      "trend": [
        { "date": "2026-02-10", "openai": 3, "elevenlabs": 5, "deepgram": 0, "booking": 0, "system": 1 },
        { "date": "2026-02-11", "openai": 2, "elevenlabs": 8, "deepgram": 1, "booking": 0, "system": 0 },
        { "date": "2026-02-12", "openai": 1, "elevenlabs": 3, "deepgram": 0, "booking": 0, "system": 0 }
      ],
      "affectedConversations": [
        {
          "sessionId": "abc123",
          "callHistoryId": 456,
          "callStart": "2026-02-11T14:30:00Z",
          "duration": 185,
          "outcome": "booked",
          "lastStep": "offer_additional_help",
          "errorCount": 3,
          "providers": ["elevenlabs"],
          "errorCodes": ["system_busy", "input_timeout_exceeded"],
          "maxSeverity": "medium"
        }
      ],
      "pagination": {
        "page": 1,
        "limit": 20,
        "total": 12,
        "totalPages": 1
      }
    }
  }
}
```

**Field Descriptions:**

| Field | Description |
|-------|-------------|
| `summary.totalErrors` | Total individual errors across all conversations in the period |
| `summary.affectedConversations` | Number of unique conversations that had at least one error |
| `summary.criticalCount` | Errors with severity = `critical` |
| `summary.highCount` | Errors with severity = `high` |
| `summary.mediumCount` | Errors with severity = `medium` |
| `summary.lowCount` | Errors with severity = `low` |
| `summary.recoveryRate` | Percentage of errors that were automatically recovered from |
| `byProvider[].provider` | Provider name: `openai`, `elevenlabs`, `deepgram`, `booking`, `system` |
| `byProvider[].count` | Total errors from this provider |
| `byProvider[].affectedSessions` | Unique conversations affected by this provider's errors |
| `topErrors[].errorCode` | Specific error code (e.g., `system_busy`, `connection_failed`) |
| `topErrors[].severity` | Error severity: `low`, `medium`, `high`, `critical` |
| `trend[]` | Daily error counts pivoted by provider (for stacked area/bar chart) |
| `affectedConversations[]` | Paginated list of conversations with errors, sorted by error count |

**Suggested Layout:**
- **Row 1 — Summary Cards:** 4 cards (Total Errors, Affected Conversations, Critical/High Count, Recovery Rate %)
- **Row 2 — Charts:** Stacked area chart (`trend` by provider) + Donut chart (`byProvider`)
- **Row 3 — Top Errors Table:** Table from `topErrors` with provider, code, severity, count
- **Row 4 — Affected Conversations:** Paginated table from `affectedConversations` with links to call detail

---

## Enum Reference

### Call Status Values
| Value | Description |
|-------|-------------|
| `completed` | Call finished successfully |
| `failed` | Call failed (technical error) |
| `busy` | Line was busy |
| `no-answer` | No answer from patient |

### Call Outcome Values
| Value | Description |
|-------|-------------|
| `booked` | Appointment successfully booked |
| `rescheduled` | Appointment rescheduled |
| `cancelled` | Appointment cancelled |
| `checked` | Patient checked appointment status |
| `abandoned` | Patient hung up mid-call |
| `escalated` | Call escalated to human agent |
| `failed` | Action failed |
| `completed_no_action` | Call completed but no booking action taken |

### Intent Values
| Value | Description |
|-------|-------------|
| `BOOK` | Book a new appointment |
| `RESCHEDULE` | Reschedule existing appointment |
| `CANCEL` | Cancel existing appointment |
| `CHECK` | Check appointment status |
| `UNKNOWN` | Intent not identified |

### Call Type Values
| Value | Description |
|-------|-------------|
| `web` | Web widget call |
| `inbound` | Inbound phone call |
| `outbound` | Outbound phone call |

### Error Provider Values
| Value | Description |
|-------|-------------|
| `openai` | OpenAI Realtime API errors |
| `elevenlabs` | ElevenLabs TTS errors |
| `deepgram` | Deepgram ASR errors |
| `booking` | Booking/appointment service errors |
| `system` | Internal system errors |

### Error Severity Values
| Value | Description |
|-------|-------------|
| `low` | Minor error, auto-recovered, no user impact |
| `medium` | Moderate error, may cause brief degradation |
| `high` | Significant error, noticeable user impact |
| `critical` | Severe error, call likely failed |

### End Call Reason Values
| Value | Description |
|-------|-------------|
| `ai_ended` | AI agent ended the call normally |
| `user_hangup` | Patient hung up |
| `farewell_timeout` | Farewell timeout reached |
| `browser_disconnect` | Browser/connection lost |
| `connection_error` | Technical connection error |

### Orchestration Steps (in BOOK flow order)
| Step | Description |
|------|-------------|
| `greeting` | Initial greeting |
| `clarify_intent` | Determine what patient wants |
| `visit_reason` | Reason for visit |
| `patient_type` | New or returning patient |
| `full_name` | Full name collection |
| `dob` | Date of birth |
| `phone` | Phone number |
| `scheduling_preference` | When they want to come in |
| `slot_selection` | Choose from available slots |
| `final_confirmation` | Confirm before booking |
| `book_appointment` | Execute booking action |
| `offer_additional_help` | Post-action follow-up |
| `end_call` | Farewell |

---

## Error Codes

| HTTP Status | Error Message | Description |
|-------------|---------------|-------------|
| 400 | `Organization context required` | JWT token missing organization context |
| 400 | `Invalid call ID` | Non-numeric call ID in URL |
| 401 | `Unauthorized` | Missing or invalid JWT token |
| 404 | `Call not found` | Call ID doesn't exist or doesn't belong to organization |
| 404 | `No audio available for this call` | No audio was recorded for this call |
| 404 | `Audio file not found` | Audio file missing from R2 storage |
| 404 | `No transcript available for this call` | No transcript was generated |
| 404 | `Transcript file not found` | Transcript file missing from R2 storage |
| 500 | `Failed to parse transcript` | Transcript file is corrupted |
| 500 | `Failed to fetch *` | Internal server error |

---

## Rate Limits & Performance Notes

- All queries are scoped to the authenticated user's `organization_id` — no cross-org data leakage
- Period-over-period comparison runs 3 additional queries in parallel (negligible latency impact)
- CSV exports are capped at **1000 rows** maximum
- Audio streaming uses zero-buffer R2 → Response piping (no server memory overhead)
- Pagination limit is capped at **100 items per page**
- All monetary values are in USD, rounded to 2 decimal places
- All percentages are rounded to 2 decimal places
- Duration values are in seconds (integers)
