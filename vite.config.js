import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 교차 출처 격리 → onnxruntime-web WASM 멀티스레드 사용 가능
// credentialless: 지도 타일처럼 CORP 헤더가 없는 외부 이미지도 (쿠키 없이) 불러올 수 있음
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

// MediaPipe wasm을 설치된 패키지와 같은 버전으로 CDN에서 받음 (JS·wasm 버전 불일치 방지)
const mpVersion = JSON.parse(readFileSync('node_modules/@mediapipe/tasks-vision/package.json', 'utf8')).version;

// public/music/ 의 곡 목록 → /music/index.json (개발 서버는 요청 때마다, 빌드는 dist에 파일로)
// 곡을 폴더에 넣기만 하면 '신나는 노래'에서 랜덤으로 재생됨
function musicIndex() {
  const list = () => {
    try { return readdirSync('public/music').filter((f) => /\.(mp3|m4a|aac|ogg|oga|wav)$/i.test(f)).sort(); } catch { return []; }
  };
  return {
    name: 'music-index',
    configureServer(server) {
      server.middlewares.use('/music/index.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(list()));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'music/index.json', source: JSON.stringify(list()) });
    },
  };
}

export default defineConfig({
  plugins: [react(), musicIndex()],
  define: { __MP_VER__: JSON.stringify(mpVersion) },
  // onnxruntime-web은 .wasm을 import.meta.url 기준으로 찾으므로 사전 번들링에서 제외
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  server: { headers: isolation },
  preview: { headers: isolation },
  build: { target: 'es2022', chunkSizeWarningLimit: 1000 },
});
