/**
 * Zod schema validation middleware
 */
import { ZodSchema } from 'zod';
import { AppContext } from '../types/context';

export const validateSchema = (schema: ZodSchema) => {
  return async (c: AppContext, next: () => Promise<void>) => {
    try {
      const body = await c.req.json();
      const validatedData = schema.parse(body);
      c.set('validatedData', validatedData);
      await next();
    } catch (error: any) {
      // Check if it's a Zod validation error
      if (error.name === 'ZodError' || error.issues) {
        const issues = error.issues || error.errors || [];
        const errorMessages = issues.map((err: any) => err.message).join(', ');
        return c.json({
          success: false,
          error: errorMessages,
          details: issues
        }, 400);
      }
      // Handle JSON parse errors
      if (error instanceof SyntaxError) {
        return c.json({
          success: false,
          error: 'Invalid JSON in request body'
        }, 400);
      }
      throw error;
    }
  };
};

