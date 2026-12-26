import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'analyzer',
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
