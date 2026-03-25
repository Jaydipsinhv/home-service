import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { Entity, CreateEntityInput, UpdateEntityInput, EntityWithCreator } from '../types';
import { D1Result } from '../../../types/database';

const FILE = 'features/entities/repository/index.ts';
const logger = createLogger(FILE);

export class EntitiesRepository extends BaseRepository {
  /**
   * Get all entities for an organization
   */
  async getAll(organizationId: number): Promise<EntityWithCreator[]> {
    try {
      return await this.executeQuery<EntityWithCreator[]>(
        `SELECT e.*, u.first_name, u.last_name, u.email as created_by_email
         FROM entities e
         LEFT JOIN auth_users u ON e.user_id = u.id
         WHERE e.organization_id = ?
         ORDER BY e.created_at DESC`,
        [organizationId],
        'all'
      );
    } catch (error) {
      logger.error('getAll', error as Error, { organizationId });
      throw error;
    }
  }

  /**
   * Get entity by ID
   */
  async getById(id: number, organizationId: number): Promise<EntityWithCreator | null> {
    try {
      return await this.executeQuery<EntityWithCreator>(
        `SELECT e.*, u.first_name, u.last_name, u.email as created_by_email
         FROM entities e
         LEFT JOIN auth_users u ON e.user_id = u.id
         WHERE e.id = ? AND e.organization_id = ?`,
        [id, organizationId],
        'first'
      );
    } catch (error) {
      logger.error('getById', error as Error, { id, organizationId });
      throw error;
    }
  }

  /**
   * Get entity by public key (for public widget endpoints)
   */
  async getByPublicKey(publicKey: string): Promise<Entity | null> {
    try {
      return await this.executeQuery<Entity>(
        `SELECT * FROM entities
         WHERE public_key = ? AND status = 'active' AND type = 'web'`,
        [publicKey],
        'first'
      );
    } catch (error) {
      logger.error('getByPublicKey', error as Error, { publicKey });
      throw error;
    }
  }

  /**
   * Create a new entity
   */
  async create(data: CreateEntityInput, organizationId: number, userId: number): Promise<EntityWithCreator | null> {
    try {
      const result = await this.executeQuery<D1Result>(
        `INSERT INTO entities (
          organization_id, user_id, name, description, status, type,
          public_key, secret_key, allowed_domains,
          button_position, button_color, button_icon, widget_title, widget_subtitle,
          trade_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          organizationId,
          userId,
          data.name,
          data.description || null,
          data.status || 'active',
          data.type,
          data.public_key || null,
          data.secret_key || null,
          data.allowed_domains ? JSON.stringify(data.allowed_domains) : null,
          data.button_position || 'bottom-right',
          data.button_color || '#3B82F6',
          data.button_icon || 'phone',
          data.widget_title || 'Talk to us',
          data.widget_subtitle || null,
          data.trade_id ?? null
        ],
        'run'
      );

      if (result.success) {
        return await this.getById(result.meta.last_row_id, organizationId);
      }
      return null;
    } catch (error) {
      logger.error('create', error as Error, { name: data.name });
      throw error;
    }
  }

  /**
   * Update entity
   */
  async update(id: number, data: UpdateEntityInput, organizationId: number): Promise<EntityWithCreator | null> {
    try {
      const updates: string[] = [];
      const params: any[] = [];

      if (data.name !== undefined) {
        updates.push('name = ?');
        params.push(data.name);
      }
      if (data.description !== undefined) {
        updates.push('description = ?');
        params.push(data.description);
      }
      if (data.status !== undefined) {
        updates.push('status = ?');
        params.push(data.status);
      }
      if (data.allowed_domains !== undefined) {
        updates.push('allowed_domains = ?');
        params.push(data.allowed_domains ? JSON.stringify(data.allowed_domains) : null);
      }
      if (data.button_position !== undefined) {
        updates.push('button_position = ?');
        params.push(data.button_position);
      }
      if (data.button_color !== undefined) {
        updates.push('button_color = ?');
        params.push(data.button_color);
      }
      if (data.button_icon !== undefined) {
        updates.push('button_icon = ?');
        params.push(data.button_icon);
      }
      if (data.widget_title !== undefined) {
        updates.push('widget_title = ?');
        params.push(data.widget_title);
      }
      if (data.widget_subtitle !== undefined) {
        updates.push('widget_subtitle = ?');
        params.push(data.widget_subtitle);
      }
      if (data.trade_id !== undefined) {
        updates.push('trade_id = ?');
        params.push(data.trade_id);
      }

      if (updates.length === 0) {
        return await this.getById(id, organizationId);
      }

      updates.push('updated_at = CURRENT_TIMESTAMP');
      params.push(id, organizationId);

      await this.executeQuery(
        `UPDATE entities SET ${updates.join(', ')} WHERE id = ? AND organization_id = ?`,
        params,
        'run'
      );

      return await this.getById(id, organizationId);
    } catch (error) {
      logger.error('update', error as Error, { id });
      throw error;
    }
  }

  /**
   * Regenerate keys for a web entity
   */
  async regenerateKeys(id: number, publicKey: string, secretKey: string, organizationId: number): Promise<EntityWithCreator | null> {
    try {
      await this.executeQuery(
        `UPDATE entities
         SET public_key = ?, secret_key = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND organization_id = ? AND type = 'web'`,
        [publicKey, secretKey, id, organizationId],
        'run'
      );

      return await this.getById(id, organizationId);
    } catch (error) {
      logger.error('regenerateKeys', error as Error, { id });
      throw error;
    }
  }

  /**
   * Delete entity
   */
  async delete(id: number, organizationId: number): Promise<boolean> {
    try {
      const result = await this.executeQuery<D1Result>(
        'DELETE FROM entities WHERE id = ? AND organization_id = ?',
        [id, organizationId],
        'run'
      );
      return result.success;
    } catch (error) {
      logger.error('delete', error as Error, { id });
      throw error;
    }
  }
}

