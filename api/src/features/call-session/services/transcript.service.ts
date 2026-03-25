import { createLogger } from '../../../utils/logger.js';
import { calculateWhisperCost } from '../../../utils/pricing.js';

const FILE = 'features/call-session/services/transcript.service.ts';
const logger = createLogger(FILE);

/**
 * Transcript Service
 * Uses OpenAI Whisper API to transcribe audio
 */
export class TranscriptService {
  private openaiApiKey: string;
  private r2Bucket: R2Bucket;

  constructor(openaiApiKey: string, r2Bucket: R2Bucket) {
    this.openaiApiKey = openaiApiKey;
    this.r2Bucket = r2Bucket;

    if (!this.openaiApiKey) {
      throw new Error('OpenAI API key not provided');
    }
  }

  /**
   * Generate transcript from WAV buffer
   */
  async generateTranscript(callSid: string, wavBuffer: Uint8Array): Promise<any> {
    try {
      logger.info('generateTranscript', 'Starting transcript generation', { callSid });

      // Create form data for OpenAI Whisper API
      const formData = new FormData();
      const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
      formData.append('file', wavBlob, `conversation-${callSid}.wav`);
      formData.append('model', 'whisper-1');
      formData.append('response_format', 'verbose_json');
      formData.append('timestamp_granularities[]', 'word');

      const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.openaiApiKey}`
        },
        body: formData
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Whisper API error: ${response.status} - ${errorText}`);
      }

      const result: any = await response.json();

      // Calculate cost
      const costInfo = calculateWhisperCost(result.duration);

      const transcriptData = {
        callSid,
        text: result.text,
        language: result.language,
        duration: result.duration,
        words: result.words || [],
        segments: result.segments || [],
        created: new Date().toISOString(),
        model: 'whisper-1',
        cost: costInfo.total_cost,
        cost_details: costInfo
      };

      logger.success('generateTranscript', 'Transcript generated', {
        callSid,
        duration: result.duration,
        cost: costInfo.total_cost
      });

      return transcriptData;

    } catch (error) {
      logger.error('generateTranscript', error as Error, { callSid });
      throw error;
    }
  }

  /**
   * Save transcript to R2
   */
  async saveTranscript(callSid: string, transcriptData: any): Promise<string> {
    try {
      const transcriptKey = `calls/${callSid}/conversation-transcript.json`;

      await this.r2Bucket.put(transcriptKey, JSON.stringify(transcriptData, null, 2), {
        httpMetadata: { contentType: 'application/json' },
        customMetadata: {
          callSid,
          type: 'transcript',
          duration: transcriptData.duration?.toString() || '0',
          language: transcriptData.language || 'unknown'
        }
      });

      logger.success('saveTranscript', 'Transcript saved to R2', { callSid, transcriptKey });

      return transcriptKey;

    } catch (error) {
      logger.error('saveTranscript', error as Error, { callSid });
      throw error;
    }
  }

  /**
   * Generate and save transcript
   */
  async generateAndSave(callSid: string, wavBuffer: Uint8Array): Promise<any> {
    const transcriptData = await this.generateTranscript(callSid, wavBuffer);
    const transcriptKey = await this.saveTranscript(callSid, transcriptData);

    return {
      key: transcriptKey,
      text: transcriptData.text,
      duration: transcriptData.duration,
      cost: transcriptData.cost
    };
  }
}

