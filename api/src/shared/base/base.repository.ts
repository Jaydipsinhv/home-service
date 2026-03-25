import { createLogger } from '../../utils/logger.js';
import { Env } from '../../types/env';
import { UserPayload } from '../../types/auth';

const FILE = 'shared/base/base.repository.ts';
const logger = createLogger(FILE);

export abstract class BaseRepository {
  protected db: D1Database;
  protected env: Env;
  protected user: UserPayload | null;
  protected context: any;

  constructor(context: any) {
    this.context = context;
    this.env = context.env;
    this.db = context.env.DB;
    // Support both HTTP context (with .get() method) and plain object context
    this.user = context.get ? context.get('user') : (context.user || null);
  }

  protected async executeQuery<T = any>(
    query: string,
    params: any[] = [],
    returnType: 'run' | 'first' | 'all' = 'run'
  ): Promise<T> {
    try {
      const stmt = this.db.prepare(query);
      const boundStmt = params.length > 0 ? stmt.bind(...params) : stmt;

      switch (returnType) {
        case 'first':
          return await boundStmt.first() as T;
        case 'all': {
          const allResult = await boundStmt.all();
          return allResult.results as T;
        }
        case 'run':
        default:
          return await boundStmt.run() as T;
      }
    } catch (error) {
      logger.error('executeQuery', error as Error, { message: 'Database query error', query, returnType });
      throw error;
    }
  }
}

