import { defineConfig } from 'vitest/config';

// strictPort: settings live in the browser per origin, so a silent port change would look like lost progress.
export default defineConfig({
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  build: { target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
