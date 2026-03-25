/**
 * Error Recovery Service
 * 
 * STEP 7: Error and Recovery
 * 
 * PURPOSE:
 * Handle backend validation failures and errors with calm, customer-appropriate responses.
 * 
 * RULES:
 * - If backend validation fails: Ask the user to repeat calmly
 * - Do NOT attempt to fix data automatically
 * - If repetitionCount >= 2: Simplify language, slow pacing
 * - Offer human escalation if allowed and threshold reached
 * 
 * This service works with:
 * - ConversationStateEngine (customer emotional/cognitive state)
 * - ResponsePolicyEngine (how to respond)
 */

import { createLogger } from '../../../utils/logger.js';
import { ConversationState } from '../engine/conversation-state.engine.js';

const FILE = 'features/call-session/services/error-recovery.service.ts';
const logger = createLogger(FILE);

// ============================================
// Types
// ============================================

export type ErrorCategory = 
  | 'validation'       // Backend validation failed
  | 'missing_data'     // Required data not provided
  | 'format'           // Wrong format
  | 'system'           // System error
  | 'timeout'          // Request timed out
  | 'unavailable';     // Service unavailable

export interface ErrorContext {
  /** The field or operation that failed */
  field?: string;
  
  /** Technical error message (not shown to customer) */
  technicalError?: string;
  
  /** Number of times this specific error has occurred */
  occurrenceCount: number;
  
  /** Current conversation state */
  conversationState?: ConversationState;
  
  /** Whether human escalation is allowed */
  humanEscalationAllowed: boolean;
}

export interface RecoveryResponse {
  /** Message for the AI to speak */
  message: string;
  
  /** Whether to use simplified language */
  simplify: boolean;
  
  /** Additional delay before responding (ms) */
  additionalDelayMs: number;
  
  /** Whether to offer human escalation */
  offerEscalation: boolean;
  
  /** Specific question to ask (if applicable) */
  clarificationQuestion?: string;
  
  /** Instructions for the LLM */
  llmInstructions: string[];
}

// ============================================
// Calm Recovery Messages
// ============================================

/**
 * Recovery messages by category
 * Designed to be calm, non-blaming, and supportive
 */
const RECOVERY_MESSAGES: Record<ErrorCategory, {
  standard: string[];
  simplified: string[];
}> = {
  validation: {
    standard: [
      "I didn't quite get that. Could you tell me again?",
      "Let me make sure I have this right. Could you repeat that?",
      "I want to make sure I capture this correctly. Could you say that once more?",
    ],
    simplified: [
      "Could you say that again?",
      "One more time, please?",
      "Could you repeat that?",
    ]
  },
  missing_data: {
    standard: [
      "I still need a bit more information.",
      "I'm missing some details. Let me ask you about that.",
      "I need one more piece of information.",
    ],
    simplified: [
      "I need a bit more information.",
      "Could you help me with one thing?",
      "I need one more detail.",
    ]
  },
  format: {
    standard: [
      "I'm having trouble with that format. Could you tell me in a different way?",
      "Let me try that differently. Could you tell me again?",
      "I want to make sure I understand. Could you say that another way?",
    ],
    simplified: [
      "Could you say that differently?",
      "Could you try again?",
      "Let me try that again.",
    ]
  },
  system: {
    standard: [
      "I'm having a moment here. Just one second.",
      "Let me try that again.",
      "Bear with me for just a moment.",
    ],
    simplified: [
      "One moment please.",
      "Let me try again.",
      "Just a moment.",
    ]
  },
  timeout: {
    standard: [
      "That's taking a little longer than expected. Let me check.",
      "I'm still working on that. Just a moment.",
      "Bear with me, this is taking a moment.",
    ],
    simplified: [
      "One moment.",
      "Still checking.",
      "Just a moment.",
    ]
  },
  unavailable: {
    standard: [
      "I'm not able to do that right now. Let me see what else I can help with.",
      "That's not available at the moment. Is there something else I can help with?",
      "I can't access that right now. What else can I help you with?",
    ],
    simplified: [
      "That's not available right now.",
      "I can't do that at the moment.",
      "Let me help with something else.",
    ]
  }
};

/**
 * Escalation messages
 */
const ESCALATION_MESSAGES = {
  standard: [
    "I want to make sure you get the help you need. Let me connect you with someone who can assist better.",
    "I think it would be best if you spoke with our team directly. Let me transfer you.",
    "To make sure we get this right, I'd like to connect you with a team member.",
  ],
  simplified: [
    "Let me get someone to help you.",
    "I'll connect you with someone.",
    "Let me transfer you to our team.",
  ]
};

// ============================================
// Error Recovery Service
// ============================================

export class ErrorRecoveryService {
  private sessionId: string;
  private errorCounts: Map<string, number> = new Map();
  private usedMessages: Set<string> = new Set();
  private totalErrors: number = 0;
  
  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }
  
  /**
   * Get appropriate recovery response for an error
   * 
   * @param category - Type of error
   * @param context - Error context and conversation state
   */
  getRecoveryResponse(
    category: ErrorCategory,
    context: ErrorContext
  ): RecoveryResponse {
    // Track error occurrence
    const errorKey = `${category}:${context.field || 'general'}`;
    const count = (this.errorCounts.get(errorKey) || 0) + 1;
    this.errorCounts.set(errorKey, count);
    this.totalErrors++;
    
    // Determine if we should simplify
    const shouldSimplify = this.shouldSimplify(context, count);
    
    // Determine if we should escalate
    const shouldEscalate = this.shouldEscalate(context, count);
    
    // Calculate additional delay
    const additionalDelay = this.calculateDelay(context, count);
    
    // Get recovery message
    const message = shouldEscalate 
      ? this.getEscalationMessage(shouldSimplify)
      : this.getRecoveryMessage(category, shouldSimplify);
    
    // Build LLM instructions
    const llmInstructions = this.buildLLMInstructions(category, context, count);
    
    const response: RecoveryResponse = {
      message,
      simplify: shouldSimplify,
      additionalDelayMs: additionalDelay,
      offerEscalation: shouldEscalate && context.humanEscalationAllowed,
      llmInstructions
    };
    
    // Add clarification question if applicable
    if (context.field) {
      response.clarificationQuestion = this.getClarificationForField(
        context.field, 
        shouldSimplify
      );
    }
    
    logger.info('getRecoveryResponse', 'Recovery response generated', {
      sessionId: this.sessionId,
      category,
      field: context.field,
      errorCount: count,
      totalErrors: this.totalErrors,
      simplify: shouldSimplify,
      escalate: shouldEscalate
    });
    
    return response;
  }
  
  /**
   * Determine if we should simplify language
   */
  private shouldSimplify(context: ErrorContext, errorCount: number): boolean {
    // Simplify if multiple errors
    if (errorCount >= 2) return true;
    
    // Simplify based on conversation state
    if (context.conversationState) {
      if (context.conversationState.confusionLevel >= 1) return true;
      if (context.conversationState.emotion === 'distressed') return true;
      if (context.conversationState.repetitionCount >= 2) return true;
    }
    
    return false;
  }
  
  /**
   * Determine if we should escalate to human
   */
  private shouldEscalate(context: ErrorContext, errorCount: number): boolean {
    // Don't escalate if not allowed
    if (!context.humanEscalationAllowed) return false;
    
    // Escalate after too many errors on same field
    if (errorCount >= 3) return true;
    
    // Escalate based on conversation state
    if (context.conversationState) {
      if (context.conversationState.urgency === 'high') return true;
      if (context.conversationState.frustrationDetected && 
          context.conversationState.repetitionCount >= 2) return true;
    }
    
    // Escalate after too many total errors
    if (this.totalErrors >= 5) return true;
    
    return false;
  }
  
  /**
   * Calculate additional delay based on context
   */
  private calculateDelay(context: ErrorContext, errorCount: number): number {
    let delay = 0;
    
    // Add delay for repeated errors
    delay += Math.min(errorCount * 100, 300);
    
    // Add delay for emotional state
    if (context.conversationState) {
      if (context.conversationState.emotion === 'distressed') {
        delay += 300;
      } else if (context.conversationState.emotion === 'anxious') {
        delay += 200;
      }
    }
    
    return delay;
  }
  
  /**
   * Get a recovery message, avoiding repetition
   */
  private getRecoveryMessage(category: ErrorCategory, simplified: boolean): string {
    const messages = simplified 
      ? RECOVERY_MESSAGES[category].simplified
      : RECOVERY_MESSAGES[category].standard;
    
    // Find unused message
    for (const msg of messages) {
      if (!this.usedMessages.has(msg)) {
        this.usedMessages.add(msg);
        return msg;
      }
    }
    
    // All used - reset and use first
    messages.forEach(m => this.usedMessages.delete(m));
    this.usedMessages.add(messages[0]);
    return messages[0];
  }
  
  /**
   * Get escalation message
   */
  private getEscalationMessage(simplified: boolean): string {
    const messages = simplified 
      ? ESCALATION_MESSAGES.simplified
      : ESCALATION_MESSAGES.standard;
    
    return messages[Math.floor(Math.random() * messages.length)];
  }
  
  /**
   * Get clarification question for a specific field
   */
  private getClarificationForField(field: string, simplified: boolean): string {
    const fieldQuestions: Record<string, { standard: string; simplified: string }> = {
      first_name: {
        standard: "Could you tell me your first name?",
        simplified: "What is your first name?"
      },
      last_name: {
        standard: "Could you tell me your last name?",
        simplified: "What is your last name?"
      },
      phone_number: {
        standard: "Could you give me your phone number?",
        simplified: "What is your phone number?"
      },
      service_type: {
        standard: "What type of service do you need?",
        simplified: "What work do you need done?"
      },
      service_address: {
        standard: "What is the address where you need the service?",
        simplified: "What is the service address?"
      },
      preferred_time: {
        standard: "When works best for the service visit?",
        simplified: "What day works for you?"
      }
    };
    
    const questions = fieldQuestions[field.toLowerCase()];
    if (questions) {
      return simplified ? questions.simplified : questions.standard;
    }
    
    return simplified 
      ? "Could you help me with that?" 
      : "Could you tell me that again?";
  }
  
  /**
   * Build LLM instructions for recovery
   */
  private buildLLMInstructions(
    category: ErrorCategory,
    context: ErrorContext,
    errorCount: number
  ): string[] {
    const instructions: string[] = [];
    
    // Always include safety
    instructions.push('NEVER diagnose issues or estimate pricing.');
    instructions.push('Do NOT attempt to fix or guess the correct data.');
    
    // Error-specific instructions
    switch (category) {
      case 'validation':
        instructions.push('Ask the customer to repeat the information.');
        instructions.push('Do not suggest what you think they meant.');
        break;
      case 'missing_data':
        instructions.push('Ask for the specific missing information.');
        instructions.push('Ask one question at a time.');
        break;
      case 'format':
        instructions.push('Ask for the information in a clearer way.');
        instructions.push('Give an example of the format needed.');
        break;
      case 'system':
      case 'timeout':
        instructions.push('Briefly acknowledge the delay.');
        instructions.push('Do not over-explain technical issues.');
        break;
      case 'unavailable':
        instructions.push('Offer alternative ways to help.');
        instructions.push('Do not make promises about when it will be available.');
        break;
    }
    
    // Context-specific additions
    if (errorCount >= 2) {
      instructions.push('Customer has had multiple attempts - be extra patient.');
      instructions.push('Use simpler language.');
    }
    
    if (context.conversationState?.emotion === 'anxious') {
      instructions.push('Customer seems anxious - be reassuring but brief.');
    }
    
    if (context.conversationState?.emotion === 'distressed') {
      instructions.push('Customer is distressed - prioritize empathy.');
    }
    
    return instructions;
  }
  
  /**
   * Get summary for debugging
   */
  getSummary(): Record<string, any> {
    return {
      sessionId: this.sessionId,
      totalErrors: this.totalErrors,
      errorCounts: Object.fromEntries(this.errorCounts),
      usedMessageCount: this.usedMessages.size
    };
  }
  
  /**
   * Reset service state
   */
  reset(): void {
    this.errorCounts.clear();
    this.usedMessages.clear();
    this.totalErrors = 0;
  }
}

