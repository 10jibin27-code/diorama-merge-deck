import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' keeps the built bundle portable: it also runs from a plain static folder
// (S3/Vercel sub-path/스팀 Tauri 래핑), not only from the server root.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
  },
});
