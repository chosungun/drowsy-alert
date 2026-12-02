import { useState } from 'react';
import { monitor, profileDrives, useStore } from '../../store.jsx';
import { go } from '../../router.js';
import { BEHAVIOR, BEHAVIORS } from '../../lib/behaviors.js';
import { levelText } from '../../lib/levels.js';
import { dailyScores, summarize } from '../../lib/scoring.js';
import { fmtClock, fmtDuration, pct } from '../../lib/format.js';
import { Empty, Kpi } from '../../components/ui.jsx';
import { Donut, LineChart } from '../../components/charts.jsx';
import Icon from '../../components/Icon.jsx';
import { PageHead } from './Dashboard.jsx';

const PERIODS = [['7', '최근 7일'], ['30', '최근 30일'], ['all', '전체']];
const DAY = ['일', '월', '화', '수', '목', '금', '토'];

export function SampleBar() {
  const { drives, active, actions } = useStore();
  const hasSample = drives.some((d) => d.sample);
  const mine = profileDrives(drives, active?.id);
  if (hasSample) return <div className="notice info"><Icon name="warn" size={16} /> 샘플 데이터가 포함되어 있어요. <button className="linkBtn" onClick={actions.removeSampleDrives}>샘플 지우기</button></div>;
  if (!mine.length) return (
    <div className="notice info">
      <Icon name="doc" size={16} /> 아직 주행 기록이 없어요. 내비게이션에서 주행하면 여기에 쌓여요.
      <button className="linkBtn" onClick={() => actions.addSampleDrives(active.id)}>샘플 데이터 넣어 보기</button>
    </div>
  );
  return (
    <div className="sampleLink">
      <button className="linkBtn" onClick={() => actions.addSampleDrives(active.id)}>시연용 샘플 데이터 추가</button>
    </div>
  );
}

export default function Overview() {
  const { drives, active } = useStore();
  const [period, setPeriod] = useState('7');
  const mine = profileDrives(drives, active?.id);
  const ranged = period === 'all' ? mine : mine.filter((d) => Date.now() - new Date(d.startedAt) < +period * 86400_000);
  const s = summarize(ranged);
  const days = dailyScores(mine, 7).map((d) => ({ label: DAY[d.date.getDay()], sub: d.date.toLocaleDateString('ko-KR'), value: d.score }));
  const attention = ranged
    .flatMap((d) => d.events.map((e) => ({ ...e, drive: d })))
    .filter((e) => e.maxLevel >= 2 || !e.corrected)
    .sort((a, b) => b.clock.localeCompare(a.clock))
    .slice(0, 5);

  return (
    <>
      <PageHead title="운전 리포트 개요" desc={`${active?.name}님의 주행, 행동, 교정 상태를 확인합니다.`}>
        <select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="기간">
          {PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </PageHead>
      <SampleBar />

      <div className="kpiRow">
        <Kpi label="안전 점수" value={s.avgScore != null ? `${s.avgScore}점` : '–'} sub={`${s.count}회 주행 기준`} icon="shield" tone="good" />
        <Kpi label="총 주행 시간" value={fmtDuration(s.totalSec)} sub={`경로 거리 ${s.totalKm.toFixed(1)}km`} icon="car" tone="info" />
        <Kpi label="주의 행동" value={`${s.events}건`} sub={s.events ? `가장 많음: ${BEHAVIOR[Object.entries(s.counts).sort((a, b) => b[1] - a[1])[0][0]].name}` : '감지 없음'} icon="warn" tone="warn" />
        <Kpi label="교정률" value={pct(s.correction)} sub="경고 후 5초 안에 정상 복귀" icon="check" tone="good" />
      </div>

      <div className="grid2">
        <section className="card">
          <h2 className="cardTitle"><Icon name="chart" size={16} /> 주간 안전 점수</h2>
          <LineChart points={days} min={50} max={100} />
        </section>
        <section className="card">
          <h2 className="cardTitle"><Icon name="eye" size={16} /> 확인 필요 이벤트</h2>
          {!attention.length ? <Empty>확인이 필요한 이벤트가 없어요</Empty> : (
            <ul className="eventList">
              {attention.map((e, i) => (
                <li key={i} className="clickable" onClick={() => go(`/dashboard/analysis?drive=${e.drive.id}`)}>
                  <span className="evDot" style={{ background: BEHAVIOR[e.behavior].color }} />
                  <div>
                    <b>{BEHAVIOR[e.behavior].name} 주의</b>
                    <small className="muted">{new Date(e.clock).toLocaleDateString('ko-KR')} · {fmtClock(e.t)} · {levelText(e.maxLevel, e.behavior).name} · {e.corrected ? '교정됨' : '미교정'}</small>
                  </div>
                  <Icon name="arrowR" size={16} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <h2 className="cardTitle"><Icon name="clock" size={16} /> 최근 주행</h2>
          {!ranged.length ? <Empty>주행 기록이 없어요</Empty> : (
            <ul className="recentList">
              {ranged.slice(0, 4).map((d) => (
                <li key={d.id} onClick={() => go(`/dashboard/analysis?drive=${d.id}`)}>
                  <div>
                    <b>{d.destination?.name ?? '자유 주행'}{d.sample && <em className="badge">샘플</em>}</b>
                    <small>{new Date(d.startedAt).toLocaleString('ko-KR')} · {d.destination?.distanceKm ? `${d.destination.distanceKm.toFixed(1)}km · ` : ''}{fmtDuration(d.durationSec)}</small>
                  </div>
                  <span className="scoreChip">{d.score}점</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <h2 className="cardTitle"><Icon name="cube" size={16} /> 행동 분포</h2>
          <Donut counts={s.counts} />
          {monitor.detector && monitor.supported.size < BEHAVIORS.length && <p className="hint">현재 모델이 지원하는 행동: {[...monitor.supported].map((k) => BEHAVIOR[k].name).join(', ') || '없음'}</p>}
        </section>
      </div>
    </>
  );
}
