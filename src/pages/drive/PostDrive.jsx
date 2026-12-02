import { useState } from 'react';
import { useStore } from '../../store.jsx';
import { go } from '../../router.js';
import { grade } from '../../lib/scoring.js';
import { BEHAVIOR } from '../../lib/behaviors.js';
import { levelText } from '../../lib/levels.js';
import { fmtDuration, pct } from '../../lib/format.js';
import Orbit from '../../components/Orbit.jsx';
import TimelineChart from '../../components/TimelineChart.jsx';
import Icon from '../../components/Icon.jsx';

/** 주행 후: 최종 리포트 + 개인 맞춤 민감도 업데이트 제안 */
export default function PostDrive({ record, suggestions, speaking, onClose }) {
  const { active, actions } = useStore();
  const [applied, setApplied] = useState(null);
  const g = grade(record.score);

  const apply = () => {
    const sens = { ...active.sensitivity };
    suggestions.forEach((s) => { sens[s.behavior] = s.to; });
    actions.updateProfile(active.id, { sensitivity: sens });
    setApplied(true);
  };

  const question = suggestions.length
    ? '오늘 운전 결과를 기반으로 민감도 업데이트를 진행할까요?'
    : record.events.length ? '경고 후 잘 대처하셨어요. 설정은 그대로 둘게요.' : '경고 없이 안전하게 주행했어요. 수고하셨어요!';

  return (
    <div className="modalBack" onClick={onClose}>
      <div className="postCard" role="dialog" aria-modal="true" aria-label="주행 결과" onClick={(e) => e.stopPropagation()}>
        <button className="iconBtn closeX" onClick={onClose} aria-label="닫기"><Icon name="x" size={18} /></button>
        <div className="postHero">
          {/* 주행 중 가장 높았던 단계의 색, 마무리 안내가 나오는 동안 링 회전 */}
          <Orbit level={record.maxLevel ?? 0} talking={speaking} size={52} />
          <p className="postQ">{applied ? '민감도를 업데이트했어요. 다음 주행부터 반영돼요!' : question}</p>
        </div>

        <div className="postKpis">
          <div><small>안전 점수</small><b>{record.score}</b><span className={`grade ${g.cls}`}>{g.label}</span></div>
          <div><small>주행 시간</small><b>{fmtDuration(record.durationSec)}</b></div>
          <div><small>경고 이벤트</small><b>{record.events.length}건</b></div>
          <div><small>교정률</small><b>{pct(record.correctionRate)}</b></div>
        </div>

        {suggestions.length > 0 && !applied && (
          <div className="suggest">
            <h3>민감도 업데이트 제안</h3>
            <ul>
              {suggestions.map((s) => (
                <li key={s.behavior}>
                  <b>{s.name}</b>
                  <span className="muted">{s.reason}</span>
                  <span className="arrow">{s.from} <Icon name="arrowR" size={14} /> <b>{s.to}</b></span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {record.samples.length >= 2 && (
          <div className="postChart">
            <TimelineChart samples={record.samples} episodes={record.events.map((e) => ({ startSec: e.t, endSec: e.t + e.duration, maxLevel: e.maxLevel }))} durationSec={record.durationSec} onRatio={0.7} offRatio={0.3} />
          </div>
        )}

        <Interventions data={record.interventions} />

        {record.events.length > 0 && (
          <ul className="eventList compact">
            {record.events.slice(0, 5).map((e, i) => (
              <li key={i}>
                <span className="evDot" style={{ background: BEHAVIOR[e.behavior].color }} />
                <b>{BEHAVIOR[e.behavior].name}</b>
                <span className="muted">{fmtDuration(e.t)} 시점 · {e.duration.toFixed(1)}초 · {levelText(e.maxLevel, e.behavior).name}</span>
                <span className={`chip ${e.corrected ? 'ok' : 'danger'}`}>{e.corrected ? '교정됨' : '미교정'}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="postActions">
          {suggestions.length > 0 && !applied ? (
            <>
              <button className="btn white pill" onClick={onClose}>그대로 둘게요</button>
              <button className="btn primary pill" onClick={apply}>업데이트할게요</button>
            </>
          ) : (
            <button className="btn white pill" onClick={onClose}>닫기</button>
          )}
          <button className="btn soft pill" onClick={() => go(`/dashboard/analysis?drive=${record.id}`)}>리포트 자세히 보기</button>
        </div>
        <p className="hint center">리포트는 운전자 대시보드에 누적 저장돼요.</p>
      </div>
    </div>
  );
}

/** 졸음 개입 기록: 제안 횟수 · 수락(노래/라디오/휴게소) · 거절 · 무응답 */
export function Interventions({ data }) {
  if (!data || !(data.offers || data.tips)) return null;
  const acc = data.accepted ?? {};
  const accepted = (acc.music ?? 0) + (acc.radio ?? 0) + (acc.story ?? 0) + (acc.rest ?? 0);
  return (
    <div className="coachStats">
      <h3>졸음 개입</h3>
      <div className="coachStatRow">
        <div><small>제안</small><b>{data.offers}회</b></div>
        <div><small>수락</small><b>{accepted}회</b><span>노래 {acc.music ?? 0} · 라디오 {acc.radio ?? 0} · 휴게소 {acc.rest ?? 0}</span></div>
        <div><small>거절</small><b>{data.declined}회</b></div>
        <div><small>무응답</small><b>{data.noResponse}회</b></div>
      </div>
      {data.tips > 0 && <p className="hint" style={{ margin: '6px 0 0' }}>졸음 징후 팁(간식·환기) {data.tips}번 안내했어요.</p>}
    </div>
  );
}
