import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ command, isPreview }) => ({
  plugins: [
    react(),
    tailwindcss(),
    // Local development uses the verified-TLS URL in .dev.vars.
    cloudflare({
      config(worker) {
        // Object overrides merge arrays, so clear the binding on the resolved dev config.
        if (command === 'serve' && !isPreview) {
          worker.hyperdrive = []
          worker.vars = {
            ...worker.vars,
            ...(process.env.TASKFLOW_LOCAL_GEMINI ? { LOCAL_GEMINI_MODEL: process.env.TASKFLOW_LOCAL_GEMINI } : {}),
            ...(process.env.TASKFLOW_TEAM_PREVIEW === 'ready' ? { LOCAL_TEAM_PREVIEW: 'true' } : {}),
          }
        }
      },
    }),
  ],
  server: { host: '127.0.0.1', port: 8787, strictPort: true },
  optimizeDeps: {
    include: ['@dnd-kit/react', '@dnd-kit/react/sortable'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
}))
