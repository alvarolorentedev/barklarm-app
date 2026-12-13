import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const { version } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as { version: string };

const stripCrossorigin = () => ({
  name: 'strip-crossorigin',
  transformIndexHtml(html: string) {
    return html.replace(/ crossorigin/g, '');
  },
});

export default defineConfig({
  root: 'src/mainview',
  base: './',
  clearScreen: false,
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  plugins: [react(), stripCrossorigin()],
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
  },
  build: {
    outDir: resolve(__dirname, 'dist/mainview'),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, 'src/mainview/index.html'),
      output: {
        assetFileNames: 'assets/[name][extname]',
        chunkFileNames: 'assets/[name].js',
        entryFileNames: 'index.js',
      },
    },
  },
  resolve: {
    preserveSymlinks: true,
  },
});
