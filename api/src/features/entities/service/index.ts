import { BaseService } from '../../../shared/base/base.service.js';
import { EntitiesRepository } from '../repository/index.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';
import { EntityWithCreator } from '../types';

const FILE = 'features/entities/service/index.ts';
const logger = createLogger(FILE);

export class EntitiesService extends BaseService {
  private entitiesRepository: EntitiesRepository;

  constructor(context: AppContext) {
    super(context);
    this.entitiesRepository = new EntitiesRepository(context);
  }

  /**
   * Generate a public key for widget identification
   * Format: pk_xxxxxxxxxxxxxxxxxxxx (20 random chars)
   */
  generatePublicKey(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let key = 'pk_';
    for (let i = 0; i < 20; i++) {
      key += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return key;
  }

  /**
   * Generate a secret key for internal use
   * Format: sk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx (32 random chars)
   */
  generateSecretKey(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let key = 'sk_';
    for (let i = 0; i < 32; i++) {
      key += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return key;
  }

  /**
   * Get all entities for current organization
   */
  async getAll(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const entities = await this.entitiesRepository.getAll(organizationId);

      // Parse allowed_domains JSON for each entity
      const formattedEntities = entities.map(entity => this.formatEntity(entity));

      return this.successResponse({ entities: formattedEntities });
    } catch (error) {
      logger.error('getAll', error as Error);
      return this.errorResponse('Failed to fetch entities');
    }
  }

  /**
   * Get entity by ID
   */
  async getById(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const entity = await this.entitiesRepository.getById(id, organizationId);
      if (!entity) {
        return this.errorResponse('Entity not found', 404);
      }

      return this.successResponse({ entity: this.formatEntity(entity) });
    } catch (error) {
      logger.error('getById', error as Error, { id });
      return this.errorResponse('Failed to fetch entity');
    }
  }

  /**
   * Create a new entity
   */
  async create(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      const userId = this.user.userId;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const data = { ...this.body };

      // Auto-generate keys for web type
      if (data.type === 'web') {
        data.public_key = this.generatePublicKey();
        data.secret_key = this.generateSecretKey();
      }

      const entity = await this.entitiesRepository.create(data, organizationId, userId);
      if (!entity) {
        return this.errorResponse('Failed to create entity', 500);
      }

      logger.success('create', 'Entity created', { id: entity.id, name: entity.name, type: entity.type });

      return this.successResponse({ entity: this.formatEntity(entity) }, 201);
    } catch (error) {
      logger.error('create', error as Error);
      return this.errorResponse('Failed to create entity');
    }
  }

  /**
   * Update entity
   */
  async update(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      // Check if entity exists
      const existing = await this.entitiesRepository.getById(id, organizationId);
      if (!existing) {
        return this.errorResponse('Entity not found', 404);
      }

      const entity = await this.entitiesRepository.update(id, this.body, organizationId);
      if (!entity) {
        return this.errorResponse('Failed to update entity', 500);
      }

      logger.success('update', 'Entity updated', { id });

      return this.successResponse({ entity: this.formatEntity(entity) });
    } catch (error) {
      logger.error('update', error as Error, { id });
      return this.errorResponse('Failed to update entity');
    }
  }

  /**
   * Regenerate keys for a web entity
   */
  async regenerateKeys(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      // Check if entity exists and is web type
      const existing = await this.entitiesRepository.getById(id, organizationId);
      if (!existing) {
        return this.errorResponse('Entity not found', 404);
      }

      if (existing.type !== 'web') {
        return this.errorResponse('Can only regenerate keys for web type entities', 400);
      }

      const publicKey = this.generatePublicKey();
      const secretKey = this.generateSecretKey();

      const entity = await this.entitiesRepository.regenerateKeys(id, publicKey, secretKey, organizationId);
      if (!entity) {
        return this.errorResponse('Failed to regenerate keys', 500);
      }

      logger.success('regenerateKeys', 'Entity keys regenerated', { id });

      return this.successResponse({ entity: this.formatEntity(entity) });
    } catch (error) {
      logger.error('regenerateKeys', error as Error, { id });
      return this.errorResponse('Failed to regenerate keys');
    }
  }

  /**
   * Delete entity
   */
  async delete(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      // Check if entity exists
      const existing = await this.entitiesRepository.getById(id, organizationId);
      if (!existing) {
        return this.errorResponse('Entity not found', 404);
      }

      await this.entitiesRepository.delete(id, organizationId);

      logger.success('delete', 'Entity deleted', { id });

      return this.successResponse({ message: 'Entity deleted' });
    } catch (error) {
      logger.error('delete', error as Error, { id });
      return this.errorResponse('Failed to delete entity');
    }
  }

  /**
   * Format entity for response (parse JSON fields)
   */
  formatEntity(entity: EntityWithCreator): any {
    const formatted: any = { ...entity };

    // Parse allowed_domains JSON
    if (formatted.allowed_domains) {
      try {
        formatted.allowed_domains = JSON.parse(formatted.allowed_domains);
      } catch {
        formatted.allowed_domains = [];
      }
    } else {
      formatted.allowed_domains = [];
    }

    // Add embed_code for web type entities (use API_URL from env)
    if (formatted.type === 'web' && formatted.public_key) {
      const apiUrl = this.env?.API_URL || 'http://localhost:8787';
      formatted.embed_code = `<script src="${apiUrl}/widget/loader.js" data-key="${formatted.public_key}" async></script>`;
    }

    // Hide secret_key from response (only show public_key)
    delete formatted.secret_key;

    return formatted;
  }
}

