import { test } from 'node:test';
import assert from 'node:assert/strict';
import { queryVariants, searchPlaces } from '../src/lib/geo.js';

test('검색어 보정: 띄어쓰기·시도 약칭', () => {
  assert.deepEqual(queryVariants('서울 시청'), ['서울특별시청', '서울시청', '서울 시청']);
  assert.deepEqual(queryVariants('서울시청'), ['서울특별시청', '서울시청']);
  assert.deepEqual(queryVariants('강남역'), ['강남역']);
  assert.deepEqual(queryVariants('부산 시청'), ['부산광역시청', '부산시청', '부산 시청']);
});

// 실제 Nominatim 응답 형태를 흉내 낸 가짜 서버
const R = (name, category, type, lat, lng, importance = 0.1) => ({ name, category, type, lat: String(lat), lon: String(lng), importance, osm_type: 'node', osm_id: `${name}${type}${lat}`, display_name: `${name}, 서울특별시`, address: { city: '서울특별시', borough: '중구', road: '세종대로' } });
const DB = {
  '서울특별시청': [R('서울특별시청', 'amenity', 'townhall', 37.5663, 126.9779, 0.42)],
  '서울시청': [R('서울특별시청', 'amenity', 'townhall', 37.5663, 126.9779, 0.42), R('서울시청', 'highway', 'bus_stop', 37.5668, 126.979, 0)],
  '서울 시청': [R('시청', 'railway', 'station', 37.5657, 126.9769), R('시청', 'railway', 'station', 37.5658, 126.977), R('시청', 'junction', 'yes', 37.5655, 126.9772), R('시청', 'railway', 'stop', 37.5656, 126.9771), R('시청', 'railway', 'stop', 37.5659, 126.9768)],
  '시청': [R('시청', 'railway', 'station', 37.5657, 126.9769), R('시청', 'railway', 'stop', 37.5656, 126.9771), R('시청', 'railway', 'stop', 37.5659, 126.9768)],
};

test('서울 시청 검색: 시청 본관이 맨 위, 역/승강장 중복은 하나로', async () => {
  const calls = [];
  globalThis.fetch = async (url) => { const q = new URL(url).searchParams.get('q'); calls.push(q); return { ok: true, json: async () => DB[q] ?? [] }; };
  const r = await searchPlaces('서울 시청');
  assert.equal(r[0].name, '서울특별시청');
  assert.equal(r[0].kind, '관공서');
  assert.deepEqual(calls, ['서울특별시청']); // 정식 명칭으로 바로 찾으면 요청 1번

  calls.length = 0;
  const r2 = await searchPlaces('시청');
  assert.equal(r2.filter((x) => x.name === '시청').length, 1, JSON.stringify(r2));
  assert.equal(r2[0].kind, '지하철·기차역');
});
