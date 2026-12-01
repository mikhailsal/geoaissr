import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import path from 'node:path';
import { version } from './package.json';

export default defineConfig({
  root: path.resolve(__dirname, 'web'),
  plugins: [svelte()],
  define: { 'import.meta.env.APP_VERSION': JSON.stringify(version) },
  resolve: {
    alias: {
      $shared: path.resolve(__dirname, 'shared'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'web/dist'),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/ws': {
        target: `ws://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
        ws: true,
      },
      '/thumb': `http://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
      '/api/statistics': `http://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
      '/healthz': `http://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
      '/fake-pano': `http://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
    },
  },
});
