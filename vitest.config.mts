import { defineConfig } from 'vitest/config'
import path from 'node:path'

// Unit tests run in plain Node with no network and no real Supabase/Stripe/
// ClickUp: anything external is replaced with a fake inside the test itself.
export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tools/**/*.test.mjs'],
  },
})
