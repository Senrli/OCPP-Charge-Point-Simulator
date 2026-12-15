import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import ocppWebSocketProxy from './vite-ocpp-proxy.mjs';

export default defineConfig({
  plugins: [react(), ocppWebSocketProxy()],
  build: { outDir: 'build' },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setupTests.js'],
  },
});
