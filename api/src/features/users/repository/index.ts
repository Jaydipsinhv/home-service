import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { User, UserWithRole } from '../types';
import { D1Result } from '../../../types/database';

const FILE = 'features/users/repository/index.ts';
const logger = createLogger(FILE);

export class UsersRepository extends BaseRepository {
  /**
   * Get all users in an organization
   */
  async getByOrganization(organizationId: number): Promise<UserWithRole[]> {
    try {
      return await this.executeQuery<UserWithRole[]>(
        `SELECT
          u.id, u.first_name, u.last_name, u.email,
          u.role_id, u.status, u.is_super_admin,
          u.created_at, u.updated_at,
          r.name as role_name
        FROM auth_users u
        LEFT JOIN auth_roles r ON u.role_id = r.id
        WHERE u.organization_id = ?
        ORDER BY u.created_at DESC`,
        [organizationId],
        'all'
      );
    } catch (error) {
      logger.error('getByOrganization', error as Error, { organizationId });
      throw error;
    }
  }

  /**
   * Get user by ID
   */
  async getById(id: number): Promise<any | null> {
    try {
      return await this.executeQuery<any>(
        `SELECT
          u.*,
          o.name as organization_name,
          o.slug as organization_slug,
          r.name as role_name,
          r.permissions as role_permissions
        FROM auth_users u
        LEFT JOIN organizations o ON u.organization_id = o.id
        LEFT JOIN auth_roles r ON u.role_id = r.id
        WHERE u.id = ?`,
        [id],
        'first'
      );
    } catch (error) {
      logger.error('getById', error as Error, { id });
      throw error;
    }
  }

  /**
   * Get role by name for an organization
   */
  async getRoleByName(roleName: string, organizationId: number): Promise<any | null> {
    try {
      // First try org-specific role
      let role = await this.executeQuery<any>(
        'SELECT * FROM auth_roles WHERE name = ? AND organization_id = ?',
        [roleName, organizationId],
        'first'
      );

      // If not found, get system template
      if (!role) {
        role = await this.executeQuery<any>(
          'SELECT * FROM auth_roles WHERE name = ? AND organization_id IS NULL',
          [roleName],
          'first'
        );
      }

      return role;
    } catch (error) {
      logger.error('getRoleByName', error as Error, { roleName, organizationId });
      throw error;
    }
  }

  /**
   * Update user role
   */
  async updateRole(id: number, roleId: number): Promise<any | null> {
    try {
      await this.executeQuery(
        `UPDATE auth_users SET role_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [roleId, id],
        'run'
      );
      return await this.getById(id);
    } catch (error) {
      logger.error('updateRole', error as Error, { id, roleId });
      throw error;
    }
  }

  /**
   * Update user status
   */
  async updateStatus(id: number, status: string): Promise<any | null> {
    try {
      await this.executeQuery(
        `UPDATE auth_users SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [status, id],
        'run'
      );
      return await this.getById(id);
    } catch (error) {
      logger.error('updateStatus', error as Error, { id, status });
      throw error;
    }
  }

  /**
   * Delete user
   */
  async delete(id: number): Promise<boolean> {
    try {
      const result = await this.executeQuery<D1Result>(
        'DELETE FROM auth_users WHERE id = ?',
        [id],
        'run'
      );
      return result.success;
    } catch (error) {
      logger.error('delete', error as Error, { id });
      throw error;
    }
  }
}

