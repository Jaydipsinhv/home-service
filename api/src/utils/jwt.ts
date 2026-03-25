/**
 * Stateless JWT implementation with header-based tokens
 * Token is sent in Authorization header and returned in X-Auth-Token response header
 * Auto-refresh: every response includes a new token with fresh expiry
 */

import { SignJWT, jwtVerify } from "jose";
import { createLogger } from './logger.js';
import { Env } from '../types/env';
import { UserPayload } from '../types/auth';

const FILE = 'utils/jwt.ts';
const logger = createLogger(FILE);

const JWT_ALGORITHM = "HS256";

interface TokenConfig {
  JWT_EXPIRY: number;
  JWT_ISSUER: string;
}

interface ValidationResult {
  isValid: boolean;
  user?: any;
  error?: string;
}

/**
 * Get token configuration from environment variables
 */
function getTokenConfig(env: Env): TokenConfig {
  return {
    JWT_EXPIRY: parseInt(env.JWT_EXPIRY) || 3600, // 1 hour default
    JWT_ISSUER: env.JWT_ISSUER || 'home-services'
  };
}

/**
 * Generate JWT token
 */
export async function generateToken(payload: UserPayload, secret: string, env: Env): Promise<string> {
  try {
    const encoder = new TextEncoder();
    const secretKey = encoder.encode(secret);
    const config = getTokenConfig(env);

    const jwt = await new SignJWT(payload as any)
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + config.JWT_EXPIRY)
      .setSubject(payload.userId.toString())
      .setIssuer(config.JWT_ISSUER)
      .sign(secretKey);

    return jwt;
  } catch (error) {
    logger.error("generateToken", error as Error, { message: "Token generation error" });
    throw new Error("Failed to generate token");
  }
}

/**
 * Verify JWT token
 */
export async function verifyToken(token: string, secret: string, env: Env): Promise<any> {
  try {
    const encoder = new TextEncoder();
    const secretKey = encoder.encode(secret);
    const config = getTokenConfig(env);

    const { payload } = await jwtVerify(token, secretKey, {
      issuer: config.JWT_ISSUER
    });

    return payload;
  } catch (error) {
    logger.error("verifyToken", error as Error, { message: "Token verification error" });
    throw new Error("Invalid or expired token");
  }
}

/**
 * Extract token from Authorization header
 */
export function getTokenFromHeader(request: Request): string | null {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader) return null;

  // Support "Bearer <token>" format
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }

  return authHeader;
}

/**
 * Set token in response header
 */
export function setTokenHeader(response: Response, token: string): void {
  response.headers.set('X-Auth-Token', token);
}

/**
 * Validate token from request and return user payload
 */
export async function validateToken(request: Request, secret: string, env: Env): Promise<ValidationResult> {
  try {
    const token = getTokenFromHeader(request);
    if (!token) {
      return { isValid: false, error: 'No token provided' };
    }

    const payload = await verifyToken(token, secret, env);
    return { isValid: true, user: payload };
  } catch (error: any) {
    return { isValid: false, error: error.message };
  }
}

export { getTokenConfig };

