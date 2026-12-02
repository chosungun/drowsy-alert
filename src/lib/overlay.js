/** 검출 박스를 화면(object-fit: contain) 좌표로 그린다. 거울 모드면 x를 뒤집는다. */
export function drawOverlay(canvas, video, best, { drowsy, label, mirror }) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!best) return;

  const vw = video.videoWidth, vh = video.videoHeight, sc = Math.min(w / vw, h / vh);
  const ox = (w - vw * sc) / 2, oy = (h - vh * sc) / 2;
  let x1 = Math.max(0, best.x1), x2 = Math.min(vw, best.x2);
  if (mirror) [x1, x2] = [vw - x2, vw - x1];
  const X = ox + x1 * sc, Y = oy + Math.max(0, best.y1) * sc;
  const W = (x2 - x1) * sc, H = (Math.min(vh, best.y2) - Math.max(0, best.y1)) * sc;

  const color = drowsy ? '#ef4444' : '#22c55e';
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.strokeRect(X, Y, W, H);

  // 눈 감지기: 실제로 잘라 분류한 두 눈 영역
  for (const r of best.eyes ?? []) {
    const ex = mirror ? vw - r.x - r.w : r.x;
    ctx.lineWidth = 2;
    ctx.strokeRect(ox + ex * sc, oy + r.y * sc, r.w * sc, r.h * sc);
  }
  ctx.lineWidth = 3;

  const text = `${label} ${(best.score * 100).toFixed(0)}%`;
  ctx.font = '600 14px system-ui, sans-serif';
  // 상단 배너(약 64px)에 가리면 박스 아래쪽에 라벨 표시
  const tw = ctx.measureText(text).width + 12, ty = Y - 24 >= 68 ? Y - 24 : Math.min(Y + H, h - 24);
  ctx.fillStyle = color;
  ctx.fillRect(X - 1.5, ty, tw, 24);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, X + 4.5, ty + 17);
}

export function clearOverlay(canvas) {
  canvas?.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}
