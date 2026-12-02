import { useState } from 'react';
import { monitor, profileDrives, useStore } from '../../store.jsx';
import { go } from '../../router.js';
import { BEHAVIOR } from '../../lib/behaviors.js';
import { levelText } from '../../lib/levels.js';
import { summarize } from '../../lib/scoring.js';
import { fmtClock, fmtDuration, pct } from '../../lib/format.js';
import { Empty, Kpi, Tabs } from '../../components/ui.jsx';
import { BehaviorBars, Donut, LineChart } from '../../components/charts.jsx';
import TimelineChart from '../../components/TimelineChart.jsx';
import Icon from '../../components/Icon.jsx';
import { PageHead } from './Dashboard.jsx';
import { SampleBar } from './Overview.jsx';

const dateKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Analysis({ query }) {
  const { drives, active, model } = useStore();
  const mine = profileDrives(drives, active?.id);
  const initial = mine.find((d) => d.id === query.drive) ?? mine[0];
  const [date, setDate] = useState(initial ? dateKey(initial.startedAt) : '');
  const [range, setRange] = useState('week');
  const [tab, setTab] = useState('report');
  const sameDay = mine.filter((d) => dateKey(d.startedAt) === date);
  const selected = mine.find((d) => d.id === query.drive && dateKey(d.startedAt) === date) ?? sameDay[0] ?? null;

  const end = date ? new Date(`${date}T23:59:59`) : new Date();
  const span = range === 'week' ? 7 : 1;
  const period = mine.filter((d) => { const t = new Date(d.startedAt); return t <= end && end - t < span * 86400_000; });
  const s = summarize(period);
  const trend = [...period].reverse().map((d) => ({ label: new Date(d.startedAt).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }), sub: `${d.destination?.name ?? '자유 주행'} · ${new Date(d.startedAt).toLocaleString('ko-KR')}`, value: d.score }));
  const select = (d) => go(`/dashboard/analysis?drive=${d.id}`);

  const csv = () => {
    const rows = [['주행ID', '시작', '목적지', '주행시간(초)', '점수', '행동', '시점(초)', '지속(초)', '최고단계', '교정']];
    period.forEach((d) => (d.events.length ? d.events : [null]).forEach((e) => rows.push([d.id, d.startedAt, d.destination?.name ?? '', Math.round(d.durationSec), d.score, e ? BEHAVIOR[e.behavior].name : '', e ? Math.round(e.t) : '', e ? e.duration.toFixed(1) : '', e?.maxLevel ?? '', e ? (e.corrected ? 'Y' : 'N') : ''])));
    download(`pompom-${date}-${range}.csv`, `﻿${rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')}`, 'text/csv');
  };

  return (
    <>
      <PageHead title="분석" desc="날짜와 주행 기록을 선택해 보고서와 운전 행동을 확인합니다." />
      <SampleBar />
      {!mine.length ? <Empty>분석할 주행 기록이 없어요</Empty> : (
        <>
          <div className="filterRow">
            <label className="field inline">
              <span className="fieldLabel">날짜</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="field inline grow">
              <span className="fieldLabel">주행 기록</span>
              <select value={selected?.id ?? ''} onChange={(e) => select(mine.find((d) => d.id === e.target.value))} disabled={!sameDay.length}>
                {!sameDay.length && <option value="">이 날짜에는 주행이 없어요</option>}
                {sameDay.map((d) => <option key={d.id} value={d.id}>{new Date(d.startedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} · {d.destination?.name ?? '자유 주행'} · {fmtDuration(d.durationSec)}</option>)}
              </select>
            </label>
          </div>

          <div className="toolRow">
            <Tabs tabs={[['report', '보고서'], ['video', '주행 영상'], ['behavior', '운전 행동']]} value={tab} onChange={setTab} />
            <span className="grow" />
            <select value={range} onChange={(e) => setRange(e.target.value)} aria-label="보고서 유형">
              <option value="week">보고서 유형 · 주간</option>
              <option value="day">보고서 유형 · 일간</option>
            </select>
            <button className="btn primary sm" onClick={() => window.print()}>PDF 저장</button>
            <button className="btn outline sm" onClick={csv}>CSV 다운로드</button>
            <button className="btn outline sm" onClick={() => download(`pompom-${date}.json`, JSON.stringify(period, null, 2), 'application/json')}>JSON</button>
          </div>

          {tab === 'video' && (
            <div className="card"><Empty><Icon name="shield" size={20} /> 프라이버시를 위해 주행 영상은 저장하지 않아요. 영상은 브라우저 안에서 분석만 하고 바로 버려집니다.</Empty></div>
          )}

          {tab === 'report' && (
            <>
              <div className="kpiRow three">
                <Kpi label="평균 안전 점수" value={s.avgScore != null ? `${s.avgScore}점` : '–'} sub={range === 'week' ? '선택일 기준 7일' : '선택일'} icon="shield" tone="good" />
                <Kpi label="행동 이벤트" value={`${s.events}건`} sub={`${s.count}회 주행`} icon="warn" tone="warn" />
                <Kpi label="교정 완료" value={pct(s.correction)} sub="경고 후 5초 안에 정상 복귀" icon="check" tone="good" />
              </div>
              <div className="grid2 wideLeft">
                <section className="card">
                  <h2 className="cardTitle"><Icon name="chart" size={16} /> 안전 점수 추이</h2>
                  {trend.length ? <LineChart points={trend} min={50} max={100} /> : <Empty>기간 안에 주행이 없어요</Empty>}
                </section>
                <section className="card">
                  <h2 className="cardTitle"><Icon name="doc" size={16} /> 세션 리포트</h2>
                  <ul className="sessionList">
                    {period.map((d) => (
                      <li key={d.id} className={selected?.id === d.id ? 'on' : ''} onClick={() => { setDate(dateKey(d.startedAt)); select(d); }}>
                        <b>{d.destination?.name ?? '자유 주행'}</b>
                        <span className="scoreTxt">{d.score}점</span>
                        <small>{new Date(d.startedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · 이벤트 {d.events.length}건</small>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              {selected && (
                <div className="grid2">
                  <section className="card">
                    <h2 className="cardTitle"><Icon name="doc" size={16} /> 선택 세션 상세</h2>
                    <div className="sessionHead">
                      <b>{selected.destination?.name ?? '자유 주행'}{selected.sample && <em className="badge">샘플</em>}</b>
                      <small className="muted">{new Date(selected.startedAt).toLocaleString('ko-KR')}</small>
                    </div>
                    <div className="miniKpis two">
                      <div><small>거리(경로)</small><b>{selected.destination?.distanceKm ? `${selected.destination.distanceKm.toFixed(1)}km` : '–'}</b></div>
                      <div><small>시간</small><b>{fmtDuration(selected.durationSec)}</b></div>
                      <div><small>점수</small><b>{selected.score}점</b></div>
                      <div><small>얼굴 검출률</small><b>{pct(selected.faceRate)}</b></div>
                    </div>
                    {selected.samples?.length >= 2 && (
                      <TimelineChart samples={selected.samples} episodes={selected.events.map((e) => ({ startSec: e.t, endSec: e.t + e.duration, maxLevel: e.maxLevel }))} durationSec={selected.durationSec} onRatio={0.7} offRatio={0.3} />
                    )}
                  </section>
                  <section className="card">
                    <h2 className="cardTitle"><Icon name="clock" size={16} /> 이벤트 타임라인</h2>
                    {!selected.events.length ? <Empty>이 주행에서는 경고가 없었어요</Empty> : (
                      <ul className="eventList">
                        {selected.events.map((e, i) => (
                          <li key={i}>
                            <span className="evDot" style={{ background: BEHAVIOR[e.behavior].color }} />
                            <div>
                              <b>{BEHAVIOR[e.behavior].name} {e.maxLevel >= 2 ? '반복 징후' : '징후 감지'}</b>
                              <small className="muted">{fmtClock(e.t)} · {e.duration.toFixed(1)}초 · {levelText(e.maxLevel, e.behavior).name} · {e.reason}</small>
                            </div>
                            <span className={`chip ${e.corrected ? 'ok' : 'danger'}`}>{e.corrected ? '교정됨' : '미교정'}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              )}
            </>
          )}

          {tab === 'behavior' && (
            <div className="grid2">
              <section className="card">
                <h2 className="cardTitle"><Icon name="warn" size={16} /> 행동별 발생 횟수</h2>
                <BehaviorBars counts={s.counts} supported={model.detector ? monitor.supported : null} />
              </section>
              <section className="card">
                <h2 className="cardTitle"><Icon name="cube" size={16} /> 행동 분포</h2>
                <Donut counts={s.counts} />
              </section>
            </div>
          )}
        </>
      )}
    </>
  );
}
