import { defineConfig } from 'vite'

export default defineConfig({
  // The deployed build's version is the git commit it was built from.
  // Vercel sets VERCEL_GIT_COMMIT_SHA at build time; local builds say "dev".
  define: {
    __APP_VERSION__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA || 'dev').slice(0, 7)),
  },
  server: {
    port: 3000,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: ['vvvd79phsr-3000.agent37.app', 'localhost', '127.0.0.1'],
  },
  build: { outDir: 'dist/client', chunkSizeWarningLimit: 800 },
})
