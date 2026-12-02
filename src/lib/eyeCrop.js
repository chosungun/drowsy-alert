/**
 * 눈 잘라내기 (Colab 학습 때와 똑같이) — DOM 없이 테스트할 수 있는 순수 함수
 *  - 한 변 = 두 눈 중심 사이 거리 × 0.7, 각 눈 중심 기준 정사각형
 *  - 원본(좌우반전 안 된) 프레임에서 자름
 *  - 흑백(0.299R + 0.587G + 0.114B) → R=G=B → 128×128 (비율 유지 X)
 */
export const CROP_SCALE = 0.7;
export const EYE_SIZE = 128;

/** eyes: [{x,y},{x,y}] 픽셀 → 눈별 정사각형 {cx, cy, size} */
export function eyeSquares(eyes) {
  const size = Math.hypot(eyes[0].x - eyes[1].x, eyes[0].y - eyes[1].y) * CROP_SCALE;
  return eyes.map((e) => ({ cx: e.x, cy: e.y, size }));
}

/** 프레임 밖은 잘라냄 (numpy 슬라이싱 img[max(0,y1):y2, max(0,x1):x2] 과 동일). 남는 게 없으면 null */
export function clipSquare(sq, W, H) {
  const x1 = Math.max(0, Math.round(sq.cx - sq.size / 2));
  const y1 = Math.max(0, Math.round(sq.cy - sq.size / 2));
  const x2 = Math.min(W, Math.round(sq.cx + sq.size / 2));
  const y2 = Math.min(H, Math.round(sq.cy + sq.size / 2));
  return x2 - x1 >= 2 && y2 - y1 >= 2 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
}

/** RGBA 픽셀 → 흑백 3채널 CHW float32(0~1) */
export function rgbaToGrayCHW(rgba, out) {
  const n = rgba.length / 4;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const v = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255; // uint8 흑백처럼 반올림
    out[i] = v;
    out[n + i] = v;
    out[2 * n + i] = v;
  }
}
