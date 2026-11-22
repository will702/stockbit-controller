import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 4101,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4100',
        changeOrigin: false,
      },
      '/ws': {
        target: 'ws://127.0.0.1:4100',
        ws: true,
        changeOrigin: false,
      },
    },
  },
});
