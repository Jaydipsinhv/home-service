/**
 * Prompts Service
 *
 * Manages organization-level prompt overrides.
 * Org overrides take precedence over trade-specific and universal templates.
 */

import { BaseService } from '../../../shared/base/base.service.js';
import { PromptTemplatesRepository } from '../repository/prompt-templates.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';
import { UpsertPromptOverrideSchema } from '../schema/index.js';

const FILE = 'features/trades/service/prompts.service.ts';
const logger = createLogger(FILE);

export class PromptsService extends BaseService {
  private promptsRepo: PromptTemplatesRepository;

  constructor(context: AppContext) {
    super(context);
    this.promptsRepo = new PromptTemplatesRepository(context);
  }

  /**
   * Get all prompt overrides for the organization
   */
  async getOverrides(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const overrides = await this.promptsRepo.getOrgOverrides(organizationId);
      return this.successResponse({ overrides });
    } catch (error) {
      logger.error('getOverrides', error as Error);
      return this.errorResponse('Failed to fetch prompt overrides');
    }
  }

  /**
   * Create or update a prompt override
   */
  async upsertOverride(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const data = this.body as UpsertPromptOverrideSchema;

      await this.promptsRepo.upsertOrgOverride(
        organizationId,
        data.template_key,
        data.content,
        data.trade_id || null
      );

      logger.success('upsertOverride', 'Prompt override saved', {
        organizationId,
        templateKey: data.template_key,
        tradeId: data.trade_id,
      });

      return this.successResponse({
        message: 'Prompt override saved',
        template_key: data.template_key,
      }, 201);
    } catch (error) {
      logger.error('upsertOverride', error as Error);
      return this.errorResponse('Failed to save prompt override');
    }
  }

  /**
   * Delete a prompt override (falls back to default template)
   */
  async deleteOverride(overrideId: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      await this.promptsRepo.deleteOrgOverride(overrideId, organizationId);

      logger.success('deleteOverride', 'Prompt override deleted', {
        organizationId,
        overrideId,
      });

      return this.successResponse({ message: 'Prompt override deleted' });
    } catch (error) {
      logger.error('deleteOverride', error as Error, { overrideId });
      return this.errorResponse('Failed to delete prompt override');
    }
  }
}
