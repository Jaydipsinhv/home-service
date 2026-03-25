import { z } from 'zod';

export const createEntitySchema = z.object({
  name: z.string().min(1, 'Name is required').max(100, 'Name too long'),
  description: z.string().max(500, 'Description too long').optional(),
  status: z.enum(['active', 'inactive']).optional().default('active'),
  type: z.enum(['web', 'inbound', 'outbound'], { required_error: 'Type is required' }),

  // Web widget fields (optional, only for type = 'web')
  allowed_domains: z.array(z.string()).optional(),
  button_position: z.enum(['bottom-right', 'bottom-left', 'top-right', 'top-left']).optional(),
  button_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid color format').optional(),
  button_icon: z.string().max(50).optional(),
  widget_title: z.string().max(100).optional(),
  widget_subtitle: z.string().max(200).optional(),
  trade_id: z.number().int().positive().nullable().optional()
});

export const updateEntitySchema = z.object({
  name: z.string().min(1, 'Name is required').max(100, 'Name too long').optional(),
  description: z.string().max(500, 'Description too long').optional(),
  status: z.enum(['active', 'inactive']).optional(),

  // Web widget fields (optional, only for type = 'web')
  allowed_domains: z.array(z.string()).optional(),
  button_position: z.enum(['bottom-right', 'bottom-left', 'top-right', 'top-left']).optional(),
  button_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid color format').optional(),
  button_icon: z.string().max(50).optional(),
  widget_title: z.string().max(100).optional(),
  widget_subtitle: z.string().max(200).optional(),
  trade_id: z.number().int().positive().nullable().optional()
});

export type CreateEntitySchema = z.infer<typeof createEntitySchema>;
export type UpdateEntitySchema = z.infer<typeof updateEntitySchema>;

