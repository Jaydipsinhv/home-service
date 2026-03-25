import { Context } from 'hono';
import type { Toucan } from 'toucan-js';
import { Env } from './env';
import { UserPayload } from './auth';

export type Variables = {
  user: UserPayload;
  validatedData: any;
  sentry?: Toucan;
};

export type AppContext = Context<{ Bindings: Env; Variables: Variables }>;

