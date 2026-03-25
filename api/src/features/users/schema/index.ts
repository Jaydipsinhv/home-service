import { z } from 'zod';

export const updateUserRoleSchema = z.object({
  role: z.enum(['Admin', 'User'], { required_error: 'Select a role' })
});

export const updateUserStatusSchema = z.object({
  status: z.enum(['active', 'inactive'], { required_error: 'Select a status' })
});

export type UpdateUserRoleSchema = z.infer<typeof updateUserRoleSchema>;
export type UpdateUserStatusSchema = z.infer<typeof updateUserStatusSchema>;

