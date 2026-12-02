/**
 * 눈 감음 감지기 (eye.onnx, YOLO 분류 모델) — Detector(YOLO 검출)와 같은 모양으로 동작
 *   1) MediaPipe Face Landmarker(468점)로 얼굴 랜드마크 → 두 눈 중심(눈 양 끝점의 가운데) · 좌우 각도
 *   2) 두 눈을 정사각형으로 잘라 흑백 128×128 (eyeCrop.js, 한 변 = 두 눈 거리 × 0.7 — 학습 때와 같음)
 *   3) eye.onnx  입력 images [1,3,128,128] 0~1 CHW → 출력 output0 [1,2] softmax {0:'closed', 1:'open'}
 *   4) 두 눈 p(closed) 평균 ≥ 0.5 → 'closed' 클래스로 보고 → monitor가 '졸음' 행동으로 분류해 PERCLOS·경고
 * detect()는 얼굴 박스를 best로 돌려주고, 눈 박스(eyes)와 p(closed)를 덧붙인다.
 * 고개 돌림·화면 이탈 규칙(rules.js)용으로 face: { yaw } (얼굴이 없으면 null)도 함께 돌려준다.
 */
import * as ort from 'onnxruntime-web/webgpu';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { readOnnxMeta, parseNames } from './onnxMeta.js';
import { EYE_SIZE, clipSquare, eyeSquares, rgbaToGrayCHW } from './eyeCrop.js';
import { eyeCenters, faceBox, yawFromMatrix } from './faceGeom.js';

export const CLOSED_THRESHOLD = 0.5;
const MP_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${__MP_VER__}/wasm`;
// 공식 모델: https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker#models
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/** Ultralytics 분류 모델(task=classify)이면 눈 감지기로 씀 */
export function isEyeClassifier(meta) {
  return meta.task === 'classify';
}

async function createFaceLandmarker() {
  const fileset = await FilesetResolver.forVisionTasks(MP_WASM);
  for (const delegate of ['GPU', 'CPU']) {
    try {
      return await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL, delegate },
        runningMode: 'VIDEO',
        numFaces: 1, // 운전석 웹캠 — 가장 뚜렷한 얼굴 하나 = 운전자
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputFacialTransformationMatrixes: true, // 고개 좌우 각도
        outputFaceBlendshapes: false,
      });
    } catch (e) {
      if (delegate === 'CPU') throw e;
      console.warn('[eye] MediaPipe GPU 실패 → CPU', e);
    }
  }
}

async function createSession(bytes) {
  const opts = (ep) => ({ executionProviders: [ep], graphOptimizationLevel: 'all' });
  if (navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return { session: await ort.InferenceSession.create(bytes.slice(), opts('webgpu')), backend: 'WebGPU' };
    } catch (e) {
      console.warn('[eye] WebGPU 실패 → WASM', e);
    }
  }
  return { session: await ort.InferenceSession.create(bytes.slice(), opts('wasm')), backend: 'WASM' };
}

export class EyeDetector {
  static async load(arrayBuffer) {
    const meta = readOnnxMeta(arrayBuffer);
    const names = parseNames(meta.names);
    if (!Object.keys(names).length) Object.assign(names, { 0: 'closed', 1: 'open' });
    const [face, { session, backend }] = await Promise.all([createFaceLandmarker(), createSession(new Uint8Array(arrayBuffer))]);
    const det = new EyeDetector(face, session, { names, backend, meta });
    await det.classify(det.inputs[0]); // 워밍업
    return det;
  }

  constructor(face, session, info) {
    Object.assign(this, info);
    this.kind = 'eye';
    this.imgsz = EYE_SIZE;
    this.face = face;
    this.session = session;
    const idx = (name) => +(Object.entries(this.names).find(([, n]) => n.toLowerCase() === name)?.[0] ?? (name === 'closed' ? 0 : 1));
    this.closedIdx = idx('closed');
    this.openIdx = idx('open');
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = EYE_SIZE;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.inputs = [new Float32Array(3 * EYE_SIZE * EYE_SIZE), new Float32Array(3 * EYE_SIZE * EYE_SIZE)];
    this.lastTs = 0;
  }

  async classify(input) {
    const feeds = { [this.session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, EYE_SIZE, EYE_SIZE]) };
    const out = (await this.session.run(feeds))[this.session.outputNames[0]];
    const p = out.data[this.closedIdx];
    out.dispose?.();
    return p;
  }

  /** 얼굴 → { box, eyes:[{x,y},{x,y}], yaw(도) } (카메라 원본 픽셀) | null */
  findFace(video) {
    const ts = Math.max(performance.now(), this.lastTs + 1); // VIDEO 모드는 타임스탬프가 계속 커져야 함
    this.lastTs = ts;
    const W = video.videoWidth, H = video.videoHeight;
    const res = this.face.detectForVideo(video, ts);
    const lm = res.faceLandmarks?.[0];
    if (!lm?.length) return null;
    return {
      box: faceBox(lm, W, H),
      eyes: eyeCenters(lm, W, H),
      yaw: yawFromMatrix(res.facialTransformationMatrixes?.[0]?.data),
    };
  }

  /** 같은 프레임에서 두 눈을 먼저 다 잘라 둔다 (추론 await 사이에 비디오 프레임이 바뀌므로) */
  crop(video, sq, i) {
    const r = clipSquare(sq, video.videoWidth, video.videoHeight);
    if (!r) return null;
    this.ctx.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, EYE_SIZE, EYE_SIZE);
    rgbaToGrayCHW(this.ctx.getImageData(0, 0, EYE_SIZE, EYE_SIZE).data, this.inputs[i]);
    return r;
  }

  /** Detector.detect와 같은 모양 + face: { best: {x1,y1,x2,y2,score,cls,eyes,pClosed} | null, face: {yaw} | null, ms } */
  async detect(video) {
    const t0 = performance.now();
    const f = this.findFace(video);
    if (!f) return { best: null, face: null, ms: performance.now() - t0 };
    const face = { yaw: f.yaw };
    const rects = eyeSquares(f.eyes).map((sq, i) => this.crop(video, sq, i));
    const ps = [];
    for (let i = 0; i < 2; i++) if (rects[i]) ps.push(await this.classify(this.inputs[i]));
    const ms = performance.now() - t0;
    if (!ps.length) return { best: null, face, ms };
    const pClosed = ps.reduce((a, b) => a + b, 0) / ps.length; // 두 눈 평균
    const closed = pClosed >= CLOSED_THRESHOLD;
    const b = f.box;
    return {
      best: {
        x1: b.originX, y1: b.originY, x2: b.originX + b.width, y2: b.originY + b.height,
        cls: closed ? this.closedIdx : this.openIdx,
        score: closed ? pClosed : 1 - pClosed,
        pClosed,
        label: `eyes ${closed ? 'CLOSED' : 'OPEN'}`,
        eyes: rects.filter(Boolean),
      },
      face,
      ms,
    };
  }

  async dispose() {
    try { this.face.close(); } catch { /* noop */ }
    try { await this.session.release(); } catch { /* noop */ }
  }
}
