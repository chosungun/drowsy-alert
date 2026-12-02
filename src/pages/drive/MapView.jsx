import { useEffect, useRef, useState } from 'react';
import { unwrapAngle } from '../../lib/heading.js';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { hasKakaoKey, loadKakao } from '../../lib/kakao.js';

import { CAR_SVG, DEST_SVG, ROUTE_STYLE } from './mapShared.js';
import DriveMap3D from './DriveMap3D.jsx';
const ROUTE_PAD = { top: 120, right: 460, bottom: 140, left: 80 }; // 우측 패널·하단 독을 피해서 경로 맞춤

/**
 * 지도: 카카오맵 (키가 있을 때) → 실패하면 OpenStreetMap(Leaflet)
 * mode3d: 주행 시점 — 차 위치로 확대·고정, 진행 방향(heading)이 화면 위쪽, 3D 건물
 *   1순위: DriveMap3D (MapLibre, 반투명 3D 건물·실제 회전/기울기)
 *   실패 시: 카카오/OSM 지도 판을 CSS로 회전·기울임 (건물은 평면)
 * onStatus({ tone, text }): 연동 상태 패널용
 */
export default function MapView(props) {
  const [fallback, setFallback] = useState(hasKakaoKey ? null : '');
  const [gl3dError, setGl3dError] = useState('');
  const { mode3d, pickMode, heading } = props;
  const use3d = mode3d && !gl3dError;
  const rot = useRef(0);
  rot.current = mode3d ? unwrapAngle(rot.current, heading ?? 0) : 0;
  const fail3d = (msg) => { console.warn('[3D 지도]', msg); setGl3dError(msg); };
  return (
    <div className={`mapWrap${use3d ? ' gl3d' : mode3d ? ' tilt' : ''}${pickMode ? ' picking' : ''}`} style={{ '--rot': `${-rot.current}deg`, '--carRot': `${rot.current}deg` }}>
      {use3d
        ? <DriveMap3D {...props} onFail={fail3d} />
        : fallback === null
          ? <KakaoMap {...props} onFail={setFallback} />
          : <LeafletMap {...props} kakaoError={fallback} />}
    </div>
  );
}

/* ---------------- 카카오맵 ---------------- */
function KakaoMap({ center, route: fullRoute, routeAhead, dest, mode3d, recenterKey, pickMode, onPick, onStatus, onFail }) {
  const route = mode3d ? routeAhead ?? fullRoute : fullRoute; // 주행 시점에서는 지나온 길을 지움
  const el = useRef(null);
  const [map, setMap] = useState(null);
  const objs = useRef({});
  const pickRef = useRef(null);
  pickRef.current = pickMode ? onPick : null;
  const init = useRef({ center, mode3d });
  init.current = { center, mode3d };
  const tilt = useRef(mode3d);
  tilt.current = mode3d;

  useEffect(() => {
    let alive = true;
    loadKakao().then((kakao) => {
      if (!alive) return;
      const { maps } = kakao;
      const c = init.current.center;
      const pos = new maps.LatLng(c.lat, c.lng);
      const m = new maps.Map(el.current, { center: pos, level: init.current.mode3d ? LEVEL_3D : 3 });
      objs.current = {
        maps,
        car: new maps.CustomOverlay({ map: m, position: pos, content: `<div class="carMarker kMarker">${CAR_SVG}</div>`, zIndex: 10 }),
        acc: new maps.Circle({ map: m, center: pos, radius: 1, strokeWeight: 1, strokeColor: '#466cd6', strokeOpacity: 0, fillColor: '#466cd6', fillOpacity: 0 }),
      };
      maps.event.addListener(m, 'click', (e) => pickRef.current?.({ lat: e.latLng.getLat(), lng: e.latLng.getLng() }));
      setMap(m);
      onStatus?.({ tone: 'ok', text: '카카오맵' });
    }).catch((e) => alive && onFail(e.message));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!map) return;
    const { maps, car, acc, route: r } = objs.current;
    const pos = new maps.LatLng(center.lat, center.lng);
    car.setPosition(pos);
    // 위치 오차 범위를 연한 원으로 표시 (Wi-Fi 추정 위치는 수백 m~수 km 틀릴 수 있음)
    const show = center.accuracy > 30;
    acc.setPosition(pos);
    acc.setRadius(center.accuracy || 1);
    acc.setOptions({ strokeOpacity: show ? 0.5 : 0, fillOpacity: show ? 0.08 : 0 });
    if (!r || tilt.current) map.setCenter(pos); // 주행 시점에서는 항상 차를 따라감
  }, [map, center.lat, center.lng, center.accuracy]);

  useEffect(() => {
    if (!map) return;
    const o = objs.current;
    if (!route?.coords?.length) {
      o.route?.forEach((l) => l.setMap(null));
      o.route = null;
      return;
    }
    const path = route.coords.map(([lat, lng]) => new o.maps.LatLng(lat, lng));
    if (o.route) o.route.forEach((l) => l.setPath(path)); // 주행 중에는 자주 바뀌므로 선을 다시 만들지 않음
    else o.route = ROUTE_STYLE.map(([strokeColor, strokeWeight], i) => new o.maps.Polyline({ map, path, strokeColor, strokeWeight, strokeOpacity: 0.95, zIndex: i + 1 }));
    if (!tilt.current) fitKakao(o.maps, map, path);
  }, [map, route]);

  useEffect(() => {
    if (!map) return;
    const o = objs.current;
    o.dest?.setMap(null);
    o.dest = dest
      ? new o.maps.CustomOverlay({ map, position: new o.maps.LatLng(dest.lat, dest.lng), content: `<div class="destMarker kMarker">${DEST_SVG}</div>`, yAnchor: 1, zIndex: 5 })
      : null;
  }, [map, dest]);

  useEffect(() => {
    if (!map) return;
    map.setDraggable(!mode3d);
    // 지도 판 크기가 바뀌므로 relayout 후 중심 다시 맞춤
    const t = setTimeout(() => {
      const o = objs.current;
      map.relayout();
      if (mode3d) { map.setLevel(LEVEL_3D); map.setCenter(new o.maps.LatLng(center.lat, center.lng)); }
      else if (route?.coords?.length) fitKakao(o.maps, map, route.coords.map(([lat, lng]) => new o.maps.LatLng(lat, lng)));
      else map.setCenter(new o.maps.LatLng(center.lat, center.lng));
    }, 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, mode3d]);

  useEffect(() => {
    if (!map || !recenterKey) return;
    map.setLevel(mode3d ? LEVEL_3D : 3);
    map.setCenter(new objs.current.maps.LatLng(center.lat, center.lng));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterKey]);

  return <div className="plane"><div ref={el} className="map" /></div>;
}

const LEVEL_3D = 2;
function fitKakao(maps, map, path) {
  const b = new maps.LatLngBounds();
  path.forEach((p) => b.extend(p));
  map.setBounds(b, ROUTE_PAD.top, ROUTE_PAD.right, ROUTE_PAD.bottom, ROUTE_PAD.left);
}

/* ---------------- OpenStreetMap (Leaflet) ---------------- */
const carIcon = L.divIcon({ className: 'carMarker', html: CAR_SVG, iconSize: [40, 40], iconAnchor: [20, 20] });
const destIcon = L.divIcon({ className: 'destMarker', html: DEST_SVG, iconSize: [32, 42], iconAnchor: [16, 41] });

function LeafletMap({ center, route: fullRoute, routeAhead, dest, mode3d, recenterKey, pickMode, onPick, onStatus, kakaoError }) {
  const route = mode3d ? routeAhead ?? fullRoute : fullRoute; // 주행 시점에서는 지나온 길을 지움
  const el = useRef(null);
  const map = useRef(null);
  const layers = useRef({});
  const pickRef = useRef(null);
  pickRef.current = pickMode ? onPick : null;
  const tilt = useRef(mode3d);
  tilt.current = mode3d;

  useEffect(() => {
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, zoomSnap: 0.5 }).setView([center.lat, center.lng], mode3d ? 17 : 16);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      keepBuffer: 1, // 화면 밖 타일을 적게 받아 OSM 서버 부담을 줄임
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(m);
    onStatus?.(kakaoError
      ? { tone: 'warn', text: `${kakaoError} → OpenStreetMap 사용 중` }
      : { tone: 'ok', text: 'OpenStreetMap 타일 서버' });
    let errors = 0;
    tiles.on('tileerror', () => { if (++errors === 3) onStatus?.({ tone: 'bad', text: '지도 타일을 불러오지 못했어요' }); });
    m.attributionControl.setPrefix(false);
    layers.current.car = L.marker([center.lat, center.lng], { icon: carIcon, zIndexOffset: 1000, interactive: false }).addTo(m);
    layers.current.acc = L.circle([center.lat, center.lng], { radius: 1, color: '#466cd6', weight: 1, fillOpacity: 0.08, opacity: 0, interactive: false }).addTo(m);
    m.on('click', (e) => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    map.current = m;
    return () => m.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    layers.current.car?.setLatLng([center.lat, center.lng]);
    const acc = layers.current.acc;
    acc?.setLatLng([center.lat, center.lng]).setRadius(center.accuracy || 1).setStyle({ opacity: center.accuracy > 30 ? 0.5 : 0, fillOpacity: center.accuracy > 30 ? 0.08 : 0 });
    if (!layers.current.route || tilt.current) map.current?.setView([center.lat, center.lng], map.current.getZoom());
  }, [center.lat, center.lng, center.accuracy]);

  useEffect(() => {
    const m = map.current;
    if (!route?.coords?.length) {
      layers.current.route?.forEach((l) => l.remove());
      layers.current.route = null;
      return;
    }
    if (layers.current.route) layers.current.route.forEach((l) => l.setLatLngs(route.coords));
    else layers.current.route = ROUTE_STYLE.map(([color, weight]) => L.polyline(route.coords, { color, weight, opacity: 0.95, interactive: false }).addTo(m));
    if (!tilt.current) fitLeaflet(m, layers.current.route[1]);
  }, [route]);

  useEffect(() => {
    layers.current.dest?.remove();
    layers.current.dest = dest ? L.marker([dest.lat, dest.lng], { icon: destIcon, interactive: false }).addTo(map.current) : null;
  }, [dest]);

  useEffect(() => {
    const m = map.current;
    m.dragging[mode3d ? 'disable' : 'enable']();
    const t = setTimeout(() => {
      m.invalidateSize();
      if (mode3d) m.setView([center.lat, center.lng], 17);
      else if (layers.current.route) fitLeaflet(m, layers.current.route[1]);
    }, 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode3d]);

  useEffect(() => {
    if (recenterKey) map.current.setView([center.lat, center.lng], mode3d ? 17 : 16);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterKey]);

  return <div className="plane"><div ref={el} className="map" /></div>;
}

function fitLeaflet(m, line) {
  m.fitBounds(line.getBounds(), { paddingTopLeft: [ROUTE_PAD.left, ROUTE_PAD.top], paddingBottomRight: [ROUTE_PAD.right, ROUTE_PAD.bottom] });
}
