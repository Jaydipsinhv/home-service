import { BaseService } from '../../../shared/base/base.service.js';
import { AuthRepository } from '../repository/index.js';
import { hashPassword } from '../../../utils/password.js';
import { generateToken, setTokenHeader } from '../../../utils/jwt.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';
import { UserPayload } from '../../../types/auth';
import { SignupSchema } from '../schema/index';

const FILE = 'features/auth/service/signup.ts';
const logger = createLogger(FILE);

export class SignupService extends BaseService {
  private authRepository: AuthRepository;

  constructor(context: AppContext) {
    super(context);
    this.authRepository = new AuthRepository(context);
  }

  async execute(): Promise<Response> {
    try {
      const { organization_id, role, first_name, last_name, email, password } = this.body as SignupSchema;

      // Check if email already exists
      const emailExists = await this.authRepository.emailExists(email);
      if (emailExists) {
        return this.errorResponse('Email already registered', 400);
      }

      // Get role ID for the selected role in the organization
      const roleData = await this.authRepository.getRoleByName(role, organization_id);
      if (!roleData) {
        return this.errorResponse('Invalid role selected', 400);
      }

      // Hash password
      const hashedPassword = await hashPassword(password);

      // Create user
      const user = await this.authRepository.createUser({
        organization_id,
        first_name,
        last_name,
        email,
        password: hashedPassword,
        role_id: roleData.id,
        is_super_admin: false,
        status: 'active'
      });

      if (!user) {
        return this.errorResponse('Failed to create user', 500);
      }

      // Parse permissions
      const permissions = user.role_permissions ? JSON.parse(user.role_permissions) : {};

      // Generate token payload
      const tokenPayload: UserPayload = {
        userId: user.id,
        email: user.email,
        first_name: user.first_name,
        last_name: user.last_name,
        organization_id: user.organization_id!,
        organization_name: user.organization_name!,
        role_id: user.role_id,
        role_name: user.role_name!,
        is_super_admin: user.is_super_admin,
        permissions: permissions
      };

      // Generate JWT token
      const token = await generateToken(tokenPayload, this.env.JWT_SECRET, this.env);

      // Create response
      const response = this.successResponse({
        user: {
          id: user.id,
          first_name: user.first_name,
          last_name: user.last_name,
          email: user.email,
          organization_id: user.organization_id,
          organization_name: user.organization_name,
          organization_slug: user.organization_slug,
          role_id: user.role_id,
          role_name: user.role_name,
          is_super_admin: user.is_super_admin,
          permissions: permissions
        },
        message: 'Signup successful'
      }, 201);

      // Set token in response header
      setTokenHeader(response, token);

      logger.success('execute', 'User signed up', { userId: user.id, email: user.email });

      return response;
    } catch (error) {
      logger.error('execute', error as Error, { message: 'Signup error' });
      return this.errorResponse('Signup failed');
    }
  }
}

