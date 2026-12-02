import { useState } from 'react';
import { defaultNotifications, useStore } from '../../store.jsx';
import { RangeField, Toggle } from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import { requestPush, toast } from '../../lib/notify.js';
import { LEVELS } from '../../lib/levels.js';
import { PageHead } from './Dashboard.jsx';

const TYPES = [['weekly', '주간 리포트'], ['highRisk', '고위험 행동'], ['driveDone', '주행 완료'], ['scoreDrop', '안전 점수 하락']];
const CHANNELS = [['app', '앱 (화면 알림)', false], ['push', '푸시 (브라우저 알림)', false], ['email', '이메일', true], ['sms', 'SMS', true]];

export default function AlertSettings() {
  const { active, actions } = useStore();
  const [n, setN] = useState(() => structuredClone(active.notifications ?? defaultNotifications()));
  const dirty = JSON.stringify(n) !== JSON.stringify(active.notifications);
  const setType = (k, v) => setN((s) => ({ ...s, types: { ...s.types, [k]: v } }));
  const setCh = async (k, v) => {
    if (k === 'push' && v) {
      const p = await requestPush();
      if (p !== 'granted') { toast('브라우저에서 알림 권한을 허용해야 푸시를 받을 수 있어요', 'bad'); return; }
    }
    setN((s) => ({ ...s, channels: { ...s.channels, [k]: v } }));
  };

  const test = () => {
    if (n.channels.app) toast('🔔 테스트 알림 · Orbit 알림이 이렇게 표시돼요');
    if (n.channels.push && 'Notification' in window && Notification.permission === 'granted') new Notification('Orbit 테스트 알림', { body: '푸시 알림이 정상적으로 동작해요.' });
    if (!n.channels.app && !n.channels.push) toast('앱 또는 푸시 수신을 켜 주세요', 'bad');
  };
  const allOff = () => setN((s) => ({ ...s, types: Object.fromEntries(Object.keys(s.types).map((k) => [k, false])) }));
  const save = () => { actions.updateProfile(active.id, { notifications: n }); toast('알림 설정을 저장했어요'); };

  return (
    <>
      <PageHead title="알림 설정" desc="알림 유형과 수신 방식, 발송 주기 및 위험도 기준을 설정합니다.">
        <button className="btn outline sm" onClick={() => setN(structuredClone(active.notifications))} disabled={!dirty}>취소</button>
        <button className="btn outline sm" onClick={test}>테스트 알림</button>
        <button className="btn outline sm" onClick={allOff}>모두 끄기</button>
        <button className="btn primary sm" onClick={save} disabled={!dirty}>저장</button>
      </PageHead>
      <div className="grid2">
        <section className="card">
          <h2 className="cardTitle"><Icon name="bell" size={16} /> 알림 종류</h2>
          <div className="toggleList">
            {TYPES.map(([k, l]) => <Toggle key={k} label={l} checked={n.types[k]} onChange={(v) => setType(k, v)} />)}
          </div>
          <RangeField label="위험도 기준 (이 단계 이상만 알림)" value={n.threshold} min={1} max={3} step={1} fmt={(v) => LEVELS[v].name} onChange={(v) => setN((s) => ({ ...s, threshold: v }))} />
          <p className="hint">고위험 행동 알림은 설정한 단계 이상일 때만 보내 불필요한 경고를 줄여요.</p>
        </section>
        <section className="card">
          <h2 className="cardTitle"><Icon name="doc" size={16} /> 수신 방식</h2>
          <div className="toggleList">
            {CHANNELS.map(([k, l, server]) => (
              <Toggle key={k} label={<>{l}{server && <em className="badge">서버 연동 필요</em>}</>} checked={n.channels[k]} onChange={(v) => setCh(k, v)} />
            ))}
          </div>
          <label className="field">
            <span className="fieldLabel">발송 빈도</span>
            <select value={n.frequency} onChange={(e) => setN((s) => ({ ...s, frequency: e.target.value }))}>
              <option value="daily">매일</option>
              <option value="weekly">매주</option>
              <option value="monthly">매월</option>
            </select>
          </label>
          <div className="timeRow">
            <label className="field"><span className="fieldLabel">조용한 시간 시작</span><input type="time" value={n.quiet.start} onChange={(e) => setN((s) => ({ ...s, quiet: { ...s.quiet, start: e.target.value } }))} /></label>
            <label className="field"><span className="fieldLabel">조용한 시간 종료</span><input type="time" value={n.quiet.end} onChange={(e) => setN((s) => ({ ...s, quiet: { ...s.quiet, end: e.target.value } }))} /></label>
          </div>
          <p className="hint">조용한 시간에는 긴급하지 않은 알림을 보내지 않아요. 주행 중 고위험 경고는 항상 표시돼요. 이메일·SMS 발송은 서버가 연결되어야 동작해요.</p>
        </section>
      </div>
    </>
  );
}
