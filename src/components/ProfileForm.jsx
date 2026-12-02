/** 프로필 편집 폼 조각: 내비 '프로필 수정'과 대시보드 '내비게이션 설정'에서 같이 사용 */
import { useEffect, useState } from 'react';
import { BEHAVIORS, message } from '../lib/behaviors.js';
import { koreanVoices } from '../lib/alerts.js';
import { monitor, AVATAR_COLORS } from '../store.jsx';
import { Field, RangeField, Stepper, Toggle } from './ui.jsx';
import Icon from './Icon.jsx';

export const STYLES = [['default', '기본 안내'], ['concise', '간결 안내'], ['friendly', '친근한 안내']];

export function useVoices() {
  const [voices, setVoices] = useState(koreanVoices);
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    const on = () => setVoices(koreanVoices());
    speechSynthesis.addEventListener('voiceschanged', on);
    return () => speechSynthesis.removeEventListener('voiceschanged', on);
  }, []);
  return voices;
}

export function BasicSection({ draft, set, showAvatar = true }) {
  return (
    <div className="formGrid">
      <Field label="프로필 이름">
        <input value={draft.name} maxLength={12} placeholder="예: 엄마" onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label="호출 이름" hint="안내 도우미를 부르는 이름이에요">
        <input value={draft.callName} maxLength={12} onChange={(e) => set({ callName: e.target.value })} />
      </Field>
      <Field label="리포트 이메일" hint="이메일 발송은 서버 연동 후 사용할 수 있어요">
        <input type="email" value={draft.email} placeholder="name@example.com" onChange={(e) => set({ email: e.target.value })} />
      </Field>
      {showAvatar && (
        <div className="field">
          <span className="fieldLabel">아바타</span>
          <div className="avatarPick">
            {AVATAR_COLORS.map((c) => (
              <button key={c} type="button" className={`swatch${draft.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => set({ color: c })} aria-label={`색 ${c}`} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function GuideSection({ draft, set }) {
  const voices = useVoices();
  const g = draft.guide;
  const setG = (patch) => set({ guide: { ...g, ...patch } });
  const preview = () => {
    monitor.alert.unlock();
    monitor.alert.configure({ volume: g.volume / 100, rate: g.rate, voiceURI: g.voiceURI });
    monitor.alert.speak(message(1, 'drowsy', { style: g.style, driverName: draft.name }), { force: true });
    setTimeout(() => monitor.alert.configure({ ...(monitor.profile?.guide ?? {}), volume: (monitor.profile?.guide?.volume ?? 80) / 100 }), 6000);
  };
  return (
    <div className="formGrid">
      <Field label="안내 음성 스타일">
        <select value={g.style} onChange={(e) => setG({ style: e.target.value })}>
          {STYLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </Field>
      <Field label="안내 화자" hint={voices.length ? `한국어 음성 ${voices.length}개` : '이 브라우저에 한국어 음성이 없어 기본 음성을 사용해요'}>
        <select value={g.voiceURI} onChange={(e) => setG({ voiceURI: e.target.value })}>
          <option value="">자동</option>
          {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
        </select>
      </Field>
      <RangeField label="TTS 속도" value={g.rate} min={0.7} max={1.5} step={0.1} fmt={(v) => `${v.toFixed(1)}x`} onChange={(v) => setG({ rate: v })} />
      <RangeField label="안내 음량" value={g.volume} min={0} max={100} step={5} fmt={(v) => `${v}%`} onChange={(v) => setG({ volume: v })} />
      <Toggle label="음성 안내 사용" checked={g.voiceOn} onChange={(v) => setG({ voiceOn: v })} />
      <button type="button" className="btn ghost" onClick={preview}><Icon name="mic" size={16} /> 안내 미리 듣기</button>
    </div>
  );
}

/** 중요 항목의 민감도가 낮으면 안내 */
export function lowImportant(draft) {
  return BEHAVIORS.filter((b) => b.important && draft.sensitivity[b.key] <= 4);
}

export function SafetyNotice({ draft }) {
  const low = lowImportant(draft);
  if (!low.length) return null;
  return (
    <div className="notice warn">
      <Icon name="warn" size={16} />
      {low.map((b) => b.name).join(', ')} 감지 민감도가 낮게 설정되어 있어요. 주요 위험행동은 별도의 주의가 필요합니다.
    </div>
  );
}

export function SensitivitySection({ draft, set, supported, variant = 'stepper' }) {
  const setS = (key, v) => set({ sensitivity: { ...draft.sensitivity, [key]: v } });
  return (
    <>
      <div className="sensHead">
        <b>행동별 경고 민감도</b>
        <small className="muted">1(둔감) ~ 10(민감) · 기본 6 = 최근 1.5초 중 70%</small>
      </div>
      <SafetyNotice draft={draft} />
      <div className={`sensGrid ${variant}`}>
        {BEHAVIORS.map((b) => {
          // 얼굴 랜드마크 규칙으로 감지하는 항목은 민감도 대신 alerts.js의 RULES 기준값을 씀
          const rule = supported && monitor.ruleKeys.has(b.key);
          const off = (supported && !supported.has(b.key)) || rule;
          const badge = rule ? <em className="badge">규칙 감지 · 기준값 고정</em> : off && <em className="badge">모델 미지원</em>;
          const v = draft.sensitivity[b.key] ?? 5;
          return variant === 'stepper' ? (
            <div key={b.key} className={`sensItem${off ? ' off' : ''}`}>
              <span>{b.name}{badge}</span>
              <Stepper value={v} onChange={(nv) => setS(b.key, nv)} disabled={off} warn={b.important && v <= 4} />
            </div>
          ) : (
            <div key={b.key} className={`sensItem slider${off ? ' off' : ''}`}>
              <RangeField label={<>{b.name}{badge}</>} value={v} min={1} max={10} step={1} onChange={(nv) => setS(b.key, nv)} disabled={off} />
            </div>
          );
        })}
      </div>
      <Toggle label="민감한 경고 모드 (모든 항목 +2)" checked={draft.sensitiveMode} onChange={(v) => set({ sensitiveMode: v })} />
    </>
  );
}
