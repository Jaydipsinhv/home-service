import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/features/call-session/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.spec.ts', '**/index.ts']
    },
    // Mock the logger to avoid console spam during tests
    setupFiles: ['./src/test/setup.ts']
  },
  resolve: {
    alias: {
      '@': '/src'
    }
  }
});

