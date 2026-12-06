import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/thesis-lit-assistant-/',
  plugins: [react()],
  test: {
    environment: 'node',
    pool: 'threads',
    include: ['src/**/*.test.ts', 'bridge/**/*.test.mjs'],
  },
});
