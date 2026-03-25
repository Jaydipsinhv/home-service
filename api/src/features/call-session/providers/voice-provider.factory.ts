/**
 * Voice Provider Factory
 * Creates the appropriate voice provider based on environment configuration
 */

import { VoiceProvider, AIProviderType } from './types.js';
import { OpenAIVoiceProvider } from './openai/openai-voice.provider.js';
import { GeminiVoiceProvider } from './gemini/gemini-voice.provider.js';
import { Env } from '../../../types/env.js';

export class VoiceProviderFactory {
  /**
   * Create a voice provider based on environment configuration
   */
  static fromEnv(env: Env): VoiceProvider {
    const providerType = (env.AI_PROVIDER as AIProviderType) || 'openai';

    switch (providerType) {
      case 'openai':
        return new OpenAIVoiceProvider({
          type: 'openai',
          apiKey: env.OPENAI_API_KEY,
          model: env.OPENAI_MODEL || 'gpt-4o-realtime-preview-2024-12-17',
          voice: env.OPENAI_VOICE || 'marin'
        });

      case 'gemini':
        if (!env.GEMINI_API_KEY) {
          throw new Error('GEMINI_API_KEY is required when AI_PROVIDER is set to gemini');
        }
        return new GeminiVoiceProvider({
          type: 'gemini',
          apiKey: env.GEMINI_API_KEY,
          model: env.GEMINI_MODEL || 'gemini-2.5-flash-native-audio-preview-12-2025',
          voice: env.GEMINI_VOICE || 'Kore'
        });

      default:
        throw new Error(`Unknown AI provider: ${providerType}`);
    }
  }

  /**
   * Get the default provider type from environment
   */
  static getDefaultType(env: Env): AIProviderType {
    return (env.AI_PROVIDER as AIProviderType) || 'openai';
  }
}
