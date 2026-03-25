/**
 * Voice Delivery Service
 * 
 * STEP 8: Voice Delivery
 * 
 * PURPOSE:
 * Control how responses are delivered vocally:
 * - Tone: calm and slow, never excited or sharp
 * - Pacing: add appropriate pauses
 * - SSML markup for speech synthesis
 * 
 * RULES:
 * - Never reply instantly (minimum delay)
 * - Add pauses based on emotional state
 * - Use SSML breaks for natural pacing
 * - Keep endings soft, not abrupt
 */

import { createLogger } from '../../../utils/logger.js';
import { ConversationState } from '../engine/conversation-state.engine.js';
import { ResponsePolicy } from '../engine/response-policy.engine.js';

const FILE = 'features/call-session/services/voice-delivery.service.ts';
const logger = createLogger(FILE);

// ============================================
// Types
// ============================================

export interface VoiceDeliveryConfig {
  /** Whether SSML is supported by the TTS engine */
  ssmlSupported: boolean;
  
  /** Base speaking rate (0.8 = slower, 1.0 = normal) */
  baseSpeakingRate: number;
  
  /** Base pitch adjustment */
  basePitch: string;
  
  /** Maximum pause duration in ms */
  maxPauseDurationMs: number;
}

export interface DeliverySettings {
  /** Delay before starting response (ms) */
  preResponseDelayMs: number;
  
  /** Speaking rate multiplier (lower = slower) */
  speakingRate: number;
  
  /** Pause between sentences (ms) */
  sentencePauseMs: number;
  
  /** Pause after questions (ms) */
  questionPauseMs: number;
  
  /** Whether to add soft ending */
  softEnding: boolean;
  
  /** SSML markup if supported */
  ssml?: {
    beforeText: string;
    betweenSentences: string;
    afterQuestion: string;
    atEnd: string;
  };
}

export interface ProcessedResponse {
  /** The processed text (with SSML if supported) */
  text: string;
  
  /** Delay to apply before sending */
  preDelayMs: number;
  
  /** Whether SSML markup was applied */
  hasSSML: boolean;
  
  /** Voice settings to apply */
  voiceSettings: {
    rate: number;
    pitch?: string;
  };
}

// ============================================
// Default Configuration
// ============================================

const DEFAULT_CONFIG: VoiceDeliveryConfig = {
  ssmlSupported: true,
  baseSpeakingRate: 0.95,  // Slightly slower than normal
  basePitch: '-2st',       // Slightly lower pitch (calmer)
  maxPauseDurationMs: 1500
};

// ============================================
// Timing Constants
// ============================================

const TIMING = {
  /** Minimum delay before any response */
  minDelay: 300,
  
  /** Normal state delays */
  normal: {
    preResponse: 350,
    sentencePause: 250,
    questionPause: 350,
    speakingRate: 1.0
  },
  
  /** Anxious customer delays */
  anxious: {
    preResponse: 550,
    sentencePause: 350,
    questionPause: 450,
    speakingRate: 0.92
  },
  
  /** Distressed customer delays */
  distressed: {
    preResponse: 750,
    sentencePause: 450,
    questionPause: 550,
    speakingRate: 0.88
  },
  
  /** Confused customer delays */
  confused: {
    preResponse: 500,
    sentencePause: 400,
    questionPause: 500,
    speakingRate: 0.90
  }
} as const;

// ============================================
// Voice Delivery Service
// ============================================

export class VoiceDeliveryService {
  private sessionId: string;
  private config: VoiceDeliveryConfig;
  
  constructor(sessionId: string, config?: Partial<VoiceDeliveryConfig>) {
    this.sessionId = sessionId;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }
  
  /**
   * Get delivery settings based on conversation state and policy
   */
  getDeliverySettings(
    conversationState: ConversationState,
    policy: ResponsePolicy
  ): DeliverySettings {
    // Determine timing profile based on state
    const timingProfile = this.selectTimingProfile(conversationState);
    
    // Calculate adjusted values based on policy
    let settings: DeliverySettings = {
      preResponseDelayMs: timingProfile.preResponse,
      speakingRate: timingProfile.speakingRate * this.config.baseSpeakingRate,
      sentencePauseMs: timingProfile.sentencePause,
      questionPauseMs: timingProfile.questionPause,
      softEnding: true
    };
    
    // Policy adjustments
    switch (policy) {
      case 'CALM_ACKNOWLEDGE':
        // Standard timing
        break;
        
      case 'REASSURE_THEN_ASK':
        // Slower, more pauses
        settings.preResponseDelayMs += 100;
        settings.sentencePauseMs += 100;
        settings.speakingRate *= 0.95;
        break;
        
      case 'SIMPLE_CLARIFY':
        // Slower with more pauses for clarity
        settings.preResponseDelayMs += 150;
        settings.sentencePauseMs += 150;
        settings.questionPauseMs += 150;
        settings.speakingRate *= 0.92;
        break;
        
      case 'CONFIRM_SLOWLY':
        // Slowest, deliberate
        settings.preResponseDelayMs += 200;
        settings.sentencePauseMs += 200;
        settings.questionPauseMs += 200;
        settings.speakingRate *= 0.88;
        break;
        
      case 'ESCALATE_TO_HUMAN':
        // Calm but not too slow
        settings.preResponseDelayMs += 100;
        break;
    }
    
    // Add SSML if supported
    if (this.config.ssmlSupported) {
      settings.ssml = this.generateSSMLMarkup(settings);
    }
    
    logger.info('getDeliverySettings', 'Delivery settings calculated', {
      sessionId: this.sessionId,
      emotion: conversationState.emotion,
      confusion: conversationState.confusionLevel,
      policy,
      preDelay: settings.preResponseDelayMs,
      rate: settings.speakingRate
    });
    
    return settings;
  }
  
  /**
   * Select timing profile based on conversation state
   */
  private selectTimingProfile(state: ConversationState): typeof TIMING.normal {
    // Distressed takes priority
    if (state.emotion === 'distressed') {
      return TIMING.distressed;
    }
    
    // High confusion
    if (state.confusionLevel >= 2) {
      return TIMING.confused;
    }
    
    // Anxious
    if (state.emotion === 'anxious') {
      return TIMING.anxious;
    }
    
    // Mild confusion
    if (state.confusionLevel === 1) {
      return TIMING.confused;
    }
    
    // Default
    return TIMING.normal;
  }
  
  /**
   * Generate SSML markup for pauses
   */
  private generateSSMLMarkup(settings: DeliverySettings): NonNullable<DeliverySettings['ssml']> {
    // Clamp pause durations
    const clamp = (ms: number) => Math.min(ms, this.config.maxPauseDurationMs);
    
    return {
      beforeText: `<break time="${clamp(settings.preResponseDelayMs / 2)}ms"/>`,
      betweenSentences: `<break time="${clamp(settings.sentencePauseMs)}ms"/>`,
      afterQuestion: `<break time="${clamp(settings.questionPauseMs)}ms"/>`,
      atEnd: `<break time="200ms"/>`
    };
  }
  
  /**
   * Process a response text with appropriate delivery settings
   * 
   * @param text - The response text from the LLM
   * @param settings - Delivery settings to apply
   */
  processResponse(
    text: string,
    settings: DeliverySettings
  ): ProcessedResponse {
    let processedText = text;
    let hasSSML = false;
    
    if (this.config.ssmlSupported && settings.ssml) {
      processedText = this.applySSML(text, settings.ssml);
      hasSSML = true;
    }
    
    return {
      text: processedText,
      preDelayMs: Math.max(settings.preResponseDelayMs, TIMING.minDelay),
      hasSSML,
      voiceSettings: {
        rate: settings.speakingRate,
        pitch: this.config.basePitch
      }
    };
  }
  
  /**
   * Apply SSML markup to text
   */
  private applySSML(
    text: string,
    ssml: NonNullable<DeliverySettings['ssml']>
  ): string {
    // Split into sentences
    const sentences = text.split(/(?<=[.!])\s+/);
    
    let result = '';
    
    for (let i = 0; i < sentences.length; i++) {
      const sentence = sentences[i].trim();
      if (!sentence) continue;
      
      // Add sentence
      result += sentence;
      
      // Add appropriate pause
      if (i < sentences.length - 1) {
        // Check if it's a question
        if (sentence.endsWith('?')) {
          result += ssml.afterQuestion + ' ';
        } else {
          result += ssml.betweenSentences + ' ';
        }
      }
    }
    
    // Add soft ending
    result += ssml.atEnd;
    
    // Wrap in speak tags
    return `<speak>${ssml.beforeText}${result}</speak>`;
  }
  
  /**
   * Get voice configuration for TTS
   */
  getVoiceConfig(state: ConversationState): {
    rate: number;
    pitch: string;
    volume: string;
  } {
    let rate = this.config.baseSpeakingRate;
    let pitch = this.config.basePitch;
    
    // Adjust for emotional state
    if (state.emotion === 'distressed') {
      rate *= 0.85;
      pitch = '-4st';  // Lower pitch for calming
    } else if (state.emotion === 'anxious') {
      rate *= 0.90;
      pitch = '-3st';
    }
    
    return {
      rate,
      pitch,
      volume: 'medium'  // Never too loud
    };
  }
  
  /**
   * Add pauses to a response for natural pacing
   * Used when SSML is not supported
   */
  addNaturalPauses(text: string): string {
    // Add ellipsis for natural pauses where appropriate
    let result = text;
    
    // Add slight pause after greetings
    result = result.replace(
      /^(Okay|Alright|I see|Got it|Thank you)[,.]/,
      '$1...'
    );
    
    // Add pause before questions
    result = result.replace(
      /(\.)(\s*)(Could|Can|What|When|Where|How|Would)/g,
      '$1$2... $3'
    );
    
    return result;
  }
  
  /**
   * Get summary for debugging
   */
  getSummary(): Record<string, any> {
    return {
      sessionId: this.sessionId,
      config: this.config
    };
  }
}

