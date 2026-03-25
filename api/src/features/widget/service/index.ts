import { createLogger } from '../../../utils/logger.js';
import { Env } from '../../../types/env';

const FILE = 'features/widget/service/index.ts';
const logger = createLogger(FILE);

/**
 * Widget Service
 * Handles widget configuration lookup and origin validation
 */
export class WidgetService {
  private env: Env;

  constructor(env: Env) {
    this.env = env;
  }

  /**
   * Get entity by public key (for public widget endpoints)
   * Returns the entity configuration if it's a web type and active
   */
  async getByPublicKey(publicKey: string): Promise<any | null> {
    try {
      const query = `
        SELECT
          id,
          organization_id,
          user_id,
          name,
          description,
          status,
          type,
          public_key,
          allowed_domains,
          button_position,
          button_color,
          button_icon,
          widget_title,
          widget_subtitle,
          created_at,
          updated_at
        FROM entities
        WHERE public_key = ?
          AND type = 'web'
          AND status = 'active'
      `;

      const result = await this.env.DB.prepare(query).bind(publicKey).first();
      return result;
    } catch (error) {
      logger.error('getByPublicKey', error as Error);
      throw error;
    }
  }

  /**
   * Validate origin against allowed domains
   * @param origin - The Origin header from the request
   * @param allowedDomains - Array of allowed domain patterns
   * @returns True if origin is allowed
   */
  validateOrigin(origin: string, allowedDomains: string[]): boolean {
    // If no domains specified, allow all (dev mode)
    if (!allowedDomains || allowedDomains.length === 0) {
      logger.warn('validateOrigin', 'No allowed domains configured - allowing all origins');
      return true;
    }

    // Parse origin to get hostname and port
    let hostname: string, port: string, protocol: string;
    try {
      const url = new URL(origin);
      hostname = url.hostname;
      port = url.port || (url.protocol === 'https:' ? '443' : '80');
      protocol = url.protocol;
    } catch {
      logger.warn('validateOrigin', 'Invalid origin format', { origin });
      return false;
    }

    // Check each allowed domain pattern
    for (const pattern of allowedDomains) {
      if (this.matchesDomain(hostname, pattern, port, protocol)) {
        logger.info('validateOrigin', 'Origin validated', { origin, pattern });
        return true;
      }
    }

    logger.warn('validateOrigin', 'Origin not allowed', { origin, allowedDomains });
    return false;
  }

  /**
   * Check if origin matches a domain pattern
   * Supports:
   * - Exact match: example.com matches example.com
   * - Full URL match: http://localhost:8079 matches http://localhost:8079
   * - Wildcard subdomain: *.example.com matches app.example.com, www.example.com
   */
  matchesDomain(hostname: string, pattern: string, originPort: string | null = null, originProtocol?: string): boolean {
    // Normalize both to lowercase
    hostname = hostname.toLowerCase();
    pattern = pattern.toLowerCase();

    // If pattern is a full URL, parse it and compare
    if (pattern.startsWith('http://') || pattern.startsWith('https://')) {
      try {
        const patternUrl = new URL(pattern);
        const patternHostname = patternUrl.hostname;
        const patternPort = patternUrl.port || (patternUrl.protocol === 'https:' ? '443' : '80');

        // Compare hostname
        if (hostname !== patternHostname) {
          return false;
        }

        // Compare port if specified in origin
        if (originPort && patternPort !== originPort) {
          return false;
        }

        return true;
      } catch {
        // Fall through to domain matching if URL parsing fails
      }
    }

    // Exact domain match
    if (hostname === pattern) {
      return true;
    }

    // Wildcard pattern (*.example.com)
    if (pattern.startsWith('*.')) {
      const baseDomain = pattern.slice(2); // Remove *. prefix

      // Check if hostname ends with .baseDomain
      if (hostname.endsWith('.' + baseDomain)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Parse allowed domains from JSON string or array
   */
  parseAllowedDomains(allowedDomains: any): string[] {
    if (!allowedDomains) {
      return [];
    }

    if (Array.isArray(allowedDomains)) {
      return allowedDomains;
    }

    if (typeof allowedDomains === 'string') {
      try {
        return JSON.parse(allowedDomains);
      } catch {
        logger.warn('parseAllowedDomains', 'Failed to parse allowed domains', { allowedDomains });
        return [];
      }
    }

    return [];
  }

  /**
   * Validate a widget request
   * @param entity - Entity configuration from database
   * @param origin - Request origin header
   * @returns Validation result with error message if invalid
   */
  validateWidgetRequest(entity: any, origin: string): { valid: boolean; error?: string } {
    // Check if entity is active
    if (entity.status !== 'active') {
      return { valid: false, error: 'Widget is disabled' };
    }

    // Check if entity is web type
    if (entity.type !== 'web') {
      return { valid: false, error: 'Entity is not a web widget' };
    }

    // Validate origin
    const allowedDomains = this.parseAllowedDomains(entity.allowed_domains);
    if (!this.validateOrigin(origin, allowedDomains)) {
      return { valid: false, error: 'Origin not allowed' };
    }

    return { valid: true };
  }

  /**
   * Get public widget configuration (safe to expose)
   * Strips sensitive fields
   */
  getPublicConfig(entity: any): any {
    return {
      entity_id: entity.id,
      entity_name: entity.name,
      button_position: entity.button_position,
      button_color: entity.button_color,
      button_icon: entity.button_icon,
      widget_title: entity.widget_title,
      widget_subtitle: entity.widget_subtitle
    };
  }

  /**
   * Generate embed code for a widget
   */
  generateEmbedCode(publicKey: string, apiBaseUrl: string): string {
    return `<script src="${apiBaseUrl}/widget/loader.js" data-key="${publicKey}" async></script>`;
  }

  /**
   * Format entity config response for API
   * Handles allowed_domains parsing and embed_code generation
   * @param entity - Raw entity from database
   * @param host - API host for embed code
   * @returns Formatted config for response
   */
  formatConfigResponse(entity: any, host: string): any {
    // Parse allowed_domains from JSON string to array
    let allowedDomains: string[] = [];
    if (entity.allowed_domains) {
      try {
        allowedDomains = JSON.parse(entity.allowed_domains);
      } catch {
        allowedDomains = [];
      }
    }

    // Generate embed code
    const embedCode = this.generateEmbedCode(entity.public_key, host);

    return {
      ...entity,
      allowed_domains: allowedDomains,
      embed_code: embedCode
    };
  }
}

