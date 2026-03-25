import { z } from 'zod';

export const createAgentSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100, 'Name too long'),
  description: z.string().max(500, 'Description too long').optional(),
  status: z.enum(['active', 'inactive']).optional().default('active'),
  prompt: z.string().optional()
});

export const updateAgentSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100, 'Name too long').optional(),
  description: z.string().max(500, 'Description too long').optional(),
  status: z.enum(['active', 'inactive']).optional(),
  prompt: z.string().optional()
});

export type CreateAgentSchema = z.infer<typeof createAgentSchema>;
export type UpdateAgentSchema = z.infer<typeof updateAgentSchema>;

