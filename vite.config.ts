import path from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // Forward .env demo admin credentials & fallback config to Worker (local dev & demo deploy)
  const workerEnvVars: Record<string, string> = {};
  for (const key of [
    'ADMIN_USERNAME',
    'ADMIN_PASSWORD',
    'JWT_SECRET',
    'TMDB_API_KEY',
    'TELEGRAM_BOT_TOKEN',
    'TELEGRAM_CHAT_ID',
  ] as const) {
    const val = env[key]?.trim();
    if (val) {
      workerEnvVars[key] = val;
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      cloudflare({
        configPath: './wrangler.jsonc',
        persistState: true,
        config:
          Object.keys(workerEnvVars).length > 0
            ? (workerConfig) => ({
                vars: {
                  ...workerConfig.vars,
                  ...workerEnvVars,
                },
              })
            : undefined,
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    optimizeDeps: {
      exclude: ['jassub'],
    },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 700,
    },
  };
});
