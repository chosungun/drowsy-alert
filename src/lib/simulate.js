/**
 * 시연용 가상 주행: 경로(coords)를 따라 일정 속도로 이동한 위치와 다음 안내를 계산
 * PC에는 GPS 이동이 없으므로, 주행을 시작하면 이 위치를 대신 지도에 보여 준다.
 */
export const SIM_KMH = 30;

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
function dist([la1, ln1], [la2, ln2]) {
  const h = Math.sin(rad(la2 - la1) / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(rad(ln2 - ln1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 각 점까지 누적 거리(m) */
export function cumulative(coords) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + dist(coords[i - 1], coords[i]));
  return cum;
}

/** 경로 시작에서 d미터 간 위치 */
export function pointAt(coords, cum, d) {
  if (d <= 0) return { lat: coords[0][0], lng: coords[0][1] };
  const last = coords.length - 1;
  if (d >= cum[last]) return { lat: coords[last][0], lng: coords[last][1] };
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid;
  }
  const t = (d - cum[lo]) / (cum[hi] - cum[lo] || 1);
  return { lat: coords[lo][0] + (coords[hi][0] - coords[lo][0]) * t, lng: coords[lo][1] + (coords[hi][1] - coords[lo][1]) * t };
}

/** maneuvers: [{ at(m), turn, modifier, road }] → d미터 지점에서 본 다음 안내 */
export function nextManeuver(maneuvers, d) {
  const m = maneuvers?.find((x) => x.at > d);
  return m ? { distanceM: Math.round(m.at - d), turn: m.turn, modifier: m.modifier, road: m.road } : null;
}

/** 경로에서 d미터 지점부터 끝까지 (지나온 길은 빼고 앞으로 갈 길만) */
export function sliceFrom(coords, cum, d) {
  const p = pointAt(coords, cum, d);
  const i = cum.findIndex((c) => c > d);
  return i < 0 ? [[p.lat, p.lng]] : [[p.lat, p.lng], ...coords.slice(i)];
}
