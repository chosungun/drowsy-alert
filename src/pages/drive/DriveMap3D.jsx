import { useEffect, useRef } from 'react';
import { Map as GLMap, Marker, setWorkerUrl } from 'maplibre-gl';
// 워커 파일 위치를 Vite에 알려 줌 (사전 번들링·빌드 후에도 찾을 수 있게)
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { CAR_SVG, DEST_SVG, ROUTE_STYLE } from './mapShared.js';

/**
 * 주행 시점 3D 지도 (MapLibre GL + OpenFreeMap 벡터 타일, 키 불필요)
 * 카카오 웹 지도는 3D 건물·회전·기울기를 지원하지 않아서 주행 시점만 이 지도로 그린다.
 *  - 차는 화면 아래쪽(약 72%)에 고정, 진행 방향(heading)이 화면 위쪽
 *  - 건물은 높이만큼 세운 반투명 3D
 * 실패하면 onFail → 기존 카카오맵(CSS 기울기)으로 대신 표시
 */
setWorkerUrl(workerUrl);

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const PITCH = 45; // 0=바로 위에서, 클수록 비스듬히
const ZOOM = 18.2;
const CAR_Y = 0.72; // 차가 놓일 화면 높이 비율

export default function DriveMap3D({ center, heading, carHeading, route: fullRoute, routeAhead, dest, onStatus, onFail }) {
  const route = routeAhead ?? fullRoute; // 지나온 길은 빼고 앞으로 갈 길만
  const el = useRef(null);
  const st = useRef({ ready: false });
  const target = useRef({ center, heading });
  target.current = { center, heading: heading ?? 0, car: carHeading ?? heading ?? 0 };

  useEffect(() => {
    const s = st.current;
    let map;
    try {
      map = new GLMap({
        container: el.current,
        style: STYLE_URL,
        center: [center.lng, center.lat],
        zoom: ZOOM,
        pitch: PITCH,
        bearing: heading ?? 0,
        interactive: false,
        attributionControl: { compact: true },
        // 한글 글리프는 기기 글꼴로 그림 (벡터 타일 글꼴에 한글이 없음)
        localIdeographFontFamily: "'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif",
      });
    } catch (e) {
      onFail?.(`3D 지도를 열 수 없어요: ${e.message}`);
      return;
    }
    s.map = map;
    const fit = () => map.setPadding({ top: Math.round(el.current.clientHeight * (CAR_Y - 0.5) * 2), bottom: 0, left: 0, right: 0 });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el.current);

    let loaded = false;
    const failTimer = setTimeout(() => !loaded && onFail?.('3D 지도 응답이 없어요'), 12_000);
    map.on('error', (e) => { if (!loaded) { clearTimeout(failTimer); onFail?.(`3D 지도 오류: ${e.error?.message ?? ''}`); } });

    map.on('load', () => {
      loaded = true;
      clearTimeout(failTimer);
      const layers = map.getStyle().layers;
      for (const l of layers) {
        // 가게·편의시설 아이콘은 숨겨서 내비처럼 깔끔하게
        if (l['source-layer'] === 'poi') { map.setLayoutProperty(l.id, 'visibility', 'none'); continue; }
        // 이름은 한국어 우선 (기본 스타일은 로마자 + 현지어)
        const tf = l.type === 'symbol' && map.getLayoutProperty(l.id, 'text-field');
        if (tf && JSON.stringify(tf).includes('name')) map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ko'], ['get', 'name:nonlatin'], ['get', 'name']]);
      }
      if (map.getLayer('building-3d')) {
        map.setPaintProperty('building-3d', 'fill-extrusion-color', 'hsl(226, 42%, 88%)');
        map.setPaintProperty('building-3d', 'fill-extrusion-opacity', 0.5);
      }
      // 경로는 라벨 아래, 건물(반투명) 위에서도 보이게 맨 위 도로 다음에
      const firstSymbol = layers.find((l) => l.type === 'symbol')?.id;
      map.addSource('route', { type: 'geojson', data: emptyLine() });
      ROUTE_STYLE.forEach(([color, width], i) => map.addLayer({
        id: `route-${i}`, type: 'line', source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': color, 'line-width': width * 2, 'line-opacity': 0.95 }, // 주행 시점은 경로를 굵게
      }, firstSymbol));
      // 파란 길 위에 진행 방향 화살표 > > > (선을 따라 일정 간격으로)
      map.addImage('route-chevron', chevronImage(), { pixelRatio: 2 });
      map.addLayer({
        id: 'route-arrows', type: 'symbol', source: 'route',
        layout: {
          'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'route-chevron', 'icon-size': 1,
          'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
        },
      }, firstSymbol);

      const carEl = Object.assign(document.createElement('div'), { className: 'carMarker glCar', innerHTML: CAR_SVG });
      s.car = new Marker({ element: carEl, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([center.lng, center.lat]).addTo(map);
      s.ready = true;
      s.applyRoute?.();
      s.applyDest?.();
      onStatus?.({ tone: 'ok', text: '3D 지도 (OpenFreeMap)' });
    });

    // 카메라: 목표 위치·방향으로 매 프레임 부드럽게 따라감 (바뀐 게 없으면 다시 그리지 않음)
    let raf = 0;
    let cur = { lng: center.lng, lat: center.lat, b: heading ?? 0, car: carHeading ?? heading ?? 0 };
    let lastDraw = 0;
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      if (now - lastDraw < 30) return; // 최대 약 30fps — GPU를 졸음 감지와 나눠 씀
      lastDraw = now;
      const t = target.current;
      const db = ((((t.heading - cur.b) % 360) + 540) % 360) - 180;
      const dc = ((((t.car - cur.car) % 360) + 540) % 360) - 180;
      const dl = t.center.lng - cur.lng, dla = t.center.lat - cur.lat;
      if (Math.abs(db) < 0.05 && Math.abs(dc) < 0.05 && Math.abs(dl) < 1e-8 && Math.abs(dla) < 1e-8) return;
      // 카메라는 앞쪽 길을 보며 천천히 돌고, 차 화살표는 바로 앞 길 방향을 빠르게 따라감
      cur = { lng: cur.lng + dl * 0.5, lat: cur.lat + dla * 0.5, b: cur.b + db * 0.12, car: cur.car + dc * 0.45 };
      map.jumpTo({ center: [cur.lng, cur.lat], bearing: cur.b });
      s.car?.setLngLat([cur.lng, cur.lat]).setRotation(cur.car);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(failTimer);
      ro.disconnect();
      map.remove();
      st.current = { ready: false };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const s = st.current;
    s.applyRoute = () => s.map.getSource('route')?.setData(route?.coords?.length
      ? { type: 'Feature', geometry: { type: 'LineString', coordinates: route.coords.map(([lat, lng]) => [lng, lat]) }, properties: {} }
      : emptyLine());
    if (s.ready) s.applyRoute();
  }, [route]);

  useEffect(() => {
    const s = st.current;
    s.applyDest = () => {
      s.dest?.remove();
      s.dest = dest
        ? new Marker({ element: Object.assign(document.createElement('div'), { className: 'destMarker', innerHTML: DEST_SVG }), anchor: 'bottom' }).setLngLat([dest.lng, dest.lat]).addTo(s.map)
        : null;
    };
    if (s.ready) s.applyDest();
  }, [dest]);

  return <div ref={el} className="map glMap" />;
}

/** 흰색 '>' 화살표 (오른쪽 = 선의 진행 방향) */
function chevronImage() {
  const n = 40, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(14, 9); g.lineTo(26, 20); g.lineTo(14, 31);
  g.stroke();
  return g.getImageData(0, 0, n, n);
}

const emptyLine = () => ({ type: 'FeatureCollection', features: [] });
