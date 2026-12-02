/**
 * MediaPipe FaceLandmarker(468점 + 홍채 10점) 결과 → 눈 위치 · 좌우 각도(yaw)
 * DOM 없이 테스트할 수 있는 순수 함수. lm은 0~1 정규화 좌표 [{x,y,z}, …]
 * 점 번호: https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/modules/face_geometry/data/canonical_face_model_uv_visualization.png
 */

// 눈 양 끝(바깥·안쪽) — 눈을 감아도 거의 안 움직여서, 뜬 눈·감은 눈의 crop 위치가 같게 유지됨
const EYE_CORNERS = [[33, 133], [362, 263]];

const px = (p, W, H) => ({ x: p.x * W, y: p.y * H });

/** 두 눈 중심 [{x,y},{x,y}] (픽셀) — 각 눈 양 끝점의 가운데 */
export function eyeCenters(lm, W, H) {
  return EYE_CORNERS.map(([a, b]) => {
    const p = px(lm[a], W, H), q = px(lm[b], W, H);
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  });
}

/**
 * 얼굴 변환 행렬(4×4, 16개) → 좌우 각도(도). 정면 0, 고개를 돌린 만큼 ±.
 * 회전 R의 (0,2)=sin(yaw), (2,2)=cos(yaw). 행·열 순서가 바뀌어도 크기(절댓값)는 같다.
 */
export function yawFromMatrix(m) {
  if (!m || m.length < 16) return null;
  return (Math.atan2(m[8], m[10]) * 180) / Math.PI;
}

/** 랜드마크를 감싸는 박스 (픽셀) */
export function faceBox(lm, W, H) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of lm) {
    x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y);
  }
  return { originX: x1 * W, originY: y1 * H, width: (x2 - x1) * W, height: (y2 - y1) * H };
}
