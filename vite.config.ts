import path from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // Forward .env demo admin credentials & TMDB fallback to Worker during local dev
  const devWorkerVars: Record<string, string> = {};
  if (command === 'serve') {
    for (const key of ['ADMIN_USERNAME', 'ADMIN_PASSWORD', 'JWT_SECRET', 'TMDB_API_KEY'] as const) {
      const val = env[key]?.trim();
      if (val) {
        devWorkerVars[key] = val;
      }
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
          Object.keys(devWorkerVars).length > 0
            ? (workerConfig) => ({
                vars: {
                  ...workerConfig.vars,
                  ...devWorkerVars,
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
