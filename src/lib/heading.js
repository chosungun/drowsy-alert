/**
 * 주행 시점용 진행 방향: 경로에서 내 위치와 가장 가까운 지점을 찾고,
 * 거기서 경로를 따라 lookM 미터 앞 지점까지의 방위각(북=0, 시계방향)을 돌려준다.
 * → 지도를 이만큼 반대로 돌리면 "앞으로 가야 할 길"이 화면 위쪽으로 곧게 선다.
 */
const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

/** a → b 방위각 (도) */
export function bearing(a, b) {
  const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lng - a.lng);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** coords: [[lat,lng],…]. 경로가 없거나 길이가 0이면 null */
export function headingAlongRoute(pos, coords, lookM = 40) {
  if (!pos || !coords || coords.length < 2) return null;
  // 내 위치 기준 평면 좌표 (x=동쪽 m, y=북쪽 m) — 수 km 안에서는 충분히 정확
  const kx = R * rad(1) * Math.cos(rad(pos.lat)), ky = R * rad(1);
  const P = coords.map(([lat, lng]) => [(lng - pos.lng) * kx, (lat - pos.lat) * ky]);

  let best = { d: Infinity, i: 0, q: P[0] };
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, ay] = P[i], [bx, by] = P[i + 1];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
    const q = [ax + t * dx, ay + t * dy];
    const d = Math.hypot(q[0], q[1]);
    if (d < best.d) best = { d, i, q };
  }

  // 가장 가까운 지점에서 경로를 따라 lookM만큼 앞으로
  let cur = best.q, left = lookM, target = cur;
  for (let i = best.i; i < P.length - 1; i++) {
    const next = P[i + 1], seg = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
    if (seg >= left) {
      target = [cur[0] + ((next[0] - cur[0]) * left) / seg, cur[1] + ((next[1] - cur[1]) * left) / seg];
      break;
    }
    left -= seg;
    cur = target = next;
  }
  const dx = target[0] - best.q[0], dy = target[1] - best.q[1];
  if (Math.hypot(dx, dy) < 0.5) return null; // 경로 끝(도착)
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

/** 회전 애니메이션이 359°→1°에서 한 바퀴 돌지 않도록, 이전 각도에서 가장 가까운 같은 각도로 */
export function unwrapAngle(prev, next) {
  return prev + ((((next - prev) % 360) + 540) % 360) - 180;
}
