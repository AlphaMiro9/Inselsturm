import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 2000, outDir: 'dist' },
  server: { host: '127.0.0.1' },
});
