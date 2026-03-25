import { createLogger } from '../../../utils/logger.js';
import { TrackedError } from '../services/error-tracking.service.js';

const FILE = 'features/call-session/repository/conversation-errors.repository.ts';
const logger = createLogger(FILE);

/**
 * Conversation Errors Repository
 * Batch-inserts tracked errors to the conversation_errors table at session end.
 */
export class ConversationErrorsRepository {
  private db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  /**
   * Batch insert all errors from a session into conversation_errors table.
   * Uses D1 batch() for single round-trip.
   */
  async batchInsert(
    errors: TrackedError[],
    callHistoryId: number | null,
    organizationId: number,
    entityId: number | null,
    sessionId: string
  ): Promise<void> {
    if (errors.length === 0) return;

    const statements = errors.map(err =>
      this.db.prepare(`
        INSERT INTO conversation_errors (
          call_history_id, organization_id, entity_id, session_id,
          provider, error_code, error_message, severity, category,
          step, resolved, occurred_at, error_details
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        callHistoryId,
        organizationId,
        entityId,
        sessionId,
        err.provider,
        err.code,
        err.message.substring(0, 500),
        err.severity,
        err.category,
        err.step || null,
        err.resolved ? 1 : 0,
        err.timestamp,
        err.details ? JSON.stringify(err.details).substring(0, 2000) : null
      )
    );

    await this.db.batch(statements);

    logger.info('batchInsert', `Flushed ${errors.length} errors to conversation_errors`, {
      sessionId,
      callHistoryId,
      errorCount: errors.length
    });
  }
}
