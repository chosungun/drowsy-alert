import { useStore } from '../../store.jsx';
import { go } from '../../router.js';
import Icon from '../../components/Icon.jsx';
import Orbit from '../../components/Orbit.jsx';
import Overview from './Overview.jsx';
import Analysis from './Analysis.jsx';
import NavSettings from './NavSettings.jsx';
import AlertSettings from './AlertSettings.jsx';

const NAV = [
  ['대시보드', [['/dashboard', 'chart', '개요'], ['/dashboard/analysis', 'doc', '분석']]],
  ['설정', [['/dashboard/settings', 'gear', '내비게이션 설정'], ['/dashboard/alerts', 'bell', '알림']]],
];

export default function Dashboard({ path, query }) {
  const { profiles, active, actions } = useStore();
  let page;
  if (path === '/dashboard/analysis') page = <Analysis query={query} />;
  else if (path === '/dashboard/settings') page = <NavSettings key={active?.id} />;
  else if (path === '/dashboard/alerts') page = <AlertSettings key={active?.id} />;
  else page = <Overview />;

  return (
    <div className="dash">
      <aside className="side">
        <div className="brand">
          <Orbit size={26} />
          <div><b>Orbit</b><small>운전자 대시보드</small></div>
        </div>
        {NAV.map(([group, items]) => (
          <div key={group} className="navGroup">
            <small>{group}</small>
            {items.map(([to, icon, label]) => (
              <a key={to} href={`#${to}`} className={path === to ? 'on' : ''}><Icon name={icon} size={17} />{label}</a>
            ))}
          </div>
        ))}
        <span className="grow" />
        <button className="btn primary pill block driveGo" onClick={() => go('/drive')}><Icon name="play" size={16} /> 주행하러 가기</button>
        <div className="sideFoot">
          <Icon name="car" size={17} />
          <select value={active?.id} onChange={(e) => actions.setActive(e.target.value)} aria-label="프로필 선택">
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </aside>
      <main className="dashMain">{page}</main>
    </div>
  );
}

export function PageHead({ title, desc, children }) {
  return (
    <header className="pageHead">
      <div><h1>{title}</h1>{desc && <p>{desc}</p>}</div>
      <div className="pageActions">{children}</div>
    </header>
  );
}
