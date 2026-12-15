// 대시보드 빌드 설정. npm run build:web → web/dist (서버가 그대로 내보낸다).
// 개발 중(npm run dev:web)에는 API와 실시간 채널을 LOOPLAND_SERVER(기본 http://127.0.0.1:4300)로 넘긴다.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const server = process.env.LOOPLAND_SERVER ?? 'http://127.0.0.1:4300';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: {
    proxy: {
      '/api': server,
      '/socket.io': { target: server, ws: true },
    },
  },
});
