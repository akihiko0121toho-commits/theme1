import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  base: './',
  cacheDir: 'node_modules/.vite-theme01',
  build: {
    rollupOptions: {
      input: {
        lab: fileURLToPath(new URL('./index.html', import.meta.url)),
        playtest: fileURLToPath(new URL('./playtest.html', import.meta.url)),
      },
    },
  },
});
