/**
 * 가장 가까운 휴게소 (직선거리, haversine) + 카카오맵 길찾기 링크
 * 휴게소 목록: src/data/restAreas.json (store.jsx가 읽어서 Coach에 넘김 — 이 파일은 node 테스트용으로 순수 함수만)
 * 링크 형식 (카카오맵 공식 'URL로 지도 열기' 가이드):
 *   https://map.kakao.com/link/to/이름,위도,경도
 *   https://map.kakao.com/link/from/이름,위도,경도/to/이름,위도,경도
 */
export function haversineKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** @returns {{name, lat, lng, km, ...}|null} */
export function nearestRestArea(pos, areas) {
  if (!pos || !areas?.length) return null;
  let best = null;
  for (const a of areas) {
    const km = haversineKm(pos, a);
    if (!best || km < best.km) best = { ...a, km };
  }
  return best;
}

/** 음성으로 읽기 좋은 거리: 10km 미만은 소수 첫째 자리, 이상은 정수 */
export const kmText = (km) => (km < 10 ? (Math.round(km * 10) / 10).toString() : Math.round(km).toString());

const part = (p) => `${encodeURIComponent(p.name)},${(+p.lat).toFixed(6)},${(+p.lng).toFixed(6)}`;

/** from이 없으면 도착지만 지정 (카카오맵이 현재 위치에서 길찾기) */
export function kakaoRouteUrl(from, to) {
  return from ? `https://map.kakao.com/link/from/${part(from)}/to/${part(to)}` : `https://map.kakao.com/link/to/${part(to)}`;
}
