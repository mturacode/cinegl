import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const web = fileURLToPath(new URL('./src/web', import.meta.url));

// Builds the browser runtime (render page + preview page) into dist/runtime.
// The node side (CLI, MCP, renderer) is compiled separately by tsc.
export default defineConfig({
  root: web,
  base: './',
  logLevel: 'warn',
  build: {
    outDir: fileURLToPath(new URL('./dist/runtime', import.meta.url)),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        render: `${web}/render.html`,
        preview: `${web}/preview.html`,
      },
    },
  },
});
