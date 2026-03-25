import { AudioProcessor } from './audio-processor.js';
import { createLogger } from '../../../../utils/logger.js';

const FILE = 'features/call-session/services/recording/conversation-recorder.service.ts';
const logger = createLogger(FILE);

/**
 * Conversation Recorder Service
 * Handles conversation recording, audio processing, and storage for web calls
 */
export class ConversationRecorderService {
  private callSid: string;
  private r2Bucket: R2Bucket;
  private sampleRate: number;
  private conversationAudio: any[];
  private audioSequence: number;
  private aiIsSpeaking: boolean;

  constructor(callSid: string, r2Bucket: R2Bucket, sampleRate: number = 24000) {
    this.callSid = callSid;
    this.r2Bucket = r2Bucket;
    this.sampleRate = sampleRate;

    this.conversationAudio = [];
    this.audioSequence = 0;
    this.aiIsSpeaking = false;
  }

  /**
   * Add audio packet to conversation recording
   */
  addAudioPacket(type: string, audioPayload: string): void {
    this.conversationAudio.push({
      sequence: this.audioSequence++,
      type: type,
      timestamp: Date.now(),
      data: audioPayload
    });
  }

  /**
   * Add user audio packet
   */
  addUserAudio(audioPayload: string): void {
    // For web calls, browser already filters audio when AI is speaking
    this.addAudioPacket('user', audioPayload);
  }

  /**
   * Add AI audio packet
   */
  addAIAudio(audioPayload: string): void {
    this.addAudioPacket('ai', audioPayload);
  }

  /**
   * Set AI speaking state
   */
  setAISpeaking(isSpeaking: boolean): void {
    this.aiIsSpeaking = isSpeaking;
  }

  /**
   * Get recording statistics
   */
  getRecordingStats(): any {
    const userPackets = this.conversationAudio.filter(a => a.type === 'user').length;
    const aiPackets = this.conversationAudio.filter(a => a.type === 'ai').length;
    const totalPackets = this.conversationAudio.length;

    const duration = totalPackets > 0 ?
      (this.conversationAudio[totalPackets - 1].timestamp - this.conversationAudio[0].timestamp) / 1000 : 0;

    return {
      totalPackets,
      userPackets,
      aiPackets,
      duration
    };
  }

  /**
   * Save conversation recording to R2 storage
   */
  async saveConversation(): Promise<any | null> {
    try {
      if (this.conversationAudio.length === 0) {
        logger.warn('saveConversation', 'No audio packets to save', { callSid: this.callSid });
        return null;
      }

      const savedFiles: any = {};
      const stats = this.getRecordingStats();

      logger.info('saveConversation', 'Saving conversation', {
        callSid: this.callSid,
        packets: stats.totalPackets,
        duration: stats.duration
      });

      // Save raw audio data as JSON
      const audioData = {
        callSid: this.callSid,
        ...stats,
        created: new Date().toISOString(),
        audio: this.conversationAudio
      };

      const jsonKey = `calls/${this.callSid}/conversation-audio.json`;
      await this.r2Bucket.put(jsonKey, JSON.stringify(audioData), {
        httpMetadata: { contentType: 'application/json' },
        customMetadata: { callSid: this.callSid, type: 'raw-audio-data' }
      });
      savedFiles.rawData = jsonKey;

      // Create WAV files
      try {
        const audioFiles = await AudioProcessor.createSeparateAudioFiles(
          this.conversationAudio,
          this.sampleRate
        );

        if (audioFiles.combined) {
          const combinedKey = `calls/${this.callSid}/conversation-combined.wav`;
          await this.r2Bucket.put(combinedKey, audioFiles.combined, {
            httpMetadata: { contentType: 'audio/wav' },
            customMetadata: { callSid: this.callSid, type: 'combined-audio' }
          });
          savedFiles.combined = combinedKey;
        }

        if (audioFiles.user) {
          const userKey = `calls/${this.callSid}/conversation-user.wav`;
          await this.r2Bucket.put(userKey, audioFiles.user, {
            httpMetadata: { contentType: 'audio/wav' },
            customMetadata: { callSid: this.callSid, type: 'user-audio' }
          });
          savedFiles.user = userKey;
        }

        if (audioFiles.ai) {
          const aiKey = `calls/${this.callSid}/conversation-ai.wav`;
          await this.r2Bucket.put(aiKey, audioFiles.ai, {
            httpMetadata: { contentType: 'audio/wav' },
            customMetadata: { callSid: this.callSid, type: 'ai-audio' }
          });
          savedFiles.ai = aiKey;
        }

        logger.success('saveConversation', 'WAV files created', {
          callSid: this.callSid,
          files: Object.keys(savedFiles)
        });

      } catch (audioError) {
        logger.error('saveConversation', audioError as Error, {
          message: 'Failed to create WAV files',
          callSid: this.callSid
        });
      }

      logger.success('saveConversation', 'Conversation saved', {
        callSid: this.callSid,
        files: savedFiles
      });

      return savedFiles;

    } catch (error) {
      logger.error('saveConversation', error as Error, {
        message: 'Failed to save conversation',
        callSid: this.callSid
      });
      return null;
    }
  }

  /**
   * Get combined WAV buffer for transcript generation
   */
  async getCombinedWavBuffer(): Promise<Uint8Array | null> {
    if (this.conversationAudio.length === 0) {
      return null;
    }

    try {
      const audioFiles = await AudioProcessor.createSeparateAudioFiles(
        this.conversationAudio,
        this.sampleRate
      );
      return audioFiles.combined;
    } catch (error) {
      logger.error('getCombinedWavBuffer', error as Error, { callSid: this.callSid });
      return null;
    }
  }

  /**
   * Clear conversation data
   */
  clear(): void {
    this.conversationAudio = [];
    this.audioSequence = 0;
    this.aiIsSpeaking = false;
  }
}

