import { BaseService } from '../../../shared/base/base.service.js';
import { UsersRepository } from '../repository/index.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';

const FILE = 'features/users/service/index.ts';
const logger = createLogger(FILE);

export class UsersService extends BaseService {
  private usersRepository: UsersRepository;

  constructor(context: AppContext) {
    super(context);
    this.usersRepository = new UsersRepository(context);
  }

  /**
   * Get all users in current organization
   */
  async getAll(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;

      // Super admin can see all users - but for simplicity, require org context
      if (!organizationId && !this.user.is_super_admin) {
        return this.errorResponse('Organization context required', 400);
      }

      const users = await this.usersRepository.getByOrganization(organizationId);
      return this.successResponse({ users });
    } catch (error) {
      logger.error('getAll', error as Error);
      return this.errorResponse('Failed to fetch users');
    }
  }

  /**
   * Get user by ID
   */
  async getById(id: number): Promise<Response> {
    try {
      const user = await this.usersRepository.getById(id);
      if (!user) {
        return this.errorResponse('User not found', 404);
      }

      // Check organization access (unless super admin)
      if (!this.user.is_super_admin && user.organization_id !== this.user.organization_id) {
        return this.errorResponse('Access denied', 403);
      }

      return this.successResponse({ user });
    } catch (error) {
      logger.error('getById', error as Error, { id });
      return this.errorResponse('Failed to fetch user');
    }
  }

  /**
   * Update user role
   */
  async updateRole(id: number): Promise<Response> {
    try {
      const { role } = this.body;

      // Get the user
      const user = await this.usersRepository.getById(id);
      if (!user) {
        return this.errorResponse('User not found', 404);
      }

      // Check organization access (unless super admin)
      if (!this.user.is_super_admin && user.organization_id !== this.user.organization_id) {
        return this.errorResponse('Access denied', 403);
      }

      // Cannot modify super admin
      if (user.is_super_admin) {
        return this.errorResponse('Cannot modify super admin role', 400);
      }

      // Cannot modify own role
      if (user.id === this.user.userId) {
        return this.errorResponse('Cannot modify your own role', 400);
      }

      // Get role ID
      const roleData = await this.usersRepository.getRoleByName(role, user.organization_id);
      if (!roleData) {
        return this.errorResponse('Invalid role', 400);
      }

      const updatedUser = await this.usersRepository.updateRole(id, roleData.id);

      logger.success('updateRole', 'User role updated', { id, role });

      return this.successResponse({ user: updatedUser });
    } catch (error) {
      logger.error('updateRole', error as Error, { id });
      return this.errorResponse('Failed to update user role');
    }
  }

  /**
   * Update user status
   */
  async updateStatus(id: number): Promise<Response> {
    try {
      const { status } = this.body;

      // Get the user
      const user = await this.usersRepository.getById(id);
      if (!user) {
        return this.errorResponse('User not found', 404);
      }

      // Check organization access (unless super admin)
      if (!this.user.is_super_admin && user.organization_id !== this.user.organization_id) {
        return this.errorResponse('Access denied', 403);
      }

      // Cannot modify super admin
      if (user.is_super_admin) {
        return this.errorResponse('Cannot modify super admin', 400);
      }

      // Cannot deactivate yourself
      if (user.id === this.user.userId && status === 'inactive') {
        return this.errorResponse('Cannot deactivate your own account', 400);
      }

      const updatedUser = await this.usersRepository.updateStatus(id, status);

      logger.success('updateStatus', 'User status updated', { id, status });

      return this.successResponse({ user: updatedUser });
    } catch (error) {
      logger.error('updateStatus', error as Error, { id });
      return this.errorResponse('Failed to update user status');
    }
  }

  /**
   * Delete user
   */
  async delete(id: number): Promise<Response> {
    try {
      // Get the user
      const user = await this.usersRepository.getById(id);
      if (!user) {
        return this.errorResponse('User not found', 404);
      }

      // Check organization access (unless super admin)
      if (!this.user.is_super_admin && user.organization_id !== this.user.organization_id) {
        return this.errorResponse('Access denied', 403);
      }

      // Cannot delete super admin
      if (user.is_super_admin) {
        return this.errorResponse('Cannot delete super admin', 400);
      }

      // Cannot delete yourself
      if (user.id === this.user.userId) {
        return this.errorResponse('Cannot delete your own account', 400);
      }

      await this.usersRepository.delete(id);

      logger.success('delete', 'User deleted', { id });

      return this.successResponse({ message: 'User deleted' });
    } catch (error) {
      logger.error('delete', error as Error, { id });
      return this.errorResponse('Failed to delete user');
    }
  }
}

