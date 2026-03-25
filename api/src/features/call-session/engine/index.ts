/**
 * Conversation State Engine Module
 * 
 * Provides state tracking and response policy for home service voice interactions.
 * The engine determines HOW to respond based on customer emotional/cognitive state.
 */

export {
  ConversationStateEngine,
  type ConversationState,
  type ConversationEvent,
  type EmotionState,
  type UrgencyLevel,
  type ConfusionLevel,
  type TranscriptSignals,
  type StateChangeEvent
} from './conversation-state.engine.js';

export {
  ResponsePolicyEngine,
  type ResponsePolicy,
  type PolicyContext,
  type PolicyDecision,
  type ResponseTemplate
} from './response-policy.engine.js';

export {
  SpeechControlEngine,
  type TurnState,
  type SpeechControlCallbacks
} from './speech-control.engine.js';

