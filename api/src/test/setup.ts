/**
 * Vitest Test Setup
 * Runs before all tests
 */

import { vi } from 'vitest';

// Mock the logger to reduce test output noise
vi.mock('../utils/logger.js', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    debug: vi.fn()
  })
}));

// Global test utilities
declare global {
  var testHelpers: {
    createMockD1Database: () => D1Database;
  };
}

// Mock D1Database for tests
globalThis.testHelpers = {
  createMockD1Database: () => ({
    prepare: vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnThis(),
      first: vi.fn().mockResolvedValue(null),
      all: vi.fn().mockResolvedValue({ results: [] }),
      run: vi.fn().mockResolvedValue({ success: true })
    }),
    batch: vi.fn().mockResolvedValue([]),
    exec: vi.fn().mockResolvedValue({ count: 0, duration: 0 }),
    dump: vi.fn().mockResolvedValue(new ArrayBuffer(0))
  }) as unknown as D1Database
};

