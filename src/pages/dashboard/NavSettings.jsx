import { useState } from 'react';
import { monitor, newProfile, useStore } from '../../store.jsx';
import { Field, RangeField, Tabs, Toggle } from '../../components/ui.jsx';
import { STYLES, SensitivitySection, useVoices } from '../../components/ProfileForm.jsx';
import PlaceSearch from '../../components/PlaceSearch.jsx';
import Icon from '../../components/Icon.jsx';
import { toast } from '../../lib/notify.js';
import { DEFAULT_POS } from '../../lib/geo.js';
import { PageHead } from './Dashboard.jsx';

const sameSpot = (a, b) => Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;

export default function NavSettings() {
  const { active, actions, model } = useStore();
  const [draft, setDraft] = useState(() => structuredClone(active));
  const [tab, setTab] = useState('basic');
  const voices = useVoices();
  if (!draft) return null;
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const g = draft.guide;
  const setG = (patch) => set({ guide: { ...g, ...patch } });
  const dirty = JSON.stringify(draft) !== JSON.stringify(active);

  const save = () => { actions.updateProfile(active.id, draft); toast('설정을 저장했어요'); };
  const reset = () => {
    const d = newProfile(draft.name);
    setDraft({ ...draft, guide: d.guide, sensitivity: d.sensitivity, sensitiveMode: false, mapMode: '2d' });
  };
  const favs = draft.favorites;
  const toggleFav = (p) => set({ favorites: favs.some((f) => sameSpot(f, p)) ? favs.filter((f) => !sameSpot(f, p)) : [...favs, { name: p.name, address: p.address, lat: p.lat, lng: p.lng }] });

  return (
    <>
      <PageHead title="내비게이션 설정" desc="운전자별 프로필, 안내 환경, 행동 민감도와 즐겨찾기를 설정합니다.">
        <button className="btn outline sm" onClick={() => setDraft(structuredClone(active))} disabled={!dirty}>취소</button>
        <button className="btn outline sm" onClick={reset}>초기화</button>
        <button className="btn primary sm" onClick={save} disabled={!dirty}>설정 저장</button>
      </PageHead>
      <Tabs tabs={[['basic', '기본 설정'], ['fav', '즐겨찾기 장소']]} value={tab} onChange={setTab} />

      {tab === 'basic' ? (
        <div className="grid2">
          <section className="card">
            <h2 className="cardTitle"><Icon name="mic" size={16} /> 프로필과 안내</h2>
            <div className="formGrid">
              <Field label="프로필 이름"><input value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Field>
              <Field label="호출 이름"><input value={draft.callName} onChange={(e) => set({ callName: e.target.value })} /></Field>
              <Field label="리포트 이메일"><input type="email" value={draft.email} onChange={(e) => set({ email: e.target.value })} placeholder="name@example.com" /></Field>
              <Field label="안내 음성 스타일">
                <select value={g.style} onChange={(e) => setG({ style: e.target.value })}>{STYLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              </Field>
              <Field label="안내 화자">
                <select value={g.voiceURI} onChange={(e) => setG({ voiceURI: e.target.value })}>
                  <option value="">자동</option>
                  {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
                </select>
              </Field>
              <Toggle label="음성 안내 사용" checked={g.voiceOn} onChange={(v) => setG({ voiceOn: v })} />
              <RangeField label="안내 음량" value={g.volume} min={0} max={100} step={5} fmt={(v) => `${v}%`} onChange={(v) => setG({ volume: v })} />
              <RangeField label="TTS 속도" value={g.rate} min={0.7} max={1.5} step={0.1} fmt={(v) => `${v.toFixed(1)}x`} onChange={(v) => setG({ rate: v })} />
            </div>
            <div className="segRow">
              <button className={`seg${draft.mapMode === '2d' ? ' on' : ''}`} onClick={() => set({ mapMode: '2d' })}>2D 지도 기본값 {draft.mapMode === '2d' && <Icon name="check" size={14} />}</button>
              <button className={`seg${draft.mapMode === '3d' ? ' on' : ''}`} onClick={() => set({ mapMode: '3d' })}>3D 지도 기본값 {draft.mapMode === '3d' && <Icon name="check" size={14} />}</button>
              <button className={`seg${draft.sensitiveMode ? ' on' : ''}`} onClick={() => set({ sensitiveMode: !draft.sensitiveMode })}>민감한 경고 모드 {draft.sensitiveMode && <Icon name="check" size={14} />}</button>
            </div>
          </section>
          <section className="card">
            <h2 className="cardTitle"><Icon name="gear" size={16} /> 행동별 민감도</h2>
            <SensitivitySection draft={draft} set={set} supported={model.detector ? monitor.supported : null} variant="slider" />
          </section>
        </div>
      ) : (
        <div className="grid2">
          <section className="card">
            <h2 className="cardTitle"><Icon name="search" size={16} /> 장소 검색</h2>
            <PlaceSearch near={DEFAULT_POS} onSave={toggleFav} isSaved={(p) => favs.some((f) => sameSpot(f, p))} />
          </section>
          <section className="card">
            <h2 className="cardTitle"><Icon name="star" size={16} /> 즐겨찾기 ({favs.length})</h2>
            <ul className="placeList">
              {!favs.length && <li className="muted">검색 결과의 ☆를 눌러 추가하세요</li>}
              {favs.map((f, i) => (
                <li key={i}>
                  <div className="placeInfo"><b>{f.name}</b><small>{f.address}</small></div>
                  <button className="iconBtn" onClick={() => toggleFav(f)} aria-label="삭제"><Icon name="trash" size={16} /></button>
                </li>
              ))}
            </ul>
            {dirty && <p className="hint">변경 사항을 반영하려면 ‘설정 저장’을 눌러 주세요.</p>}
          </section>
        </div>
      )}
    </>
  );
}
