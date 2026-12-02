import { hasKakaoKey, kakaoReverse, kakaoSearch } from './kakao.js';

/**
 * 지도 관련 외부 서비스 (영상은 보내지 않음)
 *   위치 검색/주소   : 카카오 로컬 (키가 있을 때) → 실패하면 OpenStreetMap Nominatim
 *   경로             : OSRM 공개 데모 서버
 *   날씨             : Open-Meteo
 */
/** source: 'device'(브라우저 위치) | 'manual'(직접 지정) | 'default'(못 받았을 때 서울시청) */
export const DEFAULT_POS = { lat: 37.5665, lng: 126.978, source: 'default', accuracy: null };

export const GEO_ERRORS = {
  0: '이 브라우저는 위치 기능을 지원하지 않아요',
  1: '위치 권한이 거부됐어요 (브라우저 주소창 왼쪽 아이콘 또는 macOS 설정 › 개인정보 보호 및 보안 › 위치 서비스에서 Chrome 허용)',
  2: '위치를 찾지 못했어요 (Wi-Fi를 켜면 정확도가 올라가요)',
  3: '위치 응답이 늦어지고 있어요',
};

/** 두 지점 거리(m) */
export function meters(a, b) {
  const R = 6371000, dLat = ((b.lat - a.lat) * Math.PI) / 180, dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * 위치를 계속 받는다 (PC는 GPS가 없어 Wi-Fi로 추정 → 첫 값이 부정확하거나 늦을 수 있음).
 * 더 정확한 값이 오거나 실제로 움직였을 때만 onUpdate.
 */
export function watchLocation(onUpdate, onError) {
  if (!navigator.geolocation) { onError(GEO_ERRORS[0]); return () => {}; }
  let last = null;
  const id = navigator.geolocation.watchPosition(
    (p) => {
      const next = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy), source: 'device' };
      if (!last || next.accuracy < last.accuracy * 0.8 || meters(last, next) > Math.max(30, next.accuracy / 2)) {
        last = next;
        onUpdate(next);
      }
    },
    (e) => onError(GEO_ERRORS[e.code] ?? e.message),
    { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

export function fmtAccuracy(m) {
  if (m == null) return '';
  return m >= 1000 ? `오차 약 ${(m / 1000).toFixed(1)}km` : `오차 약 ${m}m`;
}

const NOMINATIM = 'https://nominatim.openstreetmap.org';

function shortAddress(a = {}) {
  return [a.city || a.province || a.state, a.borough || a.county || a.city_district, a.suburb || a.quarter || a.neighbourhood, a.road, a.house_number]
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .join(' ');
}

/** Nominatim 이용 정책: 초당 1회 이하 → 요청을 줄 세워 1.1초 간격 유지 */
let nomQueue = Promise.resolve();
let nomLast = 0;
function nomFetch(url) {
  const run = nomQueue.then(async () => {
    const wait = nomLast + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    nomLast = Date.now();
    return fetch(url);
  });
  nomQueue = run.catch(() => {});
  return run;
}

/** 시·도 약칭 → 정식 명칭 (OSM 이름은 대부분 정식 명칭: 서울특별시청, 부산광역시청 …) */
const CITY_ALIAS = [
  [/^서울(시)?/, '서울특별시'], [/^부산(시)?/, '부산광역시'], [/^대구(시)?/, '대구광역시'], [/^인천(시)?/, '인천광역시'],
  [/^광주(시)?/, '광주광역시'], [/^대전(시)?/, '대전광역시'], [/^울산(시)?/, '울산광역시'], [/^세종(시)?/, '세종특별자치시'],
];

/** "서울 시청" → ["서울특별시청", "서울시청", "서울 시청"] — 정식 명칭부터 (중복 제거) */
export function queryVariants(q) {
  const joined = q.replace(/\s+/g, '');
  const out = [];
  for (const [re, full] of CITY_ALIAS) {
    if (re.test(joined) && !joined.startsWith(full)) { out.push(joined.replace(re, full)); break; }
  }
  out.push(joined, q.trim());
  return [...new Set(out)].filter(Boolean);
}

const KIND = {
  'railway:station': '지하철·기차역', 'railway:stop': '승강장', 'railway:halt': '역', 'railway:subway_entrance': '역 출입구',
  'public_transport:platform': '승강장', 'public_transport:stop_position': '정류 위치', 'public_transport:station': '역',
  'highway:bus_stop': '버스정류장', 'highway:junction': '교차로', 'junction:yes': '교차로',
  'amenity:townhall': '관공서', 'office:government': '관공서', 'amenity:hospital': '병원', 'amenity:school': '학교',
  'amenity:university': '대학교', 'amenity:parking': '주차장', 'amenity:fuel': '주유소', 'highway:services': '휴게소', 'highway:rest_area': '졸음쉼터·휴게소',
  'tourism:attraction': '관광지', 'shop:mall': '쇼핑몰', 'shop:supermarket': '마트', 'leisure:park': '공원', 'building:yes': '건물',
};
const TRANSIT_MINOR = new Set(['railway:stop', 'railway:platform', 'public_transport:platform', 'public_transport:stop_position', 'highway:bus_stop', 'highway:junction', 'junction:yes', 'railway:subway_entrance']);

function kindLabel(cat, type) {
  return KIND[`${cat}:${type}`] ?? (cat === 'place' || cat === 'boundary' ? '지역' : cat === 'highway' ? '도로' : '');
}

/** 같은 이름의 역·승강장·교차로가 300m 안에 모여 있으면 하나만 남김 */
function dedupe(items) {
  const out = [];
  for (const it of items) {
    const dup = out.find((o) => o.name === it.name && Math.hypot((o.lat - it.lat) * 111, (o.lng - it.lng) * 88) < 0.3 && (o.minor || it.minor || o.kind === it.kind));
    if (!dup) out.push(it);
  }
  return out;
}

async function searchOnce(q, near) {
  const p = new URLSearchParams({ format: 'jsonv2', q, 'accept-language': 'ko', limit: '10', countrycodes: 'kr', addressdetails: '1' });
  if (near) {
    const d = 0.3;
    p.set('viewbox', `${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`);
  }
  const res = await nomFetch(`${NOMINATIM}/search?${p}`);
  if (!res.ok) throw new Error(res.status === 429 || res.status === 403 ? '검색 요청이 많아 잠시 제한됐어요. 잠시 후 다시 시도해 주세요.' : `검색 실패 (${res.status})`);
  return res.json();
}

/** opts.nearby: 가까운 곳 위주로 (졸음쉼터 찾기) */
export async function searchPlaces(q, near, opts) {
  if (hasKakaoKey) {
    try { return await kakaoSearch(q, near, opts); } catch { /* 카카오 실패 → Nominatim */ }
  }
  return searchNominatim(q, near);
}

async function searchNominatim(q, near) {
  const variants = queryVariants(q);
  const norm = (s) => s.replace(/\s+/g, '');
  const raw = [];
  for (const [i, v] of variants.entries()) {
    const got = await searchOnce(v, near);
    got.forEach((r) => raw.push({ ...r, _v: i }));
    // 검색어와 이름이 정확히 같은 장소를 찾았거나 결과가 충분하면 더 묻지 않음 (요청 수 최소화)
    const majors = got.filter((r) => !TRANSIT_MINOR.has(`${r.category}:${r.type}`));
    if (majors.some((r) => variants.map(norm).includes(norm(r.name || ''))) || majors.length >= 3) break;
  }
  const seen = new Set();
  const items = raw
    .filter((r) => !seen.has(r.osm_type + r.osm_id) && seen.add(r.osm_type + r.osm_id))
    .map((r) => {
      const key = `${r.category}:${r.type}`;
      const name = r.name || r.display_name.split(',')[0];
      const minor = TRANSIT_MINOR.has(key);
      const exact = variants.some((v) => norm(v) === norm(name));
      return {
        name,
        address: shortAddress(r.address) || r.display_name,
        kind: kindLabel(r.category, r.type),
        minor,
        lat: +r.lat,
        lng: +r.lon,
        rank: (+r.importance || 0) + (exact ? 0.5 : 0) + (minor ? -0.4 : 0.2) - r._v * 0.05,
      };
    })
    .sort((a, b) => b.rank - a.rank);
  return dedupe(items).slice(0, 8);
}

export async function reverseGeocode({ lat, lng }) {
  if (hasKakaoKey) {
    try { return await kakaoReverse({ lat, lng }); } catch { /* 카카오 실패 → Nominatim */ }
  }
  const p = new URLSearchParams({ format: 'jsonv2', lat, lon: lng, 'accept-language': 'ko', zoom: '18', addressdetails: '1' });
  const res = await nomFetch(`${NOMINATIM}/reverse?${p}`);
  if (!res.ok) return '';
  const r = await res.json();
  return shortAddress(r.address) || r.display_name || '';
}

const TURN = { left: '좌회전', right: '우회전', 'slight left': '왼쪽 방향', 'slight right': '오른쪽 방향', 'sharp left': '급좌회전', 'sharp right': '급우회전', straight: '직진', uturn: '유턴' };

export async function getRoute(from, to) {
  const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`경로 탐색 실패 (${res.status})`);
  const r = (await res.json()).routes?.[0];
  if (!r) throw new Error('경로를 찾지 못했어요');
  const steps = r.legs[0].steps;
  const next = steps.find((s, i) => i > 0 && s.maneuver.type !== 'depart') ?? steps[0];
  // 안내 지점 목록 (경로 시작부터 몇 m 지점인지) — 가상 주행 중 '○○m 앞 우회전' 갱신용
  let acc = 0;
  const maneuvers = [];
  steps.forEach((s, i) => {
    if (i > 0 && s.maneuver.type !== 'depart') {
      maneuvers.push({ at: acc, turn: s.maneuver.type === 'arrive' ? '도착' : TURN[s.maneuver.modifier] ?? '직진', modifier: s.maneuver.modifier ?? 'straight', road: s.name || '' });
    }
    acc += s.distance;
  });
  return {
    maneuvers,
    coords: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    distanceKm: r.distance / 1000,
    durationMin: r.duration / 60,
    next: {
      distanceM: Math.round(steps[0].distance),
      turn: next.maneuver.type === 'arrive' ? '도착' : TURN[next.maneuver.modifier] ?? '직진',
      modifier: next.maneuver.modifier ?? 'straight',
      road: next.name || '',
    },
  };
}

const WMO = [
  [[0], '맑음', '☀️'], [[1, 2], '구름 조금', '🌤️'], [[3], '흐림', '☁️'], [[45, 48], '안개', '🌫️'],
  [[51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82], '비', '🌧️'], [[71, 73, 75, 77, 85, 86], '눈', '🌨️'], [[95, 96, 99], '뇌우', '⛈️'],
];

export async function getWeather({ lat, lng }) {
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code`);
  if (!res.ok) return null;
  const c = (await res.json()).current;
  const [, label, icon] = WMO.find(([codes]) => codes.includes(c.weather_code)) ?? [null, '', '🌡️'];
  return { temp: Math.round(c.temperature_2m), label, icon };
}
