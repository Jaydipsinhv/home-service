import { createLogger } from '../../../utils/logger.js';
import { calculateChatCost } from '../../../utils/pricing.js';

const FILE = 'features/call-session/services/summary.service.ts';
const logger = createLogger(FILE);

/**
 * Summary Service
 * Generates conversation summaries using OpenAI Chat API
 */
export class SummaryService {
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
   * Generate summary from transcript text
   */
  async generateSummary(callSid: string, transcriptText: string, model: string = 'gpt-4o-mini'): Promise<any | null> {
    try {
      if (!transcriptText || transcriptText.trim().length === 0) {
        logger.warn('generateSummary', 'Empty transcript', { callSid });
        return null;
      }

      logger.info('generateSummary', 'Generating summary', {
        callSid,
        transcriptLength: transcriptText.length,
        model
      });

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: model,
          messages: [
            {
              role: 'system',
              content: `You are a helpful assistant that summarizes phone call transcripts.
Provide a concise summary with:
1. Main topic/purpose of the call
2. Key points discussed
3. Outcome or resolution
4. Any action items or next steps

Keep it brief but informative (2-3 paragraphs max).`
            },
            {
              role: 'user',
              content: `Summarize this conversation:\n\n${transcriptText}`
            }
          ],
          temperature: 0.3,
          max_tokens: 500
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Chat API error: ${response.status} - ${errorText}`);
      }

      const result: any = await response.json();
      const summary = result.choices?.[0]?.message?.content || null;
      const usage = result.usage;

      // Calculate cost
      const costInfo = calculateChatCost(usage);

      const summaryData = {
        callSid,
        summary: summary,
        model: model,
        created: new Date().toISOString(),
        cost: costInfo.total_cost,
        cost_details: costInfo
      };

      logger.success('generateSummary', 'Summary generated', {
        callSid,
        summaryLength: summary?.length || 0,
        cost: costInfo.total_cost
      });

      return summaryData;

    } catch (error) {
      logger.error('generateSummary', error as Error, { callSid });
      throw error;
    }
  }

  /**
   * Save summary to R2
   */
  async saveSummary(callSid: string, summaryData: any): Promise<string> {
    try {
      const summaryKey = `calls/${callSid}/conversation-summary.json`;

      await this.r2Bucket.put(summaryKey, JSON.stringify(summaryData, null, 2), {
        httpMetadata: { contentType: 'application/json' },
        customMetadata: {
          callSid,
          type: 'summary',
          model: summaryData.model || 'unknown'
        }
      });

      logger.success('saveSummary', 'Summary saved to R2', { callSid, summaryKey });

      return summaryKey;

    } catch (error) {
      logger.error('saveSummary', error as Error, { callSid });
      throw error;
    }
  }

  /**
   * Generate and save summary
   */
  async generateAndSave(callSid: string, transcriptText: string): Promise<any | null> {
    const summaryData = await this.generateSummary(callSid, transcriptText);

    if (!summaryData) {
      return null;
    }

    const summaryKey = await this.saveSummary(callSid, summaryData);

    return {
      key: summaryKey,
      summary: summaryData.summary,
      cost: summaryData.cost
    };
  }
}

