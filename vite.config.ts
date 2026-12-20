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
    rollupOptions: {
      output: {
        // three는 거의 안 바뀌므로 별도 청크로 떼어 재배포 때도 브라우저 캐시를 재사용한다
        manualChunks: { three: ['three'] },
      },
    },
  },
});
