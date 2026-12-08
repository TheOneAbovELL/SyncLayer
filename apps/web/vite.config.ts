import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
const proxy = { '/api': 'http://localhost:4000', '/collab': { target: 'ws://localhost:4000', ws: true }, '/events': { target: 'ws://localhost:4000', ws: true } };
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  test: { environment: 'jsdom', globals: true, include: ['src/**/*.test.{ts,tsx}'] },
});
