import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// GitHub Pages 주소가 https://chan-na.github.io/rhythm-master/ 이므로 base를 맞춘다.
export default defineConfig({
  base: '/rhythm-master/',
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'),
  },
  build: {
    // VexFlow(악보 글꼴 포함)가 1MB 남짓이라 경고 기준을 올린다. 게임 화면은 구현 순서 6에서 나눠 불러온다.
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        pattern: resolve(import.meta.dirname, 'tools/pattern.html'),
        input: resolve(import.meta.dirname, 'tools/input.html'),
      },
    },
  },
});
