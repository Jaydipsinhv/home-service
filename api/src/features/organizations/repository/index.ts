import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { Organization, CreateOrganizationInput, UpdateOrganizationInput, OrganizationWithUserCount } from '../types';
import { D1Result } from '../../../types/database';

const FILE = 'features/organizations/repository/index.ts';
const logger = createLogger(FILE);

export class OrganizationsRepository extends BaseRepository {
  /**
   * Get all organizations
   */
  async getAll(): Promise<OrganizationWithUserCount[]> {
    try {
      return await this.executeQuery<OrganizationWithUserCount[]>(
        `SELECT o.*,
         (SELECT COUNT(*) FROM auth_users WHERE organization_id = o.id) as user_count
         FROM organizations o
         ORDER BY o.created_at DESC`,
        [],
        'all'
      );
    } catch (error) {
      logger.error('getAll', error as Error);
      throw error;
    }
  }

  /**
   * Get organization by ID
   */
  async getById(id: number): Promise<OrganizationWithUserCount | null> {
    try {
      return await this.executeQuery<OrganizationWithUserCount>(
        `SELECT o.*,
         (SELECT COUNT(*) FROM auth_users WHERE organization_id = o.id) as user_count
         FROM organizations o
         WHERE o.id = ?`,
        [id],
        'first'
      );
    } catch (error) {
      logger.error('getById', error as Error, { id });
      throw error;
    }
  }

  /**
   * Check if slug exists
   */
  async slugExists(slug: string, excludeId: number | null = null): Promise<boolean> {
    try {
      let query = 'SELECT id FROM organizations WHERE slug = ?';
      const params: any[] = [slug];

      if (excludeId) {
        query += ' AND id != ?';
        params.push(excludeId);
      }

      const org = await this.executeQuery<{ id: number }>(query, params, 'first');
      return !!org;
    } catch (error) {
      logger.error('slugExists', error as Error, { slug });
      throw error;
    }
  }

  /**
   * Generate unique slug from name
   */
  async generateSlug(name: string): Promise<string> {
    let baseSlug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    let slug = baseSlug;
    let counter = 1;

    while (await this.slugExists(slug)) {
      slug = `${baseSlug}-${counter}`;
      counter++;
    }

    return slug;
  }

  /**
   * Create a new organization
   */
  async create(data: CreateOrganizationInput): Promise<OrganizationWithUserCount | null> {
    try {
      const slug = await this.generateSlug(data.name);

      const result = await this.executeQuery<D1Result>(
        `INSERT INTO organizations (name, slug, status)
         VALUES (?, ?, 'active')`,
        [data.name, slug],
        'run'
      );

      if (result.success) {
        return await this.getById(result.meta.last_row_id);
      }
      return null;
    } catch (error) {
      logger.error('create', error as Error, { name: data.name });
      throw error;
    }
  }

  /**
   * Update organization
   */
  async update(id: number, data: UpdateOrganizationInput): Promise<OrganizationWithUserCount | null> {
    try {
      const updates: string[] = [];
      const params: any[] = [];

      if (data.name) {
        updates.push('name = ?');
        params.push(data.name);
      }
      if (data.status) {
        updates.push('status = ?');
        params.push(data.status);
      }

      if (updates.length === 0) {
        return await this.getById(id);
      }

      updates.push('updated_at = CURRENT_TIMESTAMP');
      params.push(id);

      await this.executeQuery(
        `UPDATE organizations SET ${updates.join(', ')} WHERE id = ?`,
        params,
        'run'
      );

      return await this.getById(id);
    } catch (error) {
      logger.error('update', error as Error, { id });
      throw error;
    }
  }

  /**
   * Delete organization (and cascade to users/roles)
   */
  async delete(id: number): Promise<boolean> {
    try {
      const result = await this.executeQuery<D1Result>(
        'DELETE FROM organizations WHERE id = ?',
        [id],
        'run'
      );
      return result.success;
    } catch (error) {
      logger.error('delete', error as Error, { id });
      throw error;
    }
  }

  /**
   * Copy system role templates to organization
   */
  async copyRolesToOrganization(organizationId: number): Promise<boolean> {
    try {
      // Get system role templates
      const systemRoles = await this.executeQuery<any[]>(
        'SELECT name, description, permissions FROM auth_roles WHERE organization_id IS NULL',
        [],
        'all'
      );

      // Copy each role to the new organization
      for (const role of systemRoles) {
        await this.executeQuery(
          `INSERT INTO auth_roles (organization_id, name, description, permissions)
           VALUES (?, ?, ?, ?)`,
          [organizationId, role.name, role.description, role.permissions],
          'run'
        );
      }

      return true;
    } catch (error) {
      logger.error('copyRolesToOrganization', error as Error, { organizationId });
      throw error;
    }
  }
}

