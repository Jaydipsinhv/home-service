import { BaseService } from '../../../shared/base/base.service.js';
import { AuthRepository } from '../repository/index.js';
import { verifyPassword } from '../../../utils/password.js';
import { generateToken, setTokenHeader } from '../../../utils/jwt.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';
import { UserPayload } from '../../../types/auth';
import { LoginSchema } from '../schema/index';

const FILE = 'features/auth/service/login.ts';
const logger = createLogger(FILE);

export class LoginService extends BaseService {
  private authRepository: AuthRepository;

  constructor(context: AppContext) {
    super(context);
    this.authRepository = new AuthRepository(context);
  }

  async execute(): Promise<Response> {
    try {
      const { email, password } = this.body as LoginSchema;

      // Get user by email
      const user = await this.authRepository.getUserByEmail(email);

      if (!user) {
        return this.errorResponse('Invalid email or password', 401);
      }

      if (user.status !== 'active') {
        return this.errorResponse('Account is inactive', 401);
      }

      // Verify password
      const isPasswordValid = await verifyPassword(password, user.password);
      if (!isPasswordValid) {
        return this.errorResponse('Invalid email or password', 401);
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
        message: 'Login successful'
      });

      // Set token in response header
      setTokenHeader(response, token);

      logger.success('execute', 'User logged in', { userId: user.id, email: user.email });

      return response;
    } catch (error) {
      logger.error('execute', error as Error, { message: 'Login error' });
      return this.errorResponse('Login failed');
    }
  }
}

