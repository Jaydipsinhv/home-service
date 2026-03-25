import { AppContext } from '../../types/context';
import { Env } from '../../types/env';
import { UserPayload } from '../../types/auth';

export abstract class BaseService {
  protected context: AppContext;
  protected body: any;
  protected env: Env;
  protected user: UserPayload;

  constructor(context: AppContext) {
    this.context = context;
    this.body = context.get('validatedData');
    this.env = context.env;
    this.user = context.get('user');
  }

  protected errorResponse(message: string, status: any = 500): Response {
    return this.context.json({
      success: false,
      error: message
    }, status);
  }

  protected successResponse(data: any, status: any = 200): Response {
    return this.context.json({
      success: true,
      ...data
    }, status);
  }
}

