import { defineConfig } from 'vitest/config';

/** Unit tests live in test/; e2e/ belongs to Playwright and vitest must not pick it up. */
export default defineConfig({
  // .tsx — окна и карточки проверяются рендером в строку, без браузера.
  test: { include: ['test/**/*.test.ts', 'test/**/*.test.tsx'] },
});
