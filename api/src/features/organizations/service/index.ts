import { BaseService } from '../../../shared/base/base.service.js';
import { OrganizationsRepository } from '../repository/index.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';

const FILE = 'features/organizations/service/index.ts';
const logger = createLogger(FILE);

export class OrganizationsService extends BaseService {
  private organizationsRepository: OrganizationsRepository;

  constructor(context: AppContext) {
    super(context);
    this.organizationsRepository = new OrganizationsRepository(context);
  }

  /**
   * Get all organizations
   */
  async getAll(): Promise<Response> {
    try {
      const organizations = await this.organizationsRepository.getAll();
      return this.successResponse({ organizations });
    } catch (error) {
      logger.error('getAll', error as Error);
      return this.errorResponse('Failed to fetch organizations');
    }
  }

  /**
   * Get organization by ID
   */
  async getById(id: number): Promise<Response> {
    try {
      const organization = await this.organizationsRepository.getById(id);
      if (!organization) {
        return this.errorResponse('Organization not found', 404);
      }
      return this.successResponse({ organization });
    } catch (error) {
      logger.error('getById', error as Error, { id });
      return this.errorResponse('Failed to fetch organization');
    }
  }

  /**
   * Create a new organization
   */
  async create(): Promise<Response> {
    try {
      const { name } = this.body;

      // Create organization
      const organization = await this.organizationsRepository.create({ name });
      if (!organization) {
        return this.errorResponse('Failed to create organization', 500);
      }

      // Copy system roles to the new organization
      await this.organizationsRepository.copyRolesToOrganization(organization.id);

      logger.success('create', 'Organization created', { id: organization.id, name });

      return this.successResponse({ organization }, 201);
    } catch (error) {
      logger.error('create', error as Error);
      return this.errorResponse('Failed to create organization');
    }
  }

  /**
   * Update organization
   */
  async update(id: number): Promise<Response> {
    try {
      // Check if organization exists
      const existing = await this.organizationsRepository.getById(id);
      if (!existing) {
        return this.errorResponse('Organization not found', 404);
      }

      const organization = await this.organizationsRepository.update(id, this.body);

      logger.success('update', 'Organization updated', { id });

      return this.successResponse({ organization });
    } catch (error) {
      logger.error('update', error as Error, { id });
      return this.errorResponse('Failed to update organization');
    }
  }

  /**
   * Delete organization
   */
  async delete(id: number): Promise<Response> {
    try {
      // Check if organization exists
      const existing = await this.organizationsRepository.getById(id);
      if (!existing) {
        return this.errorResponse('Organization not found', 404);
      }

      // Check if organization has users
      if (existing.user_count > 0) {
        return this.errorResponse('Cannot delete organization with users. Remove users first.', 400);
      }

      await this.organizationsRepository.delete(id);

      logger.success('delete', 'Organization deleted', { id });

      return this.successResponse({ message: 'Organization deleted' });
    } catch (error) {
      logger.error('delete', error as Error, { id });
      return this.errorResponse('Failed to delete organization');
    }
  }
}

