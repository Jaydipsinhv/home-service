/**
 * Trades Feature — Zod Validation Schemas
 *
 * Covers: organization trades, organization services, workers, prompt overrides.
 * System-level trade catalog is read-only (no create/update schemas needed).
 */

import { z } from 'zod';

// ============================================
// Organization Trades
// ============================================

export const addOrganizationTradeSchema = z.object({
  trade_id: z.number().int().positive(),
});

export type AddOrganizationTradeSchema = z.infer<typeof addOrganizationTradeSchema>;

// ============================================
// Organization Services
// ============================================

export const createOrganizationServiceSchema = z.object({
  trade_id: z.number().int().positive(),
  service_catalog_id: z.number().int().positive().nullable().optional(),
  name: z.string().min(1).max(255),
  description: z.string().max(1000).nullable().optional(),
  price_type: z.enum(['fixed', 'hourly', 'estimate']).optional(),
  base_price_cents: z.number().int().min(0).nullable().optional(),
  duration_minutes: z.number().int().min(15).nullable().optional(),
  match_keywords: z.array(z.string()).nullable().optional(),
});

export type CreateOrganizationServiceSchema = z.infer<typeof createOrganizationServiceSchema>;

export const updateOrganizationServiceSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(1000).nullable().optional(),
  price_type: z.enum(['fixed', 'hourly', 'estimate']).optional(),
  base_price_cents: z.number().int().min(0).nullable().optional(),
  duration_minutes: z.number().int().min(15).nullable().optional(),
  match_keywords: z.array(z.string()).nullable().optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export type UpdateOrganizationServiceSchema = z.infer<typeof updateOrganizationServiceSchema>;

// ============================================
// Workers
// ============================================

export const createWorkerSchema = z.object({
  first_name: z.string().min(1).max(100),
  last_name: z.string().min(1).max(100),
  email: z.string().email().nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  trade_ids: z.array(z.number().int().positive()).optional(),
});

export type CreateWorkerSchema = z.infer<typeof createWorkerSchema>;

export const updateWorkerSchema = z.object({
  first_name: z.string().min(1).max(100).optional(),
  last_name: z.string().min(1).max(100).optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
  status: z.enum(['active', 'inactive']).optional(),
  notes: z.string().max(1000).nullable().optional(),
  trade_ids: z.array(z.number().int().positive()).optional(),
});

export type UpdateWorkerSchema = z.infer<typeof updateWorkerSchema>;

// ============================================
// Prompt Overrides
// ============================================

export const upsertPromptOverrideSchema = z.object({
  template_key: z.string().min(1).max(100),
  trade_id: z.number().int().positive().nullable().optional(),
  content: z.string().min(1).max(10000),
});

export type UpsertPromptOverrideSchema = z.infer<typeof upsertPromptOverrideSchema>;
