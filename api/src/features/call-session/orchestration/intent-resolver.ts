/**
 * Intent Resolver
 *
 * Detects user intent from transcript using keyword + pattern matching.
 * Intent is locked early - NOT re-evaluated every turn.
 *
 * RULES:
 * - Detect from first user message
 * - Lock intent once detected
 * - If UNKNOWN: ask clarifying question
 * - Do NOT proceed until intent is clear
 *
 * Domain: Home Services (multi-trade job booking)
 * Intents: BOOK_JOB, MANAGE_APPOINTMENT
 */

import { Intent, AppointmentAction, OrchestrationState } from './types.js';
import type { TradeContext } from '../services/trade-context.service.js';

// ============================================
// Intent Patterns
// ============================================

/**
 * Keyword patterns for BOOK_JOB intent detection
 *
 * @deprecated — Kept as fallback. When TradeContext is loaded,
 * createDynamicIntentDetector() builds keywords from trade services.
 */
const BOOK_JOB_PATTERNS: {
  keywords: string[];
  patterns: RegExp[];
} = {
  keywords: [
    // Electrical service types
    'electrician', 'electrical', 'electric',
    'outlet', 'outlets', 'socket', 'plug',
    'breaker', 'circuit breaker', 'tripped breaker',
    'wiring', 'rewiring', 'wire', 'wires',
    'panel', 'electrical panel', 'panel upgrade', 'breaker panel',
    'light fixture', 'light switch', 'lighting', 'install light',
    'ceiling fan', 'fan installation',
    'switch', 'dimmer', 'dimmer switch',
    'circuit', 'fuse', 'fuse box',
    'power outage', 'no power', 'power issue', 'power problem',
    'flickering', 'flickering lights', 'buzzing', 'dimming',
    'generator', 'backup generator',
    'ev charger', 'ev charging', 'car charger', 'charging station',
    'smoke detector', 'carbon monoxide detector',
    'surge protector', 'whole house surge',
    // Service action keywords
    'schedule', 'scheduling', 'book', 'booking',
    'need someone', 'send someone', 'someone to come out',
    'service call', 'service visit',
    'fix', 'repair', 'install', 'installation',
    'replace', 'replacement', 'upgrade',
    'inspect', 'inspection',
    // General intent
    'need an electrician', 'looking for an electrician',
    'electrical work', 'electrical service', 'electrical repair',
    'electrical problem', 'electrical issue'
  ],
  patterns: [
    /(?:need|want|looking\s+for)\s+(?:an?\s+)?electrician/i,
    /(?:schedule|book|set\s*up)\s+(?:a\s+)?(?:service|repair|visit|inspection)/i,
    /(?:need|want|have)\s+(?:a\s+)?(?:repair|fix|install|replace|upgrade)/i,
    /(?:can\s+(?:you|i|someone))\s+(?:come\s+out|fix|repair|install|replace|look\s+at)/i,
    /(?:outlet|breaker|wiring|panel|switch|circuit|fuse)\s+(?:repair|fix|replace|install|issue|problem)/i,
    /(?:install|replace|upgrade|fix|repair)\s+(?:an?\s+)?(?:outlet|switch|panel|light|fan|fixture|breaker|wiring)/i,
    /(?:power|electric)\s+(?:issue|problem|outage|not\s+working)/i,
    /(?:light|lights)\s+(?:flickering|buzzing|dimming|not\s+working|won'?t\s+turn)/i,
    /(?:send|get)\s+(?:someone|an?\s+electrician)\s+(?:out|over|to)/i,
    /(?:ev|car)\s+(?:charger|charging)/i,
    /(?:need|want)\s+(?:a\s+)?(?:service|someone\s+to)/i,
    /(?:something|issue|problem)\s+(?:with\s+(?:my|the|our))\s+(?:electric|wiring|outlet|switch|panel|light|power)/i,
    /(?:sparking|burning\s+smell|hot\s+(?:outlet|wire|switch))/i
  ]
};

/**
 * Keyword patterns for MANAGE_APPOINTMENT intent detection
 */
const MANAGE_APPOINTMENT_PATTERNS: {
  keywords: string[];
  patterns: RegExp[];
} = {
  keywords: [
    'my appointment', 'my booking', 'check appointment', 'reschedule',
    'cancel appointment', 'cancel my', 'change my appointment',
    'move my appointment', 'when is my appointment', 'upcoming appointment',
    'existing appointment', 'change the time', 'change the date',
    'check my booking', 'cancel booking', 'reschedule my',
    'look up my appointment', 'find my appointment',
  ],
  patterns: [
    /(?:check|view|see|look\s*up|find)\s+(?:my\s+)?(?:appointment|booking)/i,
    /(?:reschedule|change|move|update)\s+(?:my\s+)?(?:appointment|booking|time|date)/i,
    /(?:cancel|remove)\s+(?:my\s+)?(?:appointment|booking)/i,
    /(?:when|what\s+time)\s+is\s+(?:my\s+)?(?:appointment|booking)/i,
    /(?:i\s+(?:need|want)\s+to)\s+(?:reschedule|cancel|change|check)/i,
    /(?:do\s+i\s+have)\s+(?:an?\s+)?(?:appointment|booking)/i,
  ]
};

/**
 * Phrases that indicate uncertainty (need clarification)
 */
const UNCLEAR_INDICATORS = [
  'not sure', "don't know", 'maybe', 'i think', 'probably',
  'can you help', 'what can you', 'what do you', 'how do i'
];

// ============================================
// Electrical Safety Detection
// ============================================

/**
 * Detect if the caller describes an electrical emergency.
 * Returns true for fire, smoke, sparking — caller should be warned.
 * This is NON-BLOCKING: flow continues, but safety message is injected.
 *
 * Supports trade-specific emergency keywords when TradeContext is provided.
 */
export function detectElectricalEmergency(transcript: string, tradeContext?: TradeContext | null): boolean {
  const normalized = transcript.toLowerCase();

  // Default emergency patterns (always checked)
  const defaultPatterns = [
    /\bfire\b/i,
    /\bsmoke\b/i,
    /\bsmoking\b/i,
    /\bsparking\b/i,
    /\bsparks?\b/i,
    /\bburning\s*smell\b/i,
    /\bsmells?\s*(?:like\s+)?burning\b/i,
    /\bflames?\b/i,
    /\belectrical\s+fire\b/i,
    /\bshock(?:ed|ing)?\b/i,
    /\bgot\s+(?:a\s+)?shock/i,
    /\belectrocute/i
  ];

  if (defaultPatterns.some(p => p.test(normalized))) {
    return true;
  }

  // Check trade-specific emergency keywords
  if (tradeContext && tradeContext.emergencyKeywords.length > 0) {
    for (const keyword of tradeContext.emergencyKeywords) {
      if (normalized.includes(keyword.toLowerCase())) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Get safety message for emergencies.
 * Uses trade-specific safety rules when available, otherwise defaults.
 */
export function getEmergencySafetyMessage(tradeContext?: TradeContext | null): string {
  if (tradeContext && tradeContext.safetyRules.length > 0) {
    return tradeContext.safetyRules[0];
  }
  return 'If you are in immediate danger from fire, smoke, or sparking, please call 911 right away. Once you are safe, we can schedule a service visit to address the issue.';
}

/**
 * Create a dynamic intent detector that includes trade-specific keywords.
 * Merges org service match_keywords with the hardcoded patterns.
 */
export function createDynamicIntentDetector(tradeContext: TradeContext): (transcript: string) => {
  intent: Intent;
  confidence: 'high' | 'medium' | 'low';
  matchedPattern?: string;
} {
  // Build extended keyword list from trade context
  const extraKeywords: string[] = [];

  // Add trade names
  for (const trade of tradeContext.availableTrades) {
    extraKeywords.push(trade.name.toLowerCase());
    extraKeywords.push(trade.slug.toLowerCase());
  }

  // Add service keywords
  for (const kw of tradeContext.serviceKeywords) {
    extraKeywords.push(kw.toLowerCase());
  }

  return (transcript: string) => {
    // Try hardcoded detection first (includes MANAGE_APPOINTMENT)
    const result = detectIntent(transcript);
    if (result.intent !== 'UNKNOWN') return result;

    // Try dynamic keywords (trade-specific → BOOK_JOB)
    const normalized = transcript.toLowerCase().trim();
    for (const keyword of extraKeywords) {
      if (normalized.includes(keyword)) {
        return {
          intent: 'BOOK_JOB' as Intent,
          confidence: 'medium' as const,
          matchedPattern: keyword,
        };
      }
    }

    return result;
  };
}

// ============================================
// Appointment Action Detection
// ============================================

/**
 * Detect the specific appointment action from transcript.
 * Returns null if no clear action is detected.
 */
export function detectAppointmentAction(transcript: string): AppointmentAction | null {
  const normalized = transcript.toLowerCase().trim();

  // Reschedule patterns (check first — more specific)
  if (/(?:reschedule|change|move|update|different\s+(?:time|day|date))/i.test(normalized)) {
    return 'reschedule';
  }

  // Cancel patterns
  if (/(?:cancel|remove|delete|don'?t\s+want|no\s+longer)/i.test(normalized)) {
    return 'cancel';
  }

  // Lookup patterns (least specific — fallback)
  if (/(?:check|view|when|what\s+time|details|status|look\s*up|see|find)/i.test(normalized)) {
    return 'lookup';
  }

  return null;
}

// ============================================
// Intent Detection
// ============================================

/**
 * Detect intent from user transcript
 * Returns intent and confidence level
 */
export function detectIntent(transcript: string): {
  intent: Intent;
  confidence: 'high' | 'medium' | 'low';
  matchedPattern?: string;
} {
  const normalized = transcript.toLowerCase().trim();

  // Check for unclear indicators
  let hasUnclearIndicator = false;
  for (const indicator of UNCLEAR_INDICATORS) {
    if (normalized.includes(indicator)) {
      hasUnclearIndicator = true;
      break;
    }
  }

  // Check MANAGE_APPOINTMENT patterns first (more specific — "cancel my appointment" should not match BOOK_JOB)
  for (const keyword of MANAGE_APPOINTMENT_PATTERNS.keywords) {
    const keywordLower = keyword.toLowerCase();
    if (normalized.includes(keywordLower)) {
      return {
        intent: 'MANAGE_APPOINTMENT',
        confidence: hasUnclearIndicator ? 'medium' : 'high',
        matchedPattern: keyword
      };
    }
  }
  for (const pattern of MANAGE_APPOINTMENT_PATTERNS.patterns) {
    if (pattern.test(normalized)) {
      return {
        intent: 'MANAGE_APPOINTMENT',
        confidence: 'medium',
        matchedPattern: pattern.source
      };
    }
  }

  // Check BOOK_JOB keywords (exact match or substring)
  for (const keyword of BOOK_JOB_PATTERNS.keywords) {
    const keywordLower = keyword.toLowerCase();
    if (normalized.includes(keywordLower)) {
      return {
        intent: 'BOOK_JOB',
        confidence: hasUnclearIndicator ? 'medium' : 'high',
        matchedPattern: keyword
      };
    }
  }

  // Check BOOK_JOB regex patterns
  for (const pattern of BOOK_JOB_PATTERNS.patterns) {
    if (pattern.test(normalized)) {
      return {
        intent: 'BOOK_JOB',
        confidence: 'medium',
        matchedPattern: pattern.source
      };
    }
  }

  // Check for generic service-related phrases (likely BOOK_JOB)
  if (/(?:come\s+out|come\s+over|send\s+someone|someone\s+to\s+come)/i.test(normalized)) {
    return { intent: 'BOOK_JOB', confidence: 'medium' };
  }

  // Check for problem descriptions that imply needing service
  if (/(?:not\s+working|broken|stopped|went\s+out|won'?t\s+(?:turn|work|come))/i.test(normalized)) {
    return { intent: 'BOOK_JOB', confidence: 'medium' };
  }

  // Only return UNKNOWN if no intent signals were found
  if (hasUnclearIndicator) {
    return { intent: 'UNKNOWN', confidence: 'low' };
  }

  return { intent: 'UNKNOWN', confidence: 'low' };
}

/**
 * Resolve intent from first user message
 * Locks intent in state if detected with sufficient confidence.
 * When tradeContext is provided, uses dynamic keywords from DB
 * in addition to hardcoded patterns.
 */
export function resolveIntent(
  state: OrchestrationState,
  transcript: string,
  tradeContext?: TradeContext | null
): OrchestrationState {
  // Don't re-evaluate if already locked
  if (state.intentLocked && state.intent !== 'UNKNOWN') {
    return state;
  }

  // Use dynamic detector when trade context is available
  const detection = tradeContext && tradeContext.availableTrades.length > 0
    ? createDynamicIntentDetector(tradeContext)(transcript)
    : detectIntent(transcript);

  // Update state with detected intent
  const newState = { ...state };
  newState.intent = detection.intent;

  // Lock intent if confidence is high or medium
  if (detection.intent !== 'UNKNOWN' &&
      (detection.confidence === 'high' || detection.confidence === 'medium')) {
    newState.intentLocked = true;
  }

  return newState;
}

/**
 * Check if intent needs clarification
 */
export function needsIntentClarification(state: OrchestrationState): boolean {
  return state.intent === 'UNKNOWN' && !state.intentLocked;
}

/**
 * Generate clarification question for unknown intent.
 * Uses trade name when available for contextual questions.
 */
export function getIntentClarificationQuestion(tradeContext?: TradeContext | null): string {
  const tradeName = tradeContext?.resolvedTrade?.name?.toLowerCase()
    || (tradeContext?.availableTrades?.length === 1
      ? tradeContext.availableTrades[0].name.toLowerCase()
      : null);

  if (tradeName) {
    return `Sure! Are you looking to schedule a ${tradeName} service, or do you need help with an existing appointment?`;
  }
  return 'Sure! Are you looking to schedule a service, or do you need help with an existing appointment?';
}

/**
 * Get simplified clarification question (after retry).
 * Uses trade name when available.
 */
export function getSimplifiedClarificationQuestion(tradeContext?: TradeContext | null): string {
  const tradeName = tradeContext?.resolvedTrade?.name?.toLowerCase()
    || (tradeContext?.availableTrades?.length === 1
      ? tradeContext.availableTrades[0].name.toLowerCase()
      : null);

  if (tradeName) {
    return `Would you like to schedule a ${tradeName} service, or check on an existing appointment?`;
  }
  return 'Would you like to schedule a service, or check on an existing appointment?';
}

// ============================================
// Intent Descriptions
// ============================================

/**
 * Get human-readable description of intent.
 * Uses trade name when available.
 */
export function getIntentDescription(intent: Intent, tradeContext?: TradeContext | null): string {
  const tradeName = tradeContext?.resolvedTrade?.name?.toLowerCase() || 'service';
  switch (intent) {
    case 'BOOK_JOB':
      return `schedule a ${tradeName} visit`;
    case 'MANAGE_APPOINTMENT':
      return 'help with your existing appointment';
    case 'UNKNOWN':
    default:
      return `help with your ${tradeName} needs`;
  }
}

/**
 * Get short action verb for intent
 */
export function getIntentVerb(intent: Intent): string {
  switch (intent) {
    case 'BOOK_JOB':
      return 'schedule';
    case 'MANAGE_APPOINTMENT':
      return 'manage';
    case 'UNKNOWN':
    default:
      return 'help with';
  }
}
