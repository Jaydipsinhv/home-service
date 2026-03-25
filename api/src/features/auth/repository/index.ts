import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { AuthUser, Organization, Role } from '../types';
import { D1Result } from '../../../types/database';

const FILE = 'features/auth/repository/index.ts';
const logger = createLogger(FILE);

export class AuthRepository extends BaseRepository {
  /**
   * Get user by email with organization and role info
   */
  async getUserByEmail(email: string): Promise<AuthUser | null> {
    try {
      return await this.executeQuery<AuthUser>(
        `SELECT
          u.*,
          o.name as organization_name,
          o.slug as organization_slug,
          r.name as role_name,
          r.permissions as role_permissions
        FROM auth_users u
        LEFT JOIN organizations o ON u.organization_id = o.id
        LEFT JOIN auth_roles r ON u.role_id = r.id
        WHERE u.email = ?`,
        [email],
        'first'
      );
    } catch (error) {
      logger.error('getUserByEmail', error as Error, { email });
      throw error;
    }
  }

  /**
   * Get user by ID
   */
  async getUserById(userId: number): Promise<AuthUser | null> {
    try {
      return await this.executeQuery<AuthUser>(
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
        [userId],
        'first'
      );
    } catch (error) {
      logger.error('getUserById', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Check if email exists
   */
  async emailExists(email: string): Promise<boolean> {
    try {
      const user = await this.executeQuery<{ id: number } | null>(
        'SELECT id FROM auth_users WHERE email = ?',
        [email],
        'first'
      );
      return !!user;
    } catch (error) {
      logger.error('emailExists', error as Error, { email });
      throw error;
    }
  }

  /**
   * Get role by name for an organization
   * First try org-specific role, then fall back to system template
   */
  async getRoleByName(roleName: string, organizationId: number): Promise<Role | null> {
    try {
      // First try org-specific role
      let role = await this.executeQuery<Role | null>(
        'SELECT * FROM auth_roles WHERE name = ? AND organization_id = ?',
        [roleName, organizationId],
        'first'
      );

      // If not found, get system template
      if (!role) {
        role = await this.executeQuery<Role | null>(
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
   * Create a new user
   */
  async createUser(userData: any): Promise<AuthUser | null> {
    try {
      const result = await this.executeQuery<D1Result>(
        `INSERT INTO auth_users (organization_id, first_name, last_name, email, password, role_id, is_super_admin, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userData.organization_id,
          userData.first_name,
          userData.last_name,
          userData.email,
          userData.password,
          userData.role_id,
          userData.is_super_admin || false,
          userData.status || 'active'
        ],
        'run'
      );

      if (result.success) {
        return await this.getUserById(result.meta.last_row_id);
      }
      return null;
    } catch (error) {
      logger.error('createUser', error as Error, { email: userData.email });
      throw error;
    }
  }

  /**
   * Get all organizations (for signup dropdown)
   */
  async getAllOrganizations(): Promise<Organization[]> {
    try {
      return await this.executeQuery<Organization[]>(
        `SELECT id, name, slug, status FROM organizations WHERE status = 'active' AND id != 1 ORDER BY name`,
        [],
        'all'
      );
    } catch (error) {
      logger.error('getAllOrganizations', error as Error);
      throw error;
    }
  }

  /**
   * Copy system role templates to organization
   */
  async copyRolesToOrganization(organizationId: number): Promise<boolean> {
    try {
      // Get system role templates
      const systemRoles = await this.executeQuery<Role[]>(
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

