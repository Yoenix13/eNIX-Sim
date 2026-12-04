import { defineConfig } from 'vitest/config';

// Physics and input code are plain TypeScript with no browser or Cesium dependency,
// so the tests run in Node.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
