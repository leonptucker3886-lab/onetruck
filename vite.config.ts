import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 3000,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: ['vvvd79phsr-3000.agent37.app', 'localhost', '127.0.0.1'],
  },
  build: { outDir: 'dist/client', chunkSizeWarningLimit: 800 },
})
