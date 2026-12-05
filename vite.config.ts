import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

// GitHub Pages serves the site from /<repo>/; relative base keeps it portable.
export default defineConfig({
  base: './',
  plugins: [preact()],
  worker: { format: 'es' },
});
