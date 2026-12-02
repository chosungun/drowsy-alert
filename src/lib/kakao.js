/**
 * 카카오맵 JavaScript SDK (지도 + 장소 검색 + 좌표→주소)
 * 키: .env.local 의 VITE_KAKAO_JS_KEY — 없거나 불러오기에 실패하면 OpenStreetMap으로 대신 동작
 * 카카오 개발자 콘솔에서 Web 플랫폼 도메인(http://localhost:5173 등) 등록 + 카카오맵 사용 설정이 필요
 */
const KEY = (import.meta.env?.VITE_KAKAO_JS_KEY ?? '').trim();
export const hasKakaoKey = !!KEY;

let loading = null;

/** SDK를 한 번만 불러온다. 실패도 기억해서 요청마다 다시 시도하지 않음 (새로고침하면 재시도) */
export function loadKakao() {
  if (!KEY) return Promise.reject(new Error('카카오 JavaScript 키가 설정되지 않았어요'));
  loading ??= new Promise((resolve, reject) => {
    const fail = (msg) => reject(new Error(msg));
    const timer = setTimeout(() => fail('카카오맵 응답이 없어요'), 10_000);
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(KEY)}&autoload=false&libraries=services`;
    s.async = true;
    s.onload = () => {
      if (!window.kakao?.maps) { clearTimeout(timer); fail('카카오맵 SDK가 올바르게 로드되지 않았어요'); return; }
      window.kakao.maps.load(() => { clearTimeout(timer); resolve(window.kakao); });
    };
    s.onerror = () => { clearTimeout(timer); fail('카카오맵 SDK를 불러오지 못했어요 (키·등록 도메인·카카오맵 사용 설정 확인)'); };
    document.head.appendChild(s);
  });
  return loading;
}

function call(fn) {
  return new Promise((resolve, reject) => {
    fn((data, status) => {
      const S = window.kakao.maps.services.Status;
      if (status === S.OK) resolve(data);
      else if (status === S.ZERO_RESULT) resolve([]);
      else reject(new Error('카카오 검색 실패'));
    });
  });
}

/**
 * 장소 검색: 키워드 → (없으면) 주소
 * nearby: 가까운 순으로 반경 20km 안에서만 (졸음쉼터 찾기 등)
 */
export async function kakaoSearch(q, near, { nearby = false } = {}) {
  const { maps } = await loadKakao();
  const places = new maps.services.Places();
  const opts = { size: 15 };
  if (near) {
    opts.location = new maps.LatLng(near.lat, near.lng);
    if (nearby) Object.assign(opts, { sort: maps.services.SortBy.DISTANCE, radius: 20_000 });
  }
  const got = await call((cb) => places.keywordSearch(q, cb, opts));
  if (got.length) {
    return got.slice(0, 8).map((d) => ({
      name: d.place_name,
      address: d.road_address_name || d.address_name,
      kind: d.category_group_name || d.category_name?.split(' > ').pop() || '',
      minor: false,
      lat: +d.y,
      lng: +d.x,
    }));
  }
  const addrs = await call((cb) => new maps.services.Geocoder().addressSearch(q, cb));
  return addrs.slice(0, 8).map((d) => ({
    name: d.address_name,
    address: d.road_address?.address_name || d.address_name,
    kind: '주소',
    minor: false,
    lat: +d.y,
    lng: +d.x,
  }));
}

export async function kakaoReverse({ lat, lng }) {
  const { maps } = await loadKakao();
  const [r] = await call((cb) => new maps.services.Geocoder().coord2Address(lng, lat, cb));
  return r?.road_address?.address_name || r?.address?.address_name || '';
}
