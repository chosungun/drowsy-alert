import { useEffect, useRef, useState } from 'react';
import { monitor, useStore } from '../../store.jsx';
import { BEHAVIOR } from '../../lib/behaviors.js';
import Icon from '../../components/Icon.jsx';

/** 웹캠 PIP 창: 전역 video/canvas를 잠시 빌려와 표시 */
export default function PipCam({ live }) {
  const slot = useRef(null);
  const { settings } = useStore();
  const [big, setBig] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    slot.current.append(monitor.video, monitor.overlay);
    return () => document.getElementById('camHost')?.append(monitor.video, monitor.overlay);
  }, []);
  useEffect(() => { monitor.video.classList.toggle('mirror', settings.mirror); }, [settings.mirror]);

  const st = live.frameState;
  const status = !live.running ? '대기 중' : st === undefined ? '카메라 준비 중' : st === null ? '얼굴을 찾는 중' : st === 'normal' ? '정상' : BEHAVIOR[st]?.name ?? st;
  const tone = !live.running || st == null ? 'idle' : st === 'normal' ? 'ok' : 'bad';

  return (
    <div className={`pip${big ? ' big' : ''}${hidden ? ' hidden' : ''}`}>
      <div className="pipSlot" ref={slot} onClick={() => setBig((b) => !b)} title={big ? '작게 보기' : '크게 보기'} />
      {!live.running && !hidden && <div className="pipIdle"><Icon name="camera" size={22} /><span>주행을 시작하면 웹캠이 켜져요</span></div>}
      <div className="pipBar">
        <span className={`dot ${tone}`} />
        <span className="pipStatus">{status}</span>
        {live.running && <span className="pipMeta">{live.fps.toFixed(0)}fps · {live.ms.toFixed(0)}ms</span>}
        <button className="iconBtn sm" onClick={() => setHidden((h) => !h)} aria-label={hidden ? '웹캠 보이기' : '웹캠 숨기기'}>
          <Icon name={hidden ? 'eye' : 'x'} size={14} />
        </button>
      </div>
    </div>
  );
}
