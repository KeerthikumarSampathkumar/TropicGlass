import { defineConfig } from 'vitest/config';

// Relative base, so the build works at any GitHub Pages path.
export default defineConfig({
  base: './',
  publicDir: process.env.VITE_PUBLIC_DIR ?? 'public',
  build: { target: 'es2022' },
  test: { environment: 'jsdom', include: ['src/**/*.test.ts'] },
});
