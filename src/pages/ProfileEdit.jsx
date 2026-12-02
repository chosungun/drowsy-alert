import { useState } from 'react';
import { monitor, newProfile, useStore } from '../store.jsx';
import { go } from '../router.js';
import { Avatar, Tabs } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { BasicSection, GuideSection, SensitivitySection } from '../components/ProfileForm.jsx';
import { toast } from '../lib/notify.js';

const TABS = [['basic', '기본 정보'], ['guide', '안내 설정'], ['sens', '행동 민감도']];

export default function ProfileEdit({ id }) {
  const { profiles, actions, model } = useStore();
  const isNew = id === 'new';
  const original = profiles.find((p) => p.id === id);
  const [draft, setDraft] = useState(() => (isNew ? newProfile('', profiles.length) : original && structuredClone(original)));
  const [tab, setTab] = useState('basic');

  if (!draft) {
    return <div className="screen select"><p>프로필을 찾을 수 없어요. <a href="#/profiles">목록으로</a></p></div>;
  }
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const idx = TABS.findIndex(([k]) => k === tab);

  const save = () => {
    if (!draft.name.trim()) { setTab('basic'); toast('프로필 이름을 입력해 주세요', 'bad'); return; }
    const p = { ...draft, name: draft.name.trim(), callName: draft.callName.trim() || '오르빗' };
    if (isNew) actions.addProfile(p); else actions.updateProfile(p.id, p);
    toast('프로필을 저장했어요');
    go('/profiles');
  };
  const remove = () => {
    if (!confirm(`'${original.name}' 프로필과 주행 기록을 삭제할까요?`)) return;
    actions.deleteProfile(original.id);
    go('/profiles');
  };

  return (
    <div className="screen select">
      <div className="editCard">
        <header className="editHead">
          <Avatar profile={draft} size={58} />
          <div>
            <h1>{isNew ? '새 프로필' : '프로필 설정'}</h1>
            <div className="chips">
              <span className="chip accent">{draft.name || '이름 없음'}</span>
              <span className="chip">{draft.callName || '오르빗'}</span>
            </div>
          </div>
        </header>

        <Tabs tabs={TABS} value={tab} onChange={setTab} />

        <div className="editBody">
          {tab === 'basic' && <BasicSection draft={draft} set={set} />}
          {tab === 'guide' && <GuideSection draft={draft} set={set} />}
          {tab === 'sens' && <SensitivitySection draft={draft} set={set} supported={model.detector ? monitor.supported : null} />}
        </div>

        <footer className="editFoot">
          <button className="btn danger sm" onClick={remove} disabled={isNew || profiles.length <= 1} title={profiles.length <= 1 ? '프로필이 하나뿐이면 삭제할 수 없어요' : ''}>
            <Icon name="trash" size={15} /> 프로필 삭제
          </button>
          <span className="grow" />
          <button className="btn soft sm" onClick={() => go('/profiles')}>목록으로 돌아가기</button>
          <button className="btn outline sm" onClick={() => setTab(TABS[idx - 1][0])} disabled={idx === 0}>이전</button>
          <button className="btn outline sm" onClick={() => setTab(TABS[idx + 1][0])} disabled={idx === TABS.length - 1}>다음</button>
          <button className="btn primary sm" onClick={save}>프로필 저장</button>
        </footer>
      </div>
    </div>
  );
}
