import { BaseService } from '../../../shared/base/base.service.js';
import { AgentsRepository } from '../repository/index.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';
import { CreateAgentSchema, UpdateAgentSchema } from '../schema/index';

const FILE = 'features/agents/service/index.ts';
const logger = createLogger(FILE);

export class AgentsService extends BaseService {
  private agentsRepository: AgentsRepository;

  constructor(context: AppContext) {
    super(context);
    this.agentsRepository = new AgentsRepository(context);
  }

  /**
   * Get all agents for current organization
   */
  async getAll(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const agents = await this.agentsRepository.getAll(organizationId);
      return this.successResponse({ agents });
    } catch (error) {
      logger.error('getAll', error as Error);
      return this.errorResponse('Failed to fetch agents');
    }
  }

  /**
   * Get agent by ID
   */
  async getById(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const agent = await this.agentsRepository.getById(id, organizationId);
      if (!agent) {
        return this.errorResponse('Agent not found', 404);
      }

      return this.successResponse({ agent });
    } catch (error) {
      logger.error('getById', error as Error, { id });
      return this.errorResponse('Failed to fetch agent');
    }
  }

  /**
   * Create a new agent
   */
  async create(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const agent = await this.agentsRepository.create(this.body as CreateAgentSchema, organizationId);
      if (!agent) {
        return this.errorResponse('Failed to create agent', 500);
      }

      logger.success('create', 'Agent created', { id: agent.id, name: agent.name });

      return this.successResponse({ agent }, 201);
    } catch (error) {
      logger.error('create', error as Error);
      return this.errorResponse('Failed to create agent');
    }
  }

  /**
   * Update agent
   */
  async update(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      // Check if agent exists
      const existing = await this.agentsRepository.getById(id, organizationId);
      if (!existing) {
        return this.errorResponse('Agent not found', 404);
      }

      const agent = await this.agentsRepository.update(id, this.body as UpdateAgentSchema, organizationId);

      logger.success('update', 'Agent updated', { id });

      return this.successResponse({ agent });
    } catch (error) {
      logger.error('update', error as Error, { id });
      return this.errorResponse('Failed to update agent');
    }
  }

  /**
   * Delete agent
   */
  async delete(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      // Check if agent exists
      const existing = await this.agentsRepository.getById(id, organizationId);
      if (!existing) {
        return this.errorResponse('Agent not found', 404);
      }

      await this.agentsRepository.delete(id, organizationId);

      logger.success('delete', 'Agent deleted', { id });

      return this.successResponse({ message: 'Agent deleted' });
    } catch (error) {
      logger.error('delete', error as Error, { id });
      return this.errorResponse('Failed to delete agent');
    }
  }
}

