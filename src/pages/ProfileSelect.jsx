import { useState } from 'react';
import { monitor, useStore } from '../store.jsx';
import { go } from '../router.js';
import { Avatar } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Orbit from '../components/Orbit.jsx';
import ModelLoader from '../components/ModelLoader.jsx';

const MAX_PROFILES = 6;

/**
 * 바닥 격자 (원근): 지평선 y=0, 화면 아래 y=H. 바닥에서 z만큼 떨어진 가로선은 y = F/z,
 * 세로선은 아래 가장자리(z=1)에서 지평선 가운데로 모임. 칸 크기 CELL (z=1 기준 화면 px = F×CELL)
 */
const FLOOR = (() => {
  const W = 1200, H = 420, F = H, CELL = 0.15, cx = W / 2;
  let d = '';
  for (let z = 1; z < 16; z += CELL) d += `M0 ${(F / z).toFixed(2)}H${W}`;
  const reach = (cx / F) * 6; // 지평선 근처는 선이 뭉쳐 보여서 적당히만
  for (let x = -reach; x <= reach + 1e-9; x += CELL) d += `M${(cx + F * x).toFixed(1)} ${H}L${cx} 0`;
  return { d, W, H };
})();

function Floor() {
  return (
    <svg className="whoFloor" viewBox={`0 0 ${FLOOR.W} ${FLOOR.H}`} preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      <path d={FLOOR.d} fill="none" stroke="rgba(27, 37, 89, .3)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/**
 * 첫 화면: 누가 운전하나요? (넷플릭스 프로필 선택처럼)
 *   프로필을 누르면 주행 화면으로 (주행은 '주행 시작'을 눌러야 시작)
 *   '프로필 관리'를 누르면 연필 표시 → 누르면 프로필 수정
 */
export default function ProfileSelect() {
  const { profiles, active, actions } = useStore();
  const [manage, setManage] = useState(false);

  const pick = (p) => {
    if (manage) return go(`/profile/${p.id}`);
    actions.setActive(p.id);
    monitor.alert.unlock(); // 사용자 클릭 안에서 소리 허용
    go('/drive');
  };

  return (
    <div className={`screen who${manage ? ' manage' : ''}`}>
      <Floor />
      <header className="whoTop">
        <span className="whoBrand"><Orbit size={17} /> Orbit</span>
        <a className="whoLink" href="#/dashboard"><Icon name="chart" size={16} /> 웹 대시보드</a>
      </header>

      <main className="whoMain">
        <h1>{manage ? '프로필 관리' : '누가 운전하나요?'}</h1>
        <p className="whoSub">{manage ? '수정할 프로필을 골라 주세요' : '프로필을 고르면 주행 화면으로 가요'}</p>

        <ul className="whoGrid" aria-label="운전자 프로필">
          {profiles.map((p, i) => (
            <li key={p.id} style={{ '--i': i }}>
              <button className="pTile" onClick={() => pick(p)} aria-label={manage ? `${p.name} 프로필 수정` : `${p.name} 프로필로 들어가기`}>
                <span className="pTileOrb">
                  <Avatar profile={p} size={null} ring />
                  {manage && <span className="pEdit"><Icon name="edit" size={22} /></span>}
                </span>
                <span className="pName">{p.name}</span>
                {!manage && p.id === active?.id && profiles.length > 1 && <span className="pLast">지난번 운전</span>}
              </button>
            </li>
          ))}
          {profiles.length < MAX_PROFILES && (
            <li style={{ '--i': profiles.length }}>
              <button className="pTile add" onClick={() => go('/profile/new')} aria-label="프로필 추가">
                <span className="pTileOrb"><span className="pAdd"><Icon name="plus" size={34} /></span></span>
                <span className="pName">프로필 추가</span>
              </button>
            </li>
          )}
        </ul>

        <button className={`btn pill whoManage${manage ? ' primary' : ' white'}`} onClick={() => setManage((v) => !v)}>
          {manage ? '완료' : <><Icon name="edit" size={15} /> 프로필 관리</>}
        </button>
      </main>

      <footer className="whoFoot">
        <ModelLoader compact />
        <p className="privacy">🔒 웹캠 영상은 이 브라우저 안에서만 분석되고 어디에도 전송·저장되지 않아요.</p>
      </footer>
    </div>
  );
}
