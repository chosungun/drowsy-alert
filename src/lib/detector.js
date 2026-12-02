/**
 * YOLO26 ONNX 검출기 (브라우저 안에서만 실행, 영상은 밖으로 나가지 않음)
 *   입력  images  [1,3,S,S] float32 RGB 0~1, 레터박스(비율 유지 · 회색 114 패딩 · 가운데 정렬)
 *   출력  output0 [1,300,6] = (x1,y1,x2,y2,score,class)  레터박스 좌표, NMS 불필요
 */
import * as ort from 'onnxruntime-web/webgpu';
import { readOnnxMeta, parseNames, isDrowsyName, parseImgsz } from './onnxMeta.js';

// 교차 출처 격리(COOP/COEP)가 켜져 있을 때만 WASM 멀티스레드 사용 가능
ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;

async function createSession(bytes) {
  const opts = (ep) => ({ executionProviders: [ep], graphOptimizationLevel: 'all' });
  if (navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return { session: await ort.InferenceSession.create(bytes.slice(), opts('webgpu')), backend: 'WebGPU' };
    } catch (e) {
      console.warn('[detector] WebGPU 실패 → WASM으로 전환', e);
    }
  }
  return { session: await ort.InferenceSession.create(bytes.slice(), opts('wasm')), backend: 'WASM' };
}

export class Detector {
  static async load(arrayBuffer) {
    const meta = readOnnxMeta(arrayBuffer);
    const names = parseNames(meta.names);
    const drowsyIds = new Set(Object.entries(names).filter(([, n]) => isDrowsyName(n)).map(([i]) => +i));
    const imgsz = parseImgsz(meta.imgsz) ?? 320;
    const { session, backend } = await createSession(new Uint8Array(arrayBuffer));
    const det = new Detector(session, { names, drowsyIds, imgsz, backend, meta });
    await det.warmup();
    return det;
  }

  constructor(session, info) {
    Object.assign(this, info);
    this.session = session;
    this.inputName = session.inputNames[0];
    this.outputName = session.outputNames[0];
    const n = this.imgsz;
    this.input = new Float32Array(3 * n * n);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = n;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  feeds() {
    const n = this.imgsz;
    return { [this.inputName]: new ort.Tensor('float32', this.input, [1, 3, n, n]) };
  }

  async warmup() {
    await this.session.run(this.feeds());
  }

  /** 레터박스: 비율 유지 리사이즈 + 회색(114) 패딩 + 가운데 정렬 → CHW float 0~1 */
  preprocess(video) {
    const n = this.imgsz, vw = video.videoWidth, vh = video.videoHeight;
    const r = Math.min(n / vw, n / vh), nw = Math.round(vw * r), nh = Math.round(vh * r);
    const px = Math.floor((n - nw) / 2), py = Math.floor((n - nh) / 2);
    const ctx = this.ctx;
    ctx.fillStyle = 'rgb(114,114,114)';
    ctx.fillRect(0, 0, n, n);
    ctx.drawImage(video, px, py, nw, nh);
    const d = ctx.getImageData(0, 0, n, n).data, area = n * n, f = this.input;
    for (let i = 0, j = 0; i < area; i++, j += 4) {
      f[i] = d[j] / 255;
      f[i + area] = d[j + 1] / 255;
      f[i + 2 * area] = d[j + 2] / 255;
    }
    return { r, px, py };
  }

  /** 프레임 1장 → score 최고 박스 1개 (카메라 원본 좌표) */
  async detect(video, conf) {
    const lb = this.preprocess(video);
    const t0 = performance.now();
    const out = (await this.session.run(this.feeds()))[this.outputName];
    const ms = performance.now() - t0;
    const d = out.data, [, A, B] = out.dims;
    let best = null;

    if (B === 6) {
      // end2end [1,300,6] = (x1,y1,x2,y2,score,class)
      for (let i = 0; i < A; i++) {
        const o = i * 6, s = d[o + 4];
        if (s >= conf && (!best || s > best.score)) {
          best = { x1: d[o], y1: d[o + 1], x2: d[o + 2], y2: d[o + 3], score: s, cls: Math.round(d[o + 5]) };
        }
      }
    } else {
      // 예비: 일반 출력 [1, 4+클래스수, 앵커수] = (cx,cy,w,h, 클래스 점수…) — 최고점 1개만 쓰므로 NMS 생략
      for (let a = 0; a < B; a++) {
        for (let c = 4; c < A; c++) {
          const s = d[c * B + a];
          if (s >= conf && (!best || s > best.score)) {
            const cx = d[a], cy = d[B + a], w = d[2 * B + a], h = d[3 * B + a];
            best = { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, score: s, cls: c - 4 };
          }
        }
      }
    }
    out.dispose?.();

    if (best) {
      // 레터박스 좌표 → 카메라 원본 좌표
      best.x1 = (best.x1 - lb.px) / lb.r;
      best.x2 = (best.x2 - lb.px) / lb.r;
      best.y1 = (best.y1 - lb.py) / lb.r;
      best.y2 = (best.y2 - lb.py) / lb.r;
    }
    return { best, ms };
  }

  async dispose() {
    try { await this.session.release(); } catch { /* noop */ }
  }
}
