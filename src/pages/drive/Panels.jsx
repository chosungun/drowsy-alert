import { useEffect, useState } from 'react';
import { coach, monitor, music, useCoach, useMusic, useStore, profileDrives } from '../../store.jsx';
import { REST } from '../../config/alerts.js';
import { canListen } from '../../lib/listen.js';
import { kmText, nearestRestArea } from '../../lib/restArea.js';
import restAreaData from '../../data/restAreas.json';
import { go } from '../../router.js';
import { BEHAVIOR, BEHAVIORS } from '../../lib/behaviors.js';
import { grade, summarize } from '../../lib/scoring.js';
import { fmtDuration, pct } from '../../lib/format.js';
import { requestPush } from '../../lib/notify.js';
import { fmtAccuracy } from '../../lib/geo.js';
import { Panel, RangeField, Toggle } from '../../components/ui.jsx';
import { BehaviorBars } from '../../components/charts.jsx';
import Icon from '../../components/Icon.jsx';
import PlaceSearch from '../../components/PlaceSearch.jsx';
import ModelLoader from '../../components/ModelLoader.jsx';
import { useVoices } from '../../components/ProfileForm.jsx';

const sameSpot = (a, b) => Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;

/* ---------------- 목적지 관리 ---------------- */
export function DestinationsPanel({ onClose, pos, dest, setDest, onSetHere }) {
  const { active, actions } = useStore();
  const favs = active?.favorites ?? [];
  const toggleFav = (p) => {
    const exists = favs.some((f) => sameSpot(f, p));
    actions.updateProfile(active.id, { favorites: exists ? favs.filter((f) => !sameSpot(f, p)) : [...favs, { name: p.name, address: p.address, lat: p.lat, lng: p.lng }] });
  };
  const pick = (p) => { setDest(p); onClose(); };

  return (
    <Panel title="목적지 관리" icon="road" onClose={onClose}>
      {dest && (
        <div className="destNow">
          <Icon name="pin" size={18} />
          <div><small className="muted">안내 중</small><b>{dest.name}</b></div>
          <button className="btn soft sm" onClick={() => setDest(null)}>안내 종료</button>
        </div>
      )}
      <PlaceSearch near={pos} onPick={pick} onSave={toggleFav} isSaved={(p) => favs.some((f) => sameSpot(f, p))} onSetHere={(p) => { onSetHere(p); onClose(); }} autoFocus />
      <p className="hint">위치가 실제와 다르면 내 주소를 검색한 뒤 <b>현위치</b>를 눌러 지정할 수 있어요.</p>
      <h3 className="subTitle">★ 즐겨찾기</h3>
      <ul className="placeList">
        {!favs.length && <li className="muted">검색 결과의 ☆를 눌러 자주 가는 곳을 저장하세요</li>}
        {favs.map((f, i) => (
          <li key={i}>
            <div className="placeInfo"><b>{f.name}</b><small>{f.address}</small></div>
            <button className="iconBtn" onClick={() => toggleFav(f)} aria-label="삭제"><Icon name="trash" size={16} /></button>
            <button className="btn soft sm" onClick={() => pick(f)}>안내</button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ---------------- 주행 리포트 (요약) ---------------- */
export function ReportPanel({ onClose }) {
  const { active, drives, model } = useStore();
  const mine = profileDrives(drives, active?.id);
  const now = Date.now(), week = 7 * 86400_000;
  const thisWeek = mine.filter((d) => now - new Date(d.startedAt) < week);
  const lastWeek = mine.filter((d) => { const a = now - new Date(d.startedAt); return a >= week && a < 2 * week; });
  const s = summarize(thisWeek), prev = summarize(lastWeek);
  const delta = s.avgScore != null && prev.avgScore != null ? s.avgScore - prev.avgScore : null;
  const g = s.avgScore != null ? grade(s.avgScore) : null;

  return (
    <Panel title="보고서" icon="report" onClose={onClose}>
      <div className="weekCard">
        <div className="weekHead">
          <b>이번 주 운행 리포트</b>
          {delta != null && <span className={`delta ${delta >= 0 ? 'up' : 'down'}`}>{delta >= 0 ? '+' : ''}{delta}점</span>}
        </div>
        <small className="muted">최근 7일 · {s.count}회 주행</small>
        <div className="bigScore">
          <b>{s.avgScore ?? '–'}</b>
          {g && <span className={`grade ${g.cls}`}>{g.label}<small>평균 안전 점수</small></span>}
        </div>
        <div className="miniKpis">
          <div><small>운행</small><b>{fmtDuration(s.totalSec)}</b></div>
          <div><small>거리(경로)</small><b>{s.totalKm.toFixed(1)} km</b></div>
          <div><small>이벤트</small><b className="warnTxt">{s.events}건</b></div>
          <div><small>교정률</small><b className="okTxt">{pct(s.correction)}</b></div>
        </div>
      </div>
      <h3 className="subTitle"><Icon name="warn" size={15} /> 이상행동 요약</h3>
      <BehaviorBars counts={s.counts} supported={model.detector ? monitor.supported : null} compact />
      <h3 className="subTitle"><Icon name="doc" size={15} /> 최근 운행</h3>
      <ul className="recentList">
        {!mine.length && <li className="muted">아직 주행 기록이 없어요</li>}
        {mine.slice(0, 3).map((d) => (
          <li key={d.id} onClick={() => go(`/dashboard/analysis?drive=${d.id}`)}>
            <div><b>{d.destination?.name ?? '자유 주행'}</b><small>{new Date(d.startedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {fmtDuration(d.durationSec)}</small></div>
            <span className="scoreChip">{d.score}점</span>
          </li>
        ))}
      </ul>
      <button className="btn primary block" onClick={() => go('/dashboard')}><Icon name="report" size={16} /> 전체 보고서 보기</button>
    </Panel>
  );
}

/* ---------------- 연동 상태 ---------------- */
export function StatusPanel({ onClose, live, pos, geoErr, mapStatus, onPickOnMap, onSearchHere, onUseDevice }) {
  const { model, settings, actions } = useStore();
  const voices = useVoices();
  const talk = useCoach();
  const nearest = nearestRestArea(pos, restAreaData.areas);
  const [cams, setCams] = useState([]);
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  useEffect(() => {
    navigator.mediaDevices?.enumerateDevices().then((l) => setCams(l.filter((d) => d.kind === 'videoinput' && d.deviceId))).catch(() => {});
  }, [live.running]);

  const det = model.detector;
  const rows = [
    ['camera', '웹캠', live.running ? 'ok' : 'idle', live.running ? '연결됨 · 분석 중' : '주행 시작 시 연결'],
    ['eye', '감지 모델', det ? 'ok' : 'bad', det ? `${det.backend} · 지원 행동 ${monitor.supported.size}개` : '모델 없음'],
    ['pin', '위치', pos.source === 'default' ? 'warn' : pos.source === 'device' && pos.accuracy > 200 ? 'warn' : 'ok',
      pos.source === 'fake' ? '시연용 가짜 위치' : pos.source === 'manual' ? '직접 지정한 위치' : pos.source === 'device' ? `브라우저 위치 · ${fmtAccuracy(pos.accuracy)}` : geoErr ? '받지 못함 · 기본 위치(서울시청)' : '확인 중 · 기본 위치(서울시청)'],
    ['map', '지도 서버', mapStatus?.tone ?? 'idle', mapStatus?.text ?? '불러오는 중'],
    ['mic', '음성 안내', voices.length ? 'ok' : 'warn', voices.length ? `한국어 음성 ${voices.length}개` : '한국어 음성 없음'],
    ['mic', '음성 대답', !canListen() ? 'warn' : talk.voiceIn ? 'ok' : 'bad', !canListen() ? '미지원 브라우저 · 버튼으로 대답' : talk.voiceIn ? '음성 인식 사용 (인터넷 필요)' : '마이크 권한·연결 문제 · 버튼으로 대답'],
    ['bell', '푸시 알림', perm === 'granted' ? 'ok' : 'idle', { granted: '허용됨', denied: '차단됨(브라우저 설정)', default: '허용 안 됨', unsupported: '미지원' }[perm]],
    ['shield', 'WASM 멀티스레드', globalThis.crossOriginIsolated ? 'ok' : 'idle', globalThis.crossOriginIsolated ? '사용 가능' : '단일 스레드'],
  ];

  return (
    <Panel title="연동 상태" icon="link" onClose={onClose}>
      <ul className="statusList">
        {rows.map(([icon, name, tone, text]) => (
          <li key={name}>
            <i className="stIcon"><Icon name={icon} size={17} /></i>
            <span>{name}</span>
            <span className={`stVal ${tone}`}><span className={`dot ${tone}`} />{text}</span>
          </li>
        ))}
      </ul>
      {perm === 'default' && <button className="btn soft block" onClick={async () => setPerm(await requestPush())}><Icon name="bell" size={15} /> 푸시 알림 허용하기</button>}

      <h3 className="subTitle">현재 위치</h3>
      {geoErr && pos.source !== 'manual' && <div className="notice warn"><Icon name="warn" size={16} /> {geoErr}</div>}
      <p className="hint" style={{ marginTop: 0 }}>
        PC에는 GPS가 없어 브라우저가 Wi-Fi·인터넷 정보로 위치를 추정해요. 수백 m~수 km까지 틀릴 수 있으니, 다르면 직접 지정해 주세요.
      </p>
      <div className="btnRow">
        <button className="btn soft sm" onClick={onPickOnMap}><Icon name="target" size={15} /> 지도에서 지정</button>
        <button className="btn soft sm" onClick={onSearchHere}><Icon name="search" size={15} /> 주소로 지정</button>
        {pos.source === 'manual' && <button className="btn outline sm" onClick={onUseDevice}>브라우저 위치 사용</button>}
      </div>

      <h3 className="subTitle">졸음 개입 · 휴게소 안내</h3>
      <Toggle label="가짜 현재 위치 (시연용 고속도로)" checked={!!settings.fakePos} onChange={(v) => actions.updateSettings({ fakePos: v })} />
      <p className="hint" style={{ marginTop: 0 }}>
        {settings.fakePos ? `${REST.fakePosition.label}에서 출발해요. 목적지를 '안성휴게소'로 잡으면 경부고속도로로 가며 기흥휴게소를 지나요. ` : '지금 위치 기준으로 휴게소를 찾아요. '}
        {nearest ? `가장 가까운 곳: ${nearest.name} ${kmText(nearest.km)}km` : '휴게소 목록이 비어 있어요.'}
        {restAreaData.sample && ' · 휴게소 목록은 예시 데이터(src/data/restAreas.json)예요.'}
      </p>

      <h3 className="subTitle">음성 인식 결과 <em className="badge">디버그</em></h3>
      <div className="btnRow">
        <button className="btn soft sm" onClick={() => coach.testMic()} disabled={!canListen() || talk.listening || !!talk.prompt}>
          <Icon name="mic" size={15} /> {talk.listening ? `듣는 중… ${talk.partial}` : '마이크 테스트 (6초 듣기)'}
        </button>
      </div>
      {talk.heard.length ? (
        <ol className="levelLog">
          {[...talk.heard].reverse().map((h, i) => (
            <li key={i}>
              <time>{h.t}s</time>
              <b>{h.text ? `“${h.text}”` : '(못 들음)'}</b>
              <span>{h.echo ? '→ Orbit 목소리로 보고 버림' : h.intent ? `→ ${h.intent}` : h.error ? `오류: ${h.error}` : '→ 알아듣지 못함'}{h.during ? ' · 말하는 중에 들음' : ''}{h.alts?.length ? ` · 후보 ${h.alts.join(' / ')}` : ''}</span>
            </li>
          ))}
        </ol>
      ) : <p className="hint" style={{ marginTop: 0 }}>Orbit이 묻고 들은 말이 여기에 쌓여요. 처음 한 번 마이크 권한을 허용해 두면 경고 중에 권한 창이 뜨지 않아요.</p>}

      <h3 className="subTitle">경고 단계 로그 <em className="badge">디버그</em></h3>
      {live.log?.length ? (
        <ol className="levelLog">
          {[...live.log].reverse().slice(0, 30).map((e, i) => (
            <li key={i}>
              <time>{e.t.toFixed(1)}s</time>
              <b>{BEHAVIOR[e.behavior]?.name ?? e.behavior} {e.from ? `L${e.from}` : '정상'} → {e.to ? `L${e.to}` : '정상'}</b>
              <span>{e.reason}</span>
            </li>
          ))}
        </ol>
      ) : <p className="hint" style={{ marginTop: 0 }}>주행 중 단계가 바뀌면 이유(PERCLOS · 연속 눈 감음 · 화면 이탈 · 무응답)가 여기에 쌓여요. 브라우저 콘솔에도 [Orbit]으로 찍혀요.</p>}

      <h3 className="subTitle">감지 모델</h3>
      <ModelLoader />
      {det && (
        <div className="classChips">
          {Object.entries(det.names).map(([i, n]) => {
            const b = monitor.classMap[i];
            return <span key={i} className={`chip${b ? ' danger' : ''}`} title={b ? BEHAVIORS.find((x) => x.key === b).name : '정상'}>{n}</span>;
          })}
        </div>
      )}

      <h3 className="subTitle">카메라 · 감지</h3>
      <label className="field">
        <span className="fieldLabel">카메라</span>
        <select value={settings.cameraId} onChange={(e) => actions.updateSettings({ cameraId: e.target.value })} disabled={live.running}>
          <option value="">기본 카메라</option>
          {cams.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `카메라 ${i + 1}`}</option>)}
        </select>
      </label>
      <RangeField label="검출 신뢰도 (conf)" value={settings.conf} min={0.2} max={0.8} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v) => actions.updateSettings({ conf: v })} />
      <Toggle label="거울 모드" checked={settings.mirror} onChange={(v) => actions.updateSettings({ mirror: v })} />
    </Panel>
  );
}

/* ---------------- 음악 ---------------- */
export function MusicPanel({ onClose }) {
  const m = useMusic();
  return (
    <Panel title="음악" icon="music" onClose={onClose}>
      <div className="player">
        <div className="nowPlaying">
          <i className="disc"><Icon name="music" size={22} /></i>
          <div><small className="muted">{m.playing ? '재생 중' : '일시정지'}</small><b>{m.tracks[m.index] ?? '음악을 추가하세요'}</b></div>
        </div>
        <div className="playerBtns">
          <button className="iconBtn" onClick={() => music.prev()} disabled={!m.tracks.length} aria-label="이전 곡"><Icon name="prev" /></button>
          <button className="btn primary round" onClick={() => music.toggle()} disabled={!m.tracks.length} aria-label={m.playing ? '일시정지' : '재생'}>
            <Icon name={m.playing ? 'pause' : 'play'} />
          </button>
          <button className="iconBtn" onClick={() => music.next()} disabled={!m.tracks.length} aria-label="다음 곡"><Icon name="next" /></button>
        </div>
        <RangeField label="볼륨" value={m.volume} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => music.setVolume(v)} />
      </div>
      <label className="btn soft block">
        <Icon name="plus" size={15} /> 내 컴퓨터의 음악 추가
        <input type="file" accept="audio/*" multiple hidden onChange={(e) => { music.add([...e.target.files]); e.target.value = ''; }} />
      </label>
      <ul className="trackList">
        {m.tracks.map((t, i) => (
          <li key={i} className={i === m.index ? 'on' : ''} onClick={() => music.play(i)}>
            <span>{i + 1}</span>{t}
          </li>
        ))}
      </ul>
      <p className="hint">경고나 음성 안내가 나오는 동안에는 음악 소리가 자동으로 작아져요.</p>
    </Panel>
  );
}
