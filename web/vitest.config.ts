import { defineConfig } from 'vitest/config';

/** Unit tests live in test/; e2e/ belongs to Playwright and vitest must not pick it up. */
export default defineConfig({
  test: { include: ['test/**/*.test.ts'] },
});
