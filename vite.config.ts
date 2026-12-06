import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';

// Relative base: the app is served from https://<owner>.github.io/<repo>/ and must also work
// from any sub-path or a local file server.
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: { target: 'es2020', sourcemap: false },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
