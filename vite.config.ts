import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base: the site works under any GitHub Pages repository path.
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1500 },
});
