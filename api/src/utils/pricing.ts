/**
 * Pricing Configuration and Cost Calculation
 * Covers: OpenAI Realtime, Whisper, Chat Completion, Deepgram ASR, ElevenLabs TTS
 */

import { createLogger } from './logger.js';

const FILE = 'utils/pricing.ts';
const logger = createLogger(FILE);

// OpenAI Realtime API pricing per 1M tokens (gpt-4o-mini-realtime-preview)
const REALTIME_PRICING = {
  text_input: 0.60,
  text_output: 2.40,
  audio_input: 10.00,
  audio_output: 20.00,
  cached_text_input: 0.30
};

// OpenAI Chat Completion pricing per 1M tokens (for summary)
const CHAT_PRICING = {
  input: 0.150,
  output: 0.600
};

// OpenAI Whisper pricing per minute
const WHISPER_PRICING = {
  per_minute: 0.006
};

// Deepgram Streaming ASR pricing per minute
const DEEPGRAM_PRICING = {
  nova_2_per_minute: 0.0058,
  flux_per_minute: 0.0077
};

// ElevenLabs TTS pricing per 1000 characters (Scale plan default)
const ELEVENLABS_PRICING = {
  per_1000_characters: 0.18
};

interface CostBreakdown {
  total_cost: number;
  breakdown?: any;
  tokens?: any;
  duration_seconds?: number;
  duration_minutes?: number;
  price_per_minute?: number;
}

/**
 * Calculate OpenAI Realtime API cost from token usage
 */
export function calculateRealtimeCost(tokenUsage: any): CostBreakdown {
  if (!tokenUsage || typeof tokenUsage !== 'object') {
    return {
      total_cost: 0,
      breakdown: {}
    };
  }

  const inputDetails = tokenUsage.input_token_details || {};
  const outputDetails = tokenUsage.output_token_details || {};

  const textInputTokens = inputDetails.text_tokens || 0;
  const audioInputTokens = inputDetails.audio_tokens || 0;
  const cachedTokens = inputDetails.cached_tokens || 0;
  const textOutputTokens = outputDetails.text_tokens || 0;
  const audioOutputTokens = outputDetails.audio_tokens || 0;

  const textInputCost = (textInputTokens / 1_000_000) * REALTIME_PRICING.text_input;
  const audioInputCost = (audioInputTokens / 1_000_000) * REALTIME_PRICING.audio_input;
  const cachedInputCost = (cachedTokens / 1_000_000) * REALTIME_PRICING.cached_text_input;
  const textOutputCost = (textOutputTokens / 1_000_000) * REALTIME_PRICING.text_output;
  const audioOutputCost = (audioOutputTokens / 1_000_000) * REALTIME_PRICING.audio_output;

  const totalCost = textInputCost + audioInputCost + cachedInputCost + textOutputCost + audioOutputCost;

  return {
    total_cost: parseFloat(totalCost.toFixed(4)),
    breakdown: {
      text_input_cost: parseFloat(textInputCost.toFixed(4)),
      audio_input_cost: parseFloat(audioInputCost.toFixed(4)),
      cached_input_cost: parseFloat(cachedInputCost.toFixed(4)),
      text_output_cost: parseFloat(textOutputCost.toFixed(4)),
      audio_output_cost: parseFloat(audioOutputCost.toFixed(4))
    },
    tokens: {
      total: tokenUsage.total_tokens || 0,
      input: tokenUsage.input_tokens || 0,
      output: tokenUsage.output_tokens || 0
    }
  };
}

/**
 * Calculate Whisper transcription cost
 */
export function calculateWhisperCost(durationSeconds: number): CostBreakdown {
  if (!durationSeconds || durationSeconds <= 0) {
    return {
      total_cost: 0,
      duration_seconds: 0,
      duration_minutes: 0
    };
  }

  // OpenAI bills per minute, rounded up
  const durationMinutes = Math.ceil(durationSeconds / 60);
  const totalCost = durationMinutes * WHISPER_PRICING.per_minute;

  return {
    total_cost: parseFloat(totalCost.toFixed(6)),
    duration_seconds: durationSeconds,
    duration_minutes: durationMinutes,
    price_per_minute: WHISPER_PRICING.per_minute
  };
}

/**
 * Calculate Chat Completion cost (for summary generation)
 */
export function calculateChatCost(usage: any): CostBreakdown {
  if (!usage || typeof usage !== 'object') {
    return {
      total_cost: 0,
      tokens: { input: 0, output: 0 }
    };
  }

  const inputTokens = usage.prompt_tokens || 0;
  const outputTokens = usage.completion_tokens || 0;

  const inputCost = (inputTokens / 1_000_000) * CHAT_PRICING.input;
  const outputCost = (outputTokens / 1_000_000) * CHAT_PRICING.output;
  const totalCost = inputCost + outputCost;

  return {
    total_cost: parseFloat(totalCost.toFixed(6)),
    breakdown: {
      input_cost: parseFloat(inputCost.toFixed(6)),
      output_cost: parseFloat(outputCost.toFixed(6))
    },
    tokens: {
      input: inputTokens,
      output: outputTokens,
      total: inputTokens + outputTokens
    }
  };
}

/**
 * Calculate Deepgram Streaming ASR cost from audio duration
 */
export function calculateDeepgramCost(durationSeconds: number, model: string = 'nova-2'): CostBreakdown {
  if (!durationSeconds || durationSeconds <= 0) {
    return {
      total_cost: 0,
      duration_seconds: 0,
      duration_minutes: 0
    };
  }

  const durationMinutes = durationSeconds / 60;
  const perMinute = model.startsWith('flux')
    ? DEEPGRAM_PRICING.flux_per_minute
    : DEEPGRAM_PRICING.nova_2_per_minute;
  const totalCost = durationMinutes * perMinute;

  return {
    total_cost: parseFloat(totalCost.toFixed(6)),
    duration_seconds: durationSeconds,
    duration_minutes: parseFloat(durationMinutes.toFixed(2)),
    price_per_minute: perMinute
  };
}

/**
 * Calculate ElevenLabs TTS cost from character count
 */
export function calculateElevenLabsCost(characterCount: number): CostBreakdown {
  if (!characterCount || characterCount <= 0) {
    return { total_cost: 0 };
  }

  const totalCost = (characterCount / 1000) * ELEVENLABS_PRICING.per_1000_characters;

  return {
    total_cost: parseFloat(totalCost.toFixed(6)),
    breakdown: {
      characters: characterCount,
      per_1000: ELEVENLABS_PRICING.per_1000_characters
    }
  };
}

