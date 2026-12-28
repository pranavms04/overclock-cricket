import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { staticPages } from './scripts/static-pages'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss(), staticPages()],
  resolve: {
    alias: { '@config': fileURLToPath(new URL('../config', import.meta.url)) },
  },
  // rules.json lives above web/ because the Python side reads it too.
  server: { fs: { allow: [repoRoot] } },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
  },
})
