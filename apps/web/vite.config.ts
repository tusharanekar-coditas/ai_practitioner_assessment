import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The browser sees one origin: /api and /socket.io are proxied to the API (plan section 3.4).
// In Docker Compose the API is reachable as http://api:3000 (API_PROXY_TARGET).
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:3000';

export const alias = {
  '@im/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
  '@': fileURLToPath(new URL('./src', import.meta.url)),
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
      '/socket.io': { target: apiTarget, ws: true, changeOrigin: false },
    },
  },
});
