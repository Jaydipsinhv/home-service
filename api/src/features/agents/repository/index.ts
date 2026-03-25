import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { Agent, CreateAgentInput, UpdateAgentInput } from '../types';
import { D1Result } from '../../../types/database';

const FILE = 'features/agents/repository/index.ts';
const logger = createLogger(FILE);

export class AgentsRepository extends BaseRepository {
  /**
   * Get all agents for an organization
   */
  async getAll(organizationId: number): Promise<Agent[]> {
    try {
      return await this.executeQuery<Agent[]>(
        `SELECT * FROM agents
         WHERE organization_id = ?
         ORDER BY created_at DESC`,
        [organizationId],
        'all'
      );
    } catch (error) {
      logger.error('getAll', error as Error, { organizationId });
      throw error;
    }
  }

  /**
   * Get agent by ID
   */
  async getById(id: number, organizationId: number): Promise<Agent | null> {
    try {
      return await this.executeQuery<Agent>(
        `SELECT * FROM agents WHERE id = ? AND organization_id = ?`,
        [id, organizationId],
        'first'
      );
    } catch (error) {
      logger.error('getById', error as Error, { id, organizationId });
      throw error;
    }
  }

  /**
   * Create a new agent
   */
  async create(data: CreateAgentInput, organizationId: number): Promise<Agent | null> {
    try {
      const result = await this.executeQuery<D1Result>(
        `INSERT INTO agents (organization_id, name, description, status, prompt)
         VALUES (?, ?, ?, ?, ?)`,
        [
          organizationId,
          data.name,
          data.description || null,
          data.status || 'active',
          data.prompt || null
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
   * Update agent
   */
  async update(id: number, data: UpdateAgentInput, organizationId: number): Promise<Agent | null> {
    try {
      const updates: any[] = [];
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
      if (data.prompt !== undefined) {
        updates.push('prompt = ?');
        params.push(data.prompt);
      }

      if (updates.length === 0) {
        return await this.getById(id, organizationId);
      }

      updates.push('updated_at = CURRENT_TIMESTAMP');
      params.push(id, organizationId);

      await this.executeQuery(
        `UPDATE agents SET ${updates.join(', ')} WHERE id = ? AND organization_id = ?`,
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
   * Delete agent
   */
  async delete(id: number, organizationId: number): Promise<boolean> {
    try {
      const result = await this.executeQuery<D1Result>(
        'DELETE FROM agents WHERE id = ? AND organization_id = ?',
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

