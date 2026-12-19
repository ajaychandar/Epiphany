import { defineConfig } from 'vitest/config';

// Relative base so the build works when uploaded to itch.io as a zip.
export default defineConfig({
  base: './',
  build: { target: 'es2020', outDir: 'dist', modulePreload: { polyfill: false } },
  test: { include: ['test/**/*.test.ts'] },
});
