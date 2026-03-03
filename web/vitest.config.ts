import { defineConfig } from 'vitest/config';
import path from 'path';
import { config } from 'dotenv';

// Load .env.local before vitest spawns workers so DATABASE_URL is inherited
config({ path: path.resolve(__dirname, '.env.local') });

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    env: {
      DATABASE_URL: process.env.DATABASE_URL ?? '',
      N8N_WEBHOOK_BASE_URL: process.env.N8N_WEBHOOK_BASE_URL ?? '',
      N8N_WEBHOOK_SECRET: process.env.N8N_WEBHOOK_SECRET ?? '',
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
