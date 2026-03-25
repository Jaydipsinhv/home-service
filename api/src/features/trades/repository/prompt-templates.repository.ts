/**
 * Prompt Templates Repository
 *
 * 3-tier prompt resolution:
 *   1. organization_prompts (org override)
 *   2. prompt_templates (trade-specific, trade_id set)
 *   3. prompt_templates (universal, trade_id=NULL)
 */

import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { PromptTemplateRow, OrganizationPromptRow } from '../types.js';

const FILE = 'features/trades/repository/prompt-templates.repository.ts';
const logger = createLogger(FILE);

export class PromptTemplatesRepository extends BaseRepository {
  /**
   * Resolve a template using 3-tier priority:
   * org override → trade-specific → universal
   *
   * Returns the content string or null if no template found.
   */
  async resolveTemplate(
    templateKey: string,
    tradeId: number | null,
    organizationId: number | null
  ): Promise<string | null> {
    try {
      // Tier 1: Organization override
      if (organizationId !== null) {
        const orgPrompt = await this.executeQuery<OrganizationPromptRow>(
          `SELECT * FROM organization_prompts
           WHERE organization_id = ? AND template_key = ?
             AND (trade_id = ? OR trade_id IS NULL)
           ORDER BY trade_id DESC
           LIMIT 1`,
          [organizationId, templateKey, tradeId],
          'first'
        );

        if (orgPrompt) {
          return orgPrompt.content;
        }
      }

      // Tier 2: Trade-specific template
      if (tradeId !== null) {
        const tradeTemplate = await this.executeQuery<PromptTemplateRow>(
          `SELECT * FROM prompt_templates
           WHERE template_key = ? AND trade_id = ?`,
          [templateKey, tradeId],
          'first'
        );

        if (tradeTemplate) {
          return tradeTemplate.content;
        }
      }

      // Tier 3: Universal template (trade_id=NULL)
      const universalTemplate = await this.executeQuery<PromptTemplateRow>(
        `SELECT * FROM prompt_templates
         WHERE template_key = ? AND trade_id IS NULL`,
        [templateKey],
        'first'
      );

      return universalTemplate?.content ?? null;
    } catch (error) {
      logger.error('resolveTemplate', error as Error, { templateKey, tradeId, organizationId });
      throw error;
    }
  }

  /**
   * Get all prompt templates (universal + trade-specific)
   */
  async getAll(): Promise<PromptTemplateRow[]> {
    try {
      return await this.executeQuery<PromptTemplateRow[]>(
        `SELECT * FROM prompt_templates ORDER BY trade_id, template_key`,
        [],
        'all'
      );
    } catch (error) {
      logger.error('getAll', error as Error);
      throw error;
    }
  }

  /**
   * Get all templates for a specific trade (including universal)
   */
  async getForTrade(tradeId: number): Promise<PromptTemplateRow[]> {
    try {
      return await this.executeQuery<PromptTemplateRow[]>(
        `SELECT * FROM prompt_templates
         WHERE trade_id = ? OR trade_id IS NULL
         ORDER BY trade_id DESC, template_key`,
        [tradeId],
        'all'
      );
    } catch (error) {
      logger.error('getForTrade', error as Error, { tradeId });
      throw error;
    }
  }

  /**
   * Get all organization prompt overrides
   */
  async getOrgOverrides(organizationId: number): Promise<OrganizationPromptRow[]> {
    try {
      return await this.executeQuery<OrganizationPromptRow[]>(
        `SELECT * FROM organization_prompts
         WHERE organization_id = ?
         ORDER BY trade_id, template_key`,
        [organizationId],
        'all'
      );
    } catch (error) {
      logger.error('getOrgOverrides', error as Error, { organizationId });
      throw error;
    }
  }

  /**
   * Create or update an organization prompt override
   */
  async upsertOrgOverride(
    organizationId: number,
    templateKey: string,
    content: string,
    tradeId: number | null = null
  ): Promise<void> {
    try {
      await this.executeQuery(
        `INSERT INTO organization_prompts (organization_id, trade_id, template_key, content)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(organization_id, trade_id, template_key)
         DO UPDATE SET content = excluded.content, updated_at = datetime('now')`,
        [organizationId, tradeId, templateKey, content],
        'run'
      );
    } catch (error) {
      logger.error('upsertOrgOverride', error as Error, { organizationId, templateKey });
      throw error;
    }
  }

  /**
   * Delete an organization prompt override
   */
  async deleteOrgOverride(id: number, organizationId: number): Promise<boolean> {
    try {
      const result = await this.executeQuery<any>(
        `DELETE FROM organization_prompts WHERE id = ? AND organization_id = ?`,
        [id, organizationId],
        'run'
      );
      return result.success;
    } catch (error) {
      logger.error('deleteOrgOverride', error as Error, { id, organizationId });
      throw error;
    }
  }
}
