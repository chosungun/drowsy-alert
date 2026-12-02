import { useEffect, useState } from 'react';
import { monitor, music } from '../../store.jsx';
import { BEHAVIOR } from '../../lib/behaviors.js';
import { levelText } from '../../lib/levels.js';
import Orbit from '../../components/Orbit.jsx';
import Icon from '../../components/Icon.jsx';

/** 단계별 경고 카드 (지금은 주행 화면에서 꺼 둠 — Orbit 카드만 표시) */
export default function AlertCard({ live, onFindRest, mini = false }) {
  const [closedKey, setClosedKey] = useState('');
  const key = `${live.level}|${live.behavior}`;
  useEffect(() => { if (!live.level) setClosedKey(''); }, [live.level]);
  if (!live.level || closedKey === key) return null;

  const close = () => { monitor.quiet(); setClosedKey(key); };
  const freshen = () => {
    monitor.quiet();
    if (music.tracks.length) music.play();
    monitor.alert.speak('창문을 열어 환기하고, 신나는 음악으로 잠을 깨워 볼게요.', { force: true });
    setClosedKey(key);
  };

  // 무음 테스트 모드: 구석에 작은 한 줄 카드만
  if (mini) {
    return (
      <div className={`alertMini l${live.level}`} role="status">
        <Orbit level={live.level} talking={live.speaking} size={15} />
        <span className="miniLv">{levelText(live.level, live.behavior).short}</span>
        <span className="miniText">{BEHAVIOR[live.behavior]?.name ?? '경고'} · {levelText(live.level, live.behavior).title}</span>
        <button className="miniX" onClick={close} aria-label="닫기"><Icon name="x" size={14} /></button>
      </div>
    );
  }

  return (
    <div className={`alertCard l${live.level}`} role="alert">
      <button className="iconBtn closeX" onClick={close} aria-label="닫기"><Icon name="x" size={18} /></button>
      <Orbit level={live.level} talking={live.speaking} size={46} />
      <span className="levelTag">{levelText(live.level, live.behavior).name}</span>
      <p className="alertText">{live.text}</p>
      {live.level >= 2 && (
        <div className="alertActions">
          {live.level === 2 && live.behavior === 'drowsy' && (
            <button className="btn primary pill sm" onClick={freshen}><Icon name="music" size={15} /> 환기·음악 켜기</button>
          )}
          <button className={`btn pill sm ${live.level === 3 ? 'l3' : 'white'}`} onClick={() => { onFindRest(); close(); }}>
            <Icon name="pin" size={15} /> 가까운 쉼터 찾기
          </button>
          {live.level === 2 && <button className="btn white pill sm" onClick={close}>괜찮아요</button>}
        </div>
      )}
    </div>
  );
}
