import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { coach, monitor, useCoach, useLive, useStore } from '../../store.jsx';
import { go } from '../../router.js';
import { DEFAULT_POS, fmtAccuracy, getRoute, getWeather, reverseGeocode, watchLocation } from '../../lib/geo.js';
import { COACH, REST } from '../../config/alerts.js';
import { suggestUpdates } from '../../lib/scoring.js';
import { notify, toast } from '../../lib/notify.js';
import { fmtClock } from '../../lib/format.js';
import { josa } from '../../lib/josa.js';
import Icon from '../../components/Icon.jsx';
import Orbit from '../../components/Orbit.jsx';
import { IDLE, RESPOND_HINT, levelText } from '../../lib/levels.js';
import ModelLoader from '../../components/ModelLoader.jsx';
import MapView from './MapView.jsx';
import { headingAlongRoute } from '../../lib/heading.js';
import { SIM_KMH, cumulative, nextManeuver, pointAt, sliceFrom } from '../../lib/simulate.js';
import PipCam from './PipCam.jsx';
import CoachCard from './CoachCard.jsx';
import PostDrive from './PostDrive.jsx';
import { DestinationsPanel, MusicPanel, ReportPanel, StatusPanel } from './Panels.jsx';

const RAIL = [
  ['dest', 'road', '목적지 관리'],
  ['report', 'report', '주행 리포트'],
  ['status', 'link', '연동 상태'],
  ['music', 'music', '음악'],
];
const AHEAD_LEAD_M = 2;
const TURN_ICON = { left: 'turnL', 'slight left': 'turnL', 'sharp left': 'turnL', right: 'turnR', 'slight right': 'turnR', 'sharp right': 'turnR' };

const km = (a, b) => {
  const R = 6371, dLat = ((b.lat - a.lat) * Math.PI) / 180, dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const timeKo = (d) => d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });

export default function Drive() {
  const { active, model, settings, actions } = useStore();
  const live = useLive();
  const talk = useCoach();
  const [devicePos, setDevicePos] = useState(null);
  const [geoErr, setGeoErr] = useState('');
  const [pickMode, setPickMode] = useState(false);
  // 우선순위: 시연용 가짜 위치 > 직접 지정 > 브라우저 위치 > 기본 위치(서울시청)
  const pos = settings.fakePos ? { lat: REST.fakePosition.lat, lng: REST.fakePosition.lng, source: 'fake', accuracy: null }
    : settings.manualPos ? { ...settings.manualPos, source: 'manual', accuracy: null } : devicePos ?? DEFAULT_POS;
  const [addr, setAddr] = useState('');
  const [weather, setWeather] = useState(null);
  const [dest, setDest] = useState(() => JSON.parse(sessionStorage.getItem('pompom-dest') || 'null'));
  const [route, setRoute] = useState(null);
  const [panel, setPanel] = useState(null);
  const [mode3d, setMode3d] = useState(active?.mapMode === '3d');
  const [recenter, setRecenter] = useState(0);
  const [mapStatus, setMapStatus] = useState(null);
  const [post, setPost] = useState(null);
  const [now, setNow] = useState(new Date());
  const prevLevel = useRef(0);

  useEffect(() => { if (!active) go('/profiles'); }, [active]);

  // 위치: 계속 받으면서 더 정확해지면 갱신 (직접 지정했으면 받지 않음)
  useEffect(() => {
    if (settings.manualPos || settings.fakePos) return;
    setGeoErr('');
    return watchLocation((p) => { setDevicePos(p); setGeoErr(''); }, setGeoErr);
  }, [settings.manualPos, settings.fakePos]);
  useEffect(() => { setRecenter((n) => n + 1); }, [settings.fakePos]); // 가짜 위치를 켜고 끄면 지도도 그리로

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);

  // 날씨: 약 1km 이상 바뀔 때만 다시 조회 (공용 서버 요청 최소화)
  const geoKey = `${pos.lat.toFixed(3)},${pos.lng.toFixed(3)}`;
  const weatherKey = `${pos.lat.toFixed(2)},${pos.lng.toFixed(2)}`;
  useEffect(() => {
    let alive = true;
    getWeather(pos).then((w) => alive && setWeather(w)).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weatherKey]);

  // 목적지 → 경로 (출발지가 약 100m 이상 바뀌었을 때만 재탐색)
  //   주행 중에 목적지가 바뀌면(휴게소로 경로 변경) 지금 차 위치에서 다시 찾음
  const carRef = useRef(null);
  useEffect(() => {
    sessionStorage.setItem('pompom-dest', JSON.stringify(dest));
    if (!dest) { setRoute(null); return; }
    let alive = true;
    const from = monitor.state.running && carRef.current ? carRef.current : pos;
    getRoute(from, dest)
      .then((r) => alive && setRoute(r))
      .catch(() => alive && setRoute({ coords: [[from.lat, from.lng], [dest.lat, dest.lng]], distanceKm: km(from, dest), durationMin: (km(from, dest) / 40) * 60, next: null }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dest, geoKey]);

  /* ---------- 시연용 가상 주행 ----------
   * 주행 중이고 경로가 있으면 경로를 따라 SIM_KMH로 앞으로 이동한 위치를 차 위치로 보여 줌.
   * (실제 위치 pos는 그대로 두므로 경로를 다시 찾지 않음) */
  const cum = useMemo(() => (route?.coords?.length > 1 ? cumulative(route.coords) : null), [route]);
  const [simM, setSimM] = useState(0);
  const simulating = live.running && !!cum;
  useEffect(() => { setSimM(0); }, [route]); // 새 경로는 처음부터 (경로 변경 시 지금 차 위치가 새 출발점)
  useEffect(() => {
    if (!simulating) { setSimM(0); return; }
    const total = cum[cum.length - 1];
    let last = performance.now();
    const t = setInterval(() => {
      const nowT = performance.now();
      const step = (SIM_KMH / 3.6) * ((nowT - last) / 1000); // 업데이트 함수는 나중에 실행되므로 이동 거리를 미리 계산
      last = nowT;
      setSimM((m) => Math.min(total, m + step));
    }, 80);
    return () => clearInterval(t);
  }, [simulating, cum]);
  const arrived = simulating && simM >= cum[cum.length - 1];
  useEffect(() => { if (arrived) toast(`${dest?.name ?? '목적지'}에 도착했어요 (시연 주행)`); }, [arrived, dest]);
  const here = simulating ? pointAt(route.coords, cum, simM) : pos;
  // 휴게소 안내의 기준 위치 = 지금 차 위치 (시연 주행 중이면 경로 위를 움직이는 차)
  const hereRef = useRef(here);
  hereRef.current = here;
  carRef.current = simulating ? here : null;
  useEffect(() => {
    coach.getPosition = () => hereRef.current;
    // 졸음 개입에서 휴게소를 고르면 앱 내비 목적지를 그 휴게소로
    coach.setDestination = (a) => setDest({ name: a.name, address: [a.road, a.dir].filter(Boolean).join(' '), lat: a.lat, lng: a.lng });
    return () => { coach.setDestination = null; };
  }, []);
  // 주행 시점 지도에는 앞으로 갈 길만 — 차가 움직일 때마다(0.08초) 잘라서 지나온 길이 꼬리처럼 남지 않게.
  // 차 아이콘 바로 밑(AHEAD_LEAD_M 앞)에서 시작 → 둥근 선 끝도 아이콘 아래에 숨음
  const routeAhead = useMemo(() => (simulating ? { ...route, coords: sliceFrom(route.coords, cum, Math.min(cum[cum.length - 1], simM + AHEAD_LEAD_M)) } : route),
    [simulating, route, cum, simM]);

  // 주소: 약 100m 이상 바뀔 때만 다시 조회 (가상 주행 중에는 차 위치 기준)
  const addrKey = `${here.lat.toFixed(3)},${here.lng.toFixed(3)}`;
  useEffect(() => {
    let alive = true;
    setAddr('');
    reverseGeocode(here).then((a) => alive && setAddr(a)).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addrKey]);

  const setManualPos = (p, label) => {
    actions.updateSettings({ manualPos: p ? { lat: p.lat, lng: p.lng } : null });
    setPickMode(false);
    setRecenter((n) => n + 1);
    toast(p ? `${josa(label ?? '선택한 곳', '을/를')} 현재 위치로 지정했어요` : '브라우저 위치를 다시 사용할게요');
  };

  const start = useCallback(async () => {
    if (!dest) { // 목적지 없이는 주행(시연 주행)을 시작하지 않음
      toast('어디로 갈지 먼저 골라 주세요');
      setPanel('dest');
      return;
    }
    const ok = await monitor.start({
      cameraId: settings.cameraId,
      destination: { name: dest.name, address: dest.address, distanceKm: route?.distanceKm ?? null },
    });
    if (ok) {
      setMode3d(true); // 주행 시작 → 차 시점으로 확대·고정
      monitor.alert.chime();
      setTimeout(() => monitor.alert.speak(`${active.name}님, 주행을 시작합니다. 안전 운전 도와드릴게요.`), 400);
    } else if (monitor.state.error) toast(monitor.state.error, 'bad');
  }, [settings.cameraId, dest, route, active]);

  const stop = () => {
    const rec = monitor.stop();
    if (!rec) return;
    rec.interventions = coach.finish(); // 졸음 개입 기록 (제안·수락·거절·무응답)
    setMode3d(active?.mapMode === '3d'); // 주행 끝 → 원래 지도 보기로
    actions.addDrive(rec);
    const suggestions = suggestUpdates(active, rec, monitor.ruleKeys);
    setPost({ record: rec, suggestions });
    monitor.alert.speak(
      suggestions.length ? '주행을 마쳤어요. 오늘 운전 결과를 기반으로 민감도 업데이트를 진행할까요?' : '주행을 마쳤어요. 수고하셨어요.',
      { force: true },
    );
    notify(active, 'driveDone', '주행 완료', `안전 점수 ${rec.score}점 · 이벤트 ${rec.events.length}건`);
  };

  // 위험 단계가 올라가면 (설정에 따라) 알림
  useEffect(() => {
    // 무음 모드에서는 OS 알림(알림음이 날 수 있음)도 보내지 않음
    if (live.level > prevLevel.current && live.level > 0 && !settings.silent) notify(active, 'highRisk', '위험 행동 감지', live.text, { level: live.level, urgent: true, inApp: false }); // 화면에는 경고 카드가 이미 떠 있으므로 푸시만
    prevLevel.current = live.level;
  }, [live.level, live.text, active, settings.silent]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setPanel(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openRail = (k) => setPanel((p) => (p === k ? null : k));

  if (!active) return null;
  // 남은 거리·시간·다음 안내 (가상 주행 중에는 간 거리만큼 줄어듦)
  const remainKm = route ? Math.max(0, route.distanceKm - simM / 1000) : 0;
  const eta = route ? new Date(now.getTime() + route.durationMin * (route.distanceKm ? remainKm / route.distanceKm : 1) * 60_000) : null;
  const next = route?.maneuvers ? nextManeuver(route.maneuvers, simM) : route?.next;
  // 가야 할 길이 화면 위로 곧게 서도록 하는 각도 (경로가 없으면 북쪽이 위)
  const heading = headingAlongRoute(here, route?.coords) ?? 0;
  // 차 화살표는 파란 선이 화살표 아이콘 밖으로 나오는 지점(약 15m 앞)을 가리킴 → 보이는 파란 선과 방향이 일치
  const carHeading = headingAlongRoute(here, route?.coords, 15) ?? heading;

  return (
    <div className={`drive${live.level ? ` risk${live.level}` : ''}`}>
      <MapView center={here} route={route} routeAhead={routeAhead} dest={dest} mode3d={mode3d} heading={heading} carHeading={carHeading} recenterKey={recenter} onStatus={setMapStatus} pickMode={pickMode} onPick={(p) => setManualPos(p, '선택한 곳')} />
      {pickMode && (
        <div className="pickBanner">
          <Icon name="target" size={18} /> 지도를 클릭해 현재 위치를 지정하세요
          <button className="btn white sm" onClick={() => setPickMode(false)}>취소</button>
        </div>
      )}
      <div className="mapTint" aria-hidden="true" />

      {/* 상단 좌측: 다음 안내 */}
      {next && (
        <div className="turnCard">
          <Icon name={TURN_ICON[next.modifier] ?? 'up'} size={34} stroke={2.4} />
          <div>
            <b>{next.distanceM >= 1000 ? `${(next.distanceM / 1000).toFixed(1)}km` : `${next.distanceM}m`}</b>
            <span>{next.turn}{next.road ? ` · ${next.road}` : ''}</span>
          </div>
        </div>
      )}

      {/* 모델 없음 안내 */}
      {!model.detector && (
        <div className="modelBanner">
          <Icon name="warn" size={18} /> 감지 모델이 있어야 주행을 시작할 수 있어요.
          <ModelLoader compact />
        </div>
      )}

      {/* 상단 우측 Orbit: 구 색 = 운전자 상태, 링 = 음성 안내 중에만 회전 (단계 문구는 lib/levels.js) */}
      <button
        className={`orbitCard${live.running ? ` l${live.level}` : ' idle'}`}
        onClick={() => (talk.prompt ? coach.answer('no') : live.level ? monitor.quiet() : monitor.alert.speak(`안녕하세요 ${active.name}님, ${josa(active.callName, '이에요/예요')}. 안전 운전 도와드릴게요.`, { force: true }))}
        aria-label={live.level ? `${levelText(live.level, live.behavior).name} — 누르면 음성 안내 멈춤` : `${active.callName}에게 말 걸기`}
      >
        <Orbit level={live.level} talking={live.speaking} idle={!live.running} size={56} />
        <span className="orbitName">{live.running ? levelText(live.level, live.behavior).name : IDLE.name}</span>
        <p className="orbitCap" aria-live="polite">{live.running ? levelText(live.level, live.behavior).caption : IDLE.caption}</p>
        {talk.listening ? <span className="orbitHint listen"><span className="micDot" />{COACH.listeningLabel}</span>
          : live.awaitingResponse && !talk.prompt && <span className="orbitHint">{RESPOND_HINT}</span>}
      </button>
      <CoachCard />

      {/* 우측 레일 */}
      <nav className="rail" aria-label="메뉴">
        {RAIL.map(([k, icon, label]) => (
          <button key={k} className={panel === k ? 'on' : ''} onClick={() => openRail(k)} title={label} aria-label={label}>
            <Icon name={icon} size={22} />
          </button>
        ))}
        <span className="railSep" />
        <button onClick={() => go('/profiles')} title="프로필 선택" aria-label="프로필 선택"><Icon name="logout" size={20} /></button>
      </nav>

      {/* 좌측 지도 도구 */}
      <div className="mapTools">
        <button onClick={() => setMode3d((v) => !v)} title="2D/3D 전환" className="modeBtn">{mode3d ? '3D' : '2D'}</button>
        <button onClick={() => setRecenter((n) => n + 1)} title="현재 위치" aria-label="현재 위치"><Icon name="target" size={20} /></button>
        <button className={settings.silent ? 'silentOn' : ''} onClick={() => actions.updateSettings({ silent: !settings.silent })}
          title={settings.silent ? '무음 테스트 모드 켜짐 (소리 없음, 경고는 작게)' : '소리 켜짐'} aria-label={settings.silent ? '무음 모드 끄기' : '무음 모드 켜기'}>
          <Icon name={settings.silent ? 'mute' : 'sound'} size={20} />
        </button>
      </div>

      <PipCam live={live} />

      {/* 하단 중앙: 검색 + 시작/종료 */}
      <div className="driveDock">
        <button className="searchPill" onClick={() => setPanel('dest')}>
          <Icon name="search" size={18} />
          <span>{dest ? dest.name : '어디로 갈까요?'}</span>
        </button>
        {live.running ? (
          <button className="btn primary pill" onClick={stop}><Icon name="pause" size={16} /> 주행 종료</button>
        ) : (
          <button className="btn primary pill" onClick={start} disabled={!model.detector} title={dest ? '' : '목적지를 먼저 골라 주세요'}><Icon name="play" size={16} /> 주행 시작</button>
        )}
      </div>

      {/* 하단 상태바 */}
      <footer className="statusBar">
        <span><Icon name="clock" size={15} /> {timeKo(now)}{live.running && <b className="driveTime"> · 주행 {fmtClock(live.elapsed)}</b>}</span>
        <button className="addr" onClick={() => setPanel('status')} title="위치 설정">
          <Icon name="pin" size={15} />
          {simulating ? addr || '주소 확인 중…' : pos.source === 'default' ? `${geoErr ? '위치를 받지 못해' : '위치 확인 중 ·'} 기본 위치(서울시청) 표시 중` : addr || '주소 확인 중…'}
          {pos.source === 'device' && pos.accuracy > 200 && <em className="accWarn">{fmtAccuracy(pos.accuracy)}</em>}
          {pos.source === 'manual' && <em className="accNote">직접 지정</em>}
          {pos.source === 'fake' && <em className="accNote">시연용 가짜 위치</em>}
        </button>
        {simulating && <em className="simBadge">시연 주행 {SIM_KMH}km/h</em>}
        {route && <span><Icon name="car" size={15} /> {arrived ? '도착' : `${timeKo(eta)} 도착 · ${remainKm.toFixed(1)}km`}</span>}
        <span>{weather ? `${weather.icon} ${weather.label} ${weather.temp}°` : '날씨 –'}</span>
        <span className="who">{active.name}</span>
      </footer>

      {panel === 'dest' && <DestinationsPanel onClose={() => setPanel(null)} pos={pos} dest={dest} setDest={setDest} onSetHere={(p) => setManualPos(p, p.name)} />}
      {panel === 'report' && <ReportPanel onClose={() => setPanel(null)} />}
      {panel === 'status' && <StatusPanel
          onClose={() => setPanel(null)} live={live} pos={pos} geoErr={geoErr} mapStatus={mapStatus}
          onPickOnMap={() => { setPanel(null); setPickMode(true); }}
          onSearchHere={() => setPanel('dest')}
          onUseDevice={() => setManualPos(null)}
        />}
      {panel === 'music' && <MusicPanel onClose={() => setPanel(null)} />}

      {post && <PostDrive record={post.record} suggestions={post.suggestions} speaking={live.speaking} onClose={() => setPost(null)} />}
    </div>
  );
}
