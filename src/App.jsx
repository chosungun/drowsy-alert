import { useEffect, useRef, useState } from 'react';
import { monitor, useLive, useStore } from './store.jsx';
import { useRoute } from './router.js';
import ProfileSelect from './pages/ProfileSelect.jsx';
import ProfileEdit from './pages/ProfileEdit.jsx';
import Drive from './pages/drive/Drive.jsx';
import Dashboard from './pages/dashboard/Dashboard.jsx';

function Toasts() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const on = (e) => {
      const t = e.detail;
      setItems((s) => [...s.slice(-2), t]);
      setTimeout(() => setItems((s) => s.filter((x) => x.id !== t.id)), 4000);
    };
    window.addEventListener('pompom-toast', on);
    return () => window.removeEventListener('pompom-toast', on);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>)}
    </div>
  );
}

export default function App() {
  const { path, query } = useRoute();
  const live = useLive();
  const { settings } = useStore();
  const hostRef = useRef(null);

  // 웹캠 video/canvas는 항상 여기 있다가, 주행 화면의 PIP 창으로 옮겨 감 (화면을 옮겨도 감지 유지)
  // 자식(주행 화면 PIP)의 effect가 먼저 실행되므로, 이미 PIP에 붙어 있으면 가져오지 않음
  useEffect(() => {
    if (!monitor.video.isConnected) hostRef.current.append(monitor.video, monitor.overlay);
  }, []);

  // 처음 들어오면 '누가 운전하나요?' 프로필 선택 (#/, #/profiles) → 프로필을 누르면 #/drive
  let page;
  if (path.startsWith('/dashboard')) page = <Dashboard path={path} query={query} />;
  else if (path.startsWith('/profile/')) page = <ProfileEdit key={path} id={path.split('/')[2]} />;
  else if (path === '/drive') page = <Drive />;
  else page = <ProfileSelect />; // '/', '/profiles'

  return (
    <>
      {/* 무음 테스트 모드에서는 화면 테두리 깜빡임도 끔 */}
      <div className={`alarmFx${live.level && !settings.silent ? ` l${live.level}` : ''}`} aria-hidden="true" />
      <div id="camHost" ref={hostRef} className="camHost" aria-hidden="true" />
      {page}
      {live.running && page.type !== Drive && (
        <a className={`driveFloat${live.level ? ` l${live.level}` : ''}`} href="#/drive">● 주행 중 · 내비로 돌아가기</a>
      )}
      <Toasts />
    </>
  );
}
