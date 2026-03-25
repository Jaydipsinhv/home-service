/**
 * Response Policy Engine
 * 
 * PURPOSE:
 * Determine HOW to respond based on conversation state and intent.
 * The LLM fills in the WORDS, but this engine controls:
 * - Emotional tone
 * - Pacing/timing
 * - Template selection
 * - Safety guardrails
 * 
 * POLICIES:
 * - CALM_ACKNOWLEDGE: Standard calm acknowledgment
 * - REASSURE_THEN_ASK: Extra reassurance before asking
 * - SIMPLE_CLARIFY: Simplified language clarification
 * - CONFIRM_SLOWLY: Slow, clear confirmation
 * - ESCALATE_TO_HUMAN: Offer human assistance
 */

import { createLogger } from '../../../utils/logger.js';
import { 
  ConversationState, 
  EmotionState, 
  ConfusionLevel, 
  UrgencyLevel 
} from './conversation-state.engine.js';

const FILE = 'features/call-session/engine/response-policy.engine.ts';
const logger = createLogger(FILE);

// ============================================
// Types
// ============================================

/**
 * Response policy types
 */
export type ResponsePolicy = 
  | 'LISTEN_ONLY'         // Acknowledge emotion without advancing task
  | 'CALM_ACKNOWLEDGE'    // Standard calm acknowledgment
  | 'REASSURE_THEN_ASK'   // Extra reassurance before asking
  | 'SIMPLE_CLARIFY'      // Simplified language for confused customers
  | 'CONFIRM_SLOWLY'      // Slow, deliberate confirmation
  | 'ESCALATE_TO_HUMAN';  // Offer to transfer to human

/**
 * Context for policy selection
 */
export interface PolicyContext {
  /** Current conversation state */
  state: ConversationState;
  
  /** Current intent being handled */
  intent: string;
  
  /** Phase of the conversation flow */
  phase: 'greeting' | 'collecting' | 'confirming' | 'completing';
  
  /** Whether this is a response to a validation error */
  isErrorRecovery: boolean;
  
  /** Whether human escalation is allowed */
  humanEscalationAllowed: boolean;
}

/**
 * Decision output from policy engine
 */
export interface PolicyDecision {
  /** Selected policy */
  policy: ResponsePolicy;
  
  /** Response delay in milliseconds */
  responseDelayMs: number;
  
  /** Whether to use simplified language */
  simplifyLanguage: boolean;
  
  /** Whether to add extra pauses in speech (SSML) */
  addPauses: boolean;
  
  /** Selected template for response prefix */
  templatePrefix: ResponseTemplate | null;
  
  /** Additional instructions for LLM */
  llmInstructions: string[];
  
  /** Safety flags */
  safety: {
    blockElectricalAdvice: boolean;
    requireConfirmation: boolean;
    offerHumanEscalation: boolean;
  };
  
  // --- Two-Phase Response (Improvement 3) ---
  
  /** Whether response needs acknowledgement before main content */
  requiresAcknowledgement: boolean;
  
  /** Template for acknowledgement phrase (if applicable) */
  acknowledgementTemplate: string | null;
  
  /** Delay between acknowledgement and main response (ms) */
  secondaryDelayMs: number;
}

/**
 * Pre-defined response templates
 * Rotated to avoid robotic repetition
 */
export interface ResponseTemplate {
  id: string;
  category: 'listen' | 'acknowledge' | 'reassure' | 'clarify' | 'confirm' | 'escalate';
  text: string;
  /** Use count for rotation */
  useCount: number;
}

// ============================================
// Response Templates (Step 4)
// ============================================

/**
 * Fixed set of response templates
 * These are calm, neutral, and safe
 * NO electrical diagnosis or pricing estimates
 * NO emotional promises
 */
const RESPONSE_TEMPLATES: ResponseTemplate[] = [
  // Listen-only templates - warm, empathetic acknowledgements
  { id: 'listen-1', category: 'listen', text: "Okay...", useCount: 0 },
  { id: 'listen-2', category: 'listen', text: "I completely understand.", useCount: 0 },
  { id: 'listen-3', category: 'listen', text: "Alright.", useCount: 0 },
  { id: 'listen-4', category: 'listen', text: "Mm-hmm, I'm listening.", useCount: 0 },
  { id: 'listen-5', category: 'listen', text: "I hear you.", useCount: 0 },
  
  // Acknowledge templates - warm and personal
  { id: 'ack-1', category: 'acknowledge', text: "I understand completely.", useCount: 0 },
  { id: 'ack-2', category: 'acknowledge', text: "Got it, thank you.", useCount: 0 },
  { id: 'ack-3', category: 'acknowledge', text: "Perfect, thank you for that.", useCount: 0 },
  { id: 'ack-4', category: 'acknowledge', text: "Alright, I appreciate that.", useCount: 0 },
  { id: 'ack-5', category: 'acknowledge', text: "Thank you for sharing that with me.", useCount: 0 },
  
  // Reassure templates - caring and supportive (NO electrical diagnosis)
  { id: 'reassure-1', category: 'reassure', text: "That's completely alright.", useCount: 0 },
  { id: 'reassure-2', category: 'reassure', text: "No problem at all, I'm here to help.", useCount: 0 },
  { id: 'reassure-3', category: 'reassure', text: "Please, take all the time you need.", useCount: 0 },
  { id: 'reassure-4', category: 'reassure', text: "There's no rush at all.", useCount: 0 },
  { id: 'reassure-5', category: 'reassure', text: "I'm right here to help you.", useCount: 0 },
  { id: 'reassure-6', category: 'reassure', text: "Let me take care of that for you.", useCount: 0 },
  { id: 'reassure-7', category: 'reassure', text: "I appreciate your patience.", useCount: 0 },
  
  // Clarify templates - friendly and helpful
  { id: 'clarify-1', category: 'clarify', text: "Let me just make sure I have that right.", useCount: 0 },
  { id: 'clarify-2', category: 'clarify', text: "I just need one more piece of information.", useCount: 0 },
  { id: 'clarify-3', category: 'clarify', text: "Could you help me with just one thing?", useCount: 0 },
  { id: 'clarify-4', category: 'clarify', text: "I want to make sure I get this right for you.", useCount: 0 },
  
  // Confirm templates - deliberate, personal pacing
  { id: 'confirm-1', category: 'confirm', text: "Alright... just to confirm with you...", useCount: 0 },
  { id: 'confirm-2', category: 'confirm', text: "Okay... let me make sure I have everything right...", useCount: 0 },
  { id: 'confirm-3', category: 'confirm', text: "Just to be sure I have this correct...", useCount: 0 },
  { id: 'confirm-4', category: 'confirm', text: "Before I go ahead... let me confirm this with you...", useCount: 0 },
  { id: 'confirm-5', category: 'confirm', text: "I want to double-check this with you to make sure...", useCount: 0 },
  
  // Escalate templates - caring handoff
  { id: 'escalate-1', category: 'escalate', text: "I want to make sure you get the best possible help.", useCount: 0 },
  { id: 'escalate-2', category: 'escalate', text: "Let me connect you with someone who can help you further.", useCount: 0 },
  { id: 'escalate-3', category: 'escalate', text: "I think our team can help you better with this directly.", useCount: 0 },
];

/**
 * Short acknowledgement phrases for two-phase responses
 * Warm, natural interjections before the main response
 */
const ACKNOWLEDGEMENT_PHRASES = [
  "Okay...",
  "Alright...",
  "I see...",
  "Got it, thank you...",
  "Mm-hmm...",
  "Of course...",
  "Absolutely...",
];

// ============================================
// Timing Constants (Improvement 5: Pacing Tuning)
// ============================================

const RESPONSE_TIMING = {
  /** LISTEN_ONLY - short pause, just acknowledgement */
  listenOnly: { min: 300, max: 400 },
  
  /** Normal/CALM_ACKNOWLEDGE response delay (ms) */
  normal: { min: 400, max: 600 },
  
  /** Emotional/anxious (REASSURE_THEN_ASK) response delay (ms) - slower */
  emotional: { min: 600, max: 800 },
  
  /** CONFIRM_SLOWLY - deliberate pause (Improvement 4) */
  confirmation: { min: 700, max: 900 },
  
  /** Error recovery / SIMPLE_CLARIFY delay (ms) - calm pacing */
  errorRecovery: { min: 600, max: 800 },
  
  /** Distressed customer delay (ms) - extra slow */
  distressed: { min: 800, max: 1000 },
  
  /** Secondary delay between acknowledgement and main response (ms) */
  acknowledgementGap: { min: 300, max: 500 },
} as const;

// ============================================
// Response Policy Engine
// ============================================

export class ResponsePolicyEngine {
  private sessionId: string;
  private templateUsage: Map<string, number> = new Map();
  
  constructor(sessionId: string) {
    this.sessionId = sessionId;
    
    // Initialize template usage tracking
    RESPONSE_TEMPLATES.forEach(t => this.templateUsage.set(t.id, 0));
    
    logger.info('constructor', 'Response policy engine initialized', {
      sessionId
    });
  }
  
  /**
   * Select response policy based on conversation state and context
   */
  selectPolicy(context: PolicyContext): PolicyDecision {
    const { state, intent, phase, isErrorRecovery, humanEscalationAllowed } = context;
    
    // Determine base policy from state (pass phase for context-aware decisions)
    let policy = this.determinePolicy(state, isErrorRecovery, humanEscalationAllowed, phase);
    
    // Calculate response delay
    const responseDelayMs = this.calculateDelay(state, policy, isErrorRecovery);
    
    // Determine if we should simplify language
    const simplifyLanguage = this.shouldSimplify(state, policy);
    
    // Determine if we need extra pauses
    const addPauses = this.shouldAddPauses(state, policy);
    
    // Select appropriate template
    const templatePrefix = this.selectTemplate(policy, phase);
    
    // Build LLM instructions
    const llmInstructions = this.buildLLMInstructions(state, policy, intent);
    
    // Safety flags
    const safety = {
      blockElectricalAdvice: true, // ALWAYS block electrical diagnosis/pricing
      requireConfirmation: phase === 'confirming' || state.confusionLevel >= 1,
      offerHumanEscalation: policy === 'ESCALATE_TO_HUMAN'
    };
    
    // Two-phase response logic (Improvement 3)
    const { requiresAcknowledgement, acknowledgementTemplate, secondaryDelayMs } = 
      this.determineTwoPhaseResponse(state, policy, phase);
    
    const decision: PolicyDecision = {
      policy,
      responseDelayMs,
      simplifyLanguage,
      addPauses,
      templatePrefix,
      llmInstructions,
      safety,
      requiresAcknowledgement,
      acknowledgementTemplate,
      secondaryDelayMs
    };
    
    logger.info('selectPolicy', 'Policy selected', {
      sessionId: this.sessionId,
      policy,
      emotion: state.emotion,
      confusion: state.confusionLevel,
      urgency: state.urgency,
      delay: responseDelayMs,
      template: templatePrefix?.id || 'none',
      twoPhase: requiresAcknowledgement
    });
    
    return decision;
  }
  
  /** Track previous intent for LISTEN_ONLY detection */
  private previousIntent: string | null = null;
  
  /**
   * Determine which policy to use based on state
   */
  private determinePolicy(
    state: ConversationState, 
    isErrorRecovery: boolean,
    humanEscalationAllowed: boolean,
    phase: 'greeting' | 'collecting' | 'confirming' | 'completing'
  ): ResponsePolicy {
    // Highest priority: check for escalation conditions
    if (humanEscalationAllowed) {
      // High urgency = immediate escalation offer
      if (state.urgency === 'high') {
        return 'ESCALATE_TO_HUMAN';
      }
      
      // Repeated failures + frustration
      if (state.repetitionCount >= 2 && state.frustrationDetected) {
        return 'ESCALATE_TO_HUMAN';
      }
      
      // Too many unclear turns
      if (state.unclearTurnCount >= 3) {
        return 'ESCALATE_TO_HUMAN';
      }
    }
    
    // -------------------------------------------
    // LISTEN_ONLY Policy (Improvement 1)
    // Acknowledge emotion without advancing task
    // -------------------------------------------
    // CRITICAL FIX: Skip LISTEN_ONLY during:
    // - 'confirming' phase (user just said yes/confirmed)
    // - Affirmative responses (yes, correct, that's right)
    // This prevents the agent from getting stuck after user confirms
    const isConfirmingPhase = phase === 'confirming';
    const isAffirmativeResponse = state.isAffirmativeResponse;
    
    // Log when we skip LISTEN_ONLY due to confirmation context
    if (isConfirmingPhase || isAffirmativeResponse) {
      logger.info('determinePolicy', 'Skipping LISTEN_ONLY for confirmation context', {
        sessionId: this.sessionId,
        phase,
        isAffirmativeResponse,
        emotion: state.emotion
      });
    }
    
    // Trigger LISTEN_ONLY only when:
    // - Emotion is not neutral (customer expressing feeling)
    // - Intent is unknown or unchanged (no clear actionable request)
    // - Confusion level is low (they're not confused, just emotional)
    // - NOT in confirming phase
    // - NOT an affirmative response
    const intentUnchanged = !state.lastIntent || state.lastIntent === this.previousIntent;
    if (
      state.emotion !== 'neutral' &&
      intentUnchanged &&
      state.confusionLevel < 2 &&
      !isErrorRecovery &&
      !isConfirmingPhase &&
      !isAffirmativeResponse
    ) {
      // Only use LISTEN_ONLY occasionally, not repeatedly
      // After 2 consecutive emotional turns, switch to REASSURE_THEN_ASK
      if (state.turnCount > 1 && state.repetitionCount === 0) {
        this.previousIntent = state.lastIntent;
        return 'LISTEN_ONLY';
      }
    }
    
    // Update previous intent tracking
    this.previousIntent = state.lastIntent;
    
    // Distressed or very anxious - reassure first
    if (state.emotion === 'distressed') {
      return 'REASSURE_THEN_ASK';
    }
    
    // Significant confusion - simplify
    if (state.confusionLevel === 2) {
      return 'SIMPLE_CLARIFY';
    }
    
    // Anxious customer - reassure then ask
    if (state.emotion === 'anxious') {
      return 'REASSURE_THEN_ASK';
    }
    
    // Any repetition - needs confirmation
    if (state.repetitionCount >= 1 || state.confusionLevel === 1) {
      return 'CONFIRM_SLOWLY';
    }
    
    // Error recovery needs careful handling
    if (isErrorRecovery) {
      return 'SIMPLE_CLARIFY';
    }
    
    // Default: calm acknowledgment
    return 'CALM_ACKNOWLEDGE';
  }
  
  /**
   * Calculate response delay based on state and policy
   * Improvement 5: Tuned pacing per policy type
   */
  private calculateDelay(
    state: ConversationState, 
    policy: ResponsePolicy,
    isErrorRecovery: boolean
  ): number {
    let min: number;
    let max: number;
    
    // LISTEN_ONLY gets shortest pause - just acknowledgement
    if (policy === 'LISTEN_ONLY') {
      min = RESPONSE_TIMING.listenOnly.min;
      max = RESPONSE_TIMING.listenOnly.max;
    }
    // Distressed customers get slowest responses
    else if (state.emotion === 'distressed') {
      min = RESPONSE_TIMING.distressed.min;
      max = RESPONSE_TIMING.distressed.max;
    }
    // CONFIRM_SLOWLY gets deliberate pause (Improvement 4)
    else if (policy === 'CONFIRM_SLOWLY') {
      min = RESPONSE_TIMING.confirmation.min;
      max = RESPONSE_TIMING.confirmation.max;
    }
    // Anxious customers / REASSURE_THEN_ASK get slower responses
    else if (state.emotion === 'anxious' || policy === 'REASSURE_THEN_ASK') {
      min = RESPONSE_TIMING.emotional.min;
      max = RESPONSE_TIMING.emotional.max;
    }
    // Error recovery / SIMPLE_CLARIFY needs calm pacing
    else if (isErrorRecovery || policy === 'SIMPLE_CLARIFY') {
      min = RESPONSE_TIMING.errorRecovery.min;
      max = RESPONSE_TIMING.errorRecovery.max;
    }
    // Default: normal pacing
    else {
      min = RESPONSE_TIMING.normal.min;
      max = RESPONSE_TIMING.normal.max;
    }
    
    // Random within range for natural feel
    return min + Math.floor(Math.random() * (max - min));
  }
  
  /**
   * Determine two-phase response parameters (Improvement 3)
   * Some responses should have: acknowledgement → pause → main content
   */
  private determineTwoPhaseResponse(
    state: ConversationState,
    policy: ResponsePolicy,
    phase: 'greeting' | 'collecting' | 'confirming' | 'completing'
  ): {
    requiresAcknowledgement: boolean;
    acknowledgementTemplate: string | null;
    secondaryDelayMs: number;
  } {
    // LISTEN_ONLY never needs two-phase - it's JUST the acknowledgement
    if (policy === 'LISTEN_ONLY') {
      return {
        requiresAcknowledgement: false,
        acknowledgementTemplate: null,
        secondaryDelayMs: 0
      };
    }
    
    // Greeting phase doesn't need acknowledgement prefix
    if (phase === 'greeting') {
      return {
        requiresAcknowledgement: false,
        acknowledgementTemplate: null,
        secondaryDelayMs: 0
      };
    }
    
    // Policies that benefit from ACK → pause → main response
    const needsAck = 
      policy === 'REASSURE_THEN_ASK' ||
      policy === 'CONFIRM_SLOWLY' ||
      policy === 'SIMPLE_CLARIFY' ||
      state.emotion !== 'neutral';
    
    if (needsAck) {
      // Select a random acknowledgement phrase
      const phrase = ACKNOWLEDGEMENT_PHRASES[
        Math.floor(Math.random() * ACKNOWLEDGEMENT_PHRASES.length)
      ];
      
      // Calculate gap between ack and main response
      const gapTiming = RESPONSE_TIMING.acknowledgementGap;
      const secondaryDelayMs = gapTiming.min + 
        Math.floor(Math.random() * (gapTiming.max - gapTiming.min));
      
      return {
        requiresAcknowledgement: true,
        acknowledgementTemplate: phrase,
        secondaryDelayMs
      };
    }
    
    return {
      requiresAcknowledgement: false,
      acknowledgementTemplate: null,
      secondaryDelayMs: 0
    };
  }
  
  /**
   * Determine if language should be simplified
   */
  private shouldSimplify(state: ConversationState, policy: ResponsePolicy): boolean {
    return (
      state.confusionLevel >= 1 ||
      state.repetitionCount >= 2 ||
      policy === 'SIMPLE_CLARIFY' ||
      state.emotion === 'distressed'
    );
  }
  
  /**
   * Determine if extra pauses should be added (SSML)
   */
  private shouldAddPauses(state: ConversationState, policy: ResponsePolicy): boolean {
    return (
      state.emotion !== 'neutral' ||
      state.confusionLevel >= 1 ||
      policy === 'CONFIRM_SLOWLY' ||
      policy === 'REASSURE_THEN_ASK'
    );
  }
  
  /**
   * Select a template, rotating to avoid repetition
   */
  private selectTemplate(
    policy: ResponsePolicy, 
    phase: 'greeting' | 'collecting' | 'confirming' | 'completing'
  ): ResponseTemplate | null {
    // Map policy to template category
    let category: ResponseTemplate['category'];
    switch (policy) {
      case 'LISTEN_ONLY':
        category = 'listen';
        break;
      case 'CALM_ACKNOWLEDGE':
        category = 'acknowledge';
        break;
      case 'REASSURE_THEN_ASK':
        category = 'reassure';
        break;
      case 'SIMPLE_CLARIFY':
        category = 'clarify';
        break;
      case 'CONFIRM_SLOWLY':
        category = 'confirm';
        break;
      case 'ESCALATE_TO_HUMAN':
        category = 'escalate';
        break;
      default:
        return null;
    }
    
    // Get templates in category
    const categoryTemplates = RESPONSE_TEMPLATES.filter(t => t.category === category);
    if (categoryTemplates.length === 0) return null;
    
    // Select least-used template
    let leastUsed = categoryTemplates[0];
    let minUsage = this.templateUsage.get(leastUsed.id) || 0;
    
    for (const template of categoryTemplates) {
      const usage = this.templateUsage.get(template.id) || 0;
      if (usage < minUsage) {
        minUsage = usage;
        leastUsed = template;
      }
    }
    
    // Track usage
    this.templateUsage.set(leastUsed.id, minUsage + 1);
    
    return { ...leastUsed, useCount: minUsage + 1 };
  }
  
  /**
   * Build instructions for the LLM
   * These guide the LLM on tone and content restrictions
   */
  private buildLLMInstructions(
    state: ConversationState, 
    policy: ResponsePolicy,
    intent: string
  ): string[] {
    const instructions: string[] = [];
    
    // ALWAYS include safety guardrails
    instructions.push('NEVER diagnose electrical issues or estimate pricing.');
    instructions.push('NEVER say "it should be fine" or similar reassurance about electrical safety.');
    instructions.push('NEVER make promises about repair outcomes.');
    
    // Policy-specific instructions
    switch (policy) {
      case 'LISTEN_ONLY':
        // Improvement 1: Acknowledge emotion without advancing task
        instructions.push('RESPOND WITH ONLY A SHORT ACKNOWLEDGEMENT.');
        instructions.push('Do NOT ask any questions.');
        instructions.push('Do NOT capture any data.');
        instructions.push('Do NOT advance the conversation flow.');
        instructions.push('Just acknowledge you heard them - nothing more.');
        instructions.push('Example: "Okay..." or "I understand." or "Alright."');
        break;
        
      case 'CALM_ACKNOWLEDGE':
        instructions.push('Respond in a calm, professional manner.');
        instructions.push('Keep response concise.');
        break;
        
      case 'REASSURE_THEN_ASK':
        instructions.push('Start with a brief reassurance.');
        instructions.push('Use a gentle, patient tone.');
        instructions.push('Ask one question at a time.');
        break;
        
      case 'SIMPLE_CLARIFY':
        instructions.push('Use simple, clear language.');
        instructions.push('Avoid technical jargon.');
        instructions.push('Ask one specific question.');
        instructions.push('Keep sentences short.');
        break;
        
      case 'CONFIRM_SLOWLY':
        // Improvement 4: Slower, careful confirmations
        instructions.push('Speak slowly and deliberately.');
        instructions.push('Use multi-part phrasing: "Alright... just to confirm..."');
        instructions.push('Add natural pauses with "..." in your response.');
        instructions.push('Wait for customer to confirm before proceeding.');
        break;
        
      case 'ESCALATE_TO_HUMAN':
        instructions.push('Politely offer to connect with a human.');
        instructions.push('Do not make the customer feel like a burden.');
        instructions.push('Acknowledge their situation.');
        break;
    }
    
    // State-specific additions
    if (state.emotion === 'anxious') {
      instructions.push('Customer seems anxious - be extra gentle.');
    }
    
    if (state.emotion === 'distressed') {
      instructions.push('Customer is distressed - prioritize empathy and brevity.');
    }
    
    if (state.frustrationDetected) {
      instructions.push('Customer has shown frustration - acknowledge this and simplify.');
    }
    
    if (state.repetitionCount >= 2) {
      instructions.push('Customer has repeated themselves - acknowledge this explicitly.');
    }
    
    return instructions;
  }
  
  /**
   * Get SSML markup for pauses if supported
   */
  getSSMLPauses(policy: ResponsePolicy, state: ConversationState): {
    beforeResponse: string;
    betweenSentences: string;
    afterQuestion: string;
  } {
    // Base pause durations
    let beforeMs = 200;
    let betweenMs = 300;
    let afterMs = 400;
    
    // Adjust based on state
    if (state.emotion === 'distressed') {
      beforeMs += 300;
      betweenMs += 200;
      afterMs += 300;
    } else if (state.emotion === 'anxious') {
      beforeMs += 200;
      betweenMs += 100;
      afterMs += 200;
    }
    
    if (policy === 'CONFIRM_SLOWLY') {
      betweenMs += 200;
    }
    
    return {
      beforeResponse: `<break time="${beforeMs}ms"/>`,
      betweenSentences: `<break time="${betweenMs}ms"/>`,
      afterQuestion: `<break time="${afterMs}ms"/>`
    };
  }
  
  /**
   * Reset template usage (for testing or new session context)
   */
  resetTemplateUsage(): void {
    RESPONSE_TEMPLATES.forEach(t => this.templateUsage.set(t.id, 0));
  }
  
  /**
   * Get summary for debugging
   */
  getSummary(): Record<string, any> {
    return {
      sessionId: this.sessionId,
      templateUsage: Object.fromEntries(this.templateUsage)
    };
  }
}

