import { useEffect, useMemo, useRef, useState } from 'react';
import { LEVEL_COLORS } from '../lib/behaviors.js';
import { LEVELS } from '../lib/levels.js';
import { fmtClock, pct } from '../lib/format.js';

const LINE = '#466cd6';
const H = 240;
const M = { l: 44, r: 16, t: 14, b: 30 };

function useWidth(ref) {
  const [w, setW] = useState(640);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** 화면 폭보다 점이 많으면 구간 최댓값으로 줄인다 (짧은 졸음 피크가 사라지지 않게) */
function downsample(samples, maxN) {
  if (samples.length <= maxN) return samples;
  const size = Math.ceil(samples.length / maxN), out = [];
  for (let i = 0; i < samples.length; i += size) {
    const g = samples.slice(i, i + size);
    out.push({
      t: g[g.length - 1].t,
      ratio: Math.max(...g.map((s) => s.ratio)),
      level: Math.max(...g.map((s) => s.level)),
      face: g.some((s) => s.face),
    });
  }
  return out;
}

const niceStep = (total) => [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].find((s) => total / s <= 6) ?? 7200;

export default function TimelineChart({ samples, episodes, durationSec, onRatio, offRatio }) {
  const wrap = useRef(null);
  const W = useWidth(wrap);
  const [hover, setHover] = useState(null);

  const iw = Math.max(10, W - M.l - M.r), ih = H - M.t - M.b;
  const T = Math.max(durationSec, 10);
  const x = (t) => M.l + (Math.min(t, T) / T) * iw;
  const y = (r) => M.t + (1 - r) * ih;

  const pts = useMemo(() => downsample(samples, Math.max(60, Math.floor(iw / 2))), [samples, iw]);

  // 얼굴이 안 잡힌 구간은 선을 끊는다
  const { line, area } = useMemo(() => {
    let line = '', area = '', seg = [];
    const flush = () => {
      if (seg.length) {
        const xy = seg.map((p) => `${x(p.t).toFixed(1)},${y(p.ratio).toFixed(1)}`);
        line += `M${xy.join('L')}`;
        area += `M${x(seg[0].t).toFixed(1)},${y(0)}L${xy.join('L')}L${x(seg[seg.length - 1].t).toFixed(1)},${y(0)}Z`;
      }
      seg = [];
    };
    for (const p of pts) (p.face ? seg.push(p) : flush());
    flush();
    return { line, area };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts, iw, T]);

  const step = niceStep(T), ticks = [];
  for (let t = 0; t <= T + 0.01; t += step) ticks.push(t);

  const onMove = (e) => {
    if (!pts.length) return;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const t = ((px - M.l) / iw) * T;
    let best = pts[0];
    for (const p of pts) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    setHover(best);
  };

  const levelsUsed = [1, 2, 3].filter((l) => episodes.some((e) => e.maxLevel === l));

  return (
    <div className="chart" ref={wrap}>
      <div className="legend">
        <span><i className="swLine" style={{ background: LINE }} />위험 행동 비율 (1초 최댓값)</span>
        {levelsUsed.map((l) => (
          <span key={l}><i className="swBand" style={{ background: LEVEL_COLORS[l] }} />{LEVELS[l].short}</span>
        ))}
        <span className="muted">선이 끊긴 곳 = 얼굴 미검출</span>
      </div>
      <svg
        width={W}
        height={H}
        role="img"
        aria-label={`주행 ${fmtClock(durationSec)} 동안의 위험 행동 비율 타임라인, 경보 ${episodes.length}회`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {/* 경보 구간 */}
        {episodes.map((e, i) => (
          <g key={i}>
            <rect x={x(e.startSec)} y={M.t} width={Math.max(2, x(e.endSec) - x(e.startSec))} height={ih} fill={LEVEL_COLORS[e.maxLevel]} opacity="0.16" />
            <rect x={x(e.startSec)} y={M.t} width={Math.max(2, x(e.endSec) - x(e.startSec))} height="4" rx="2" fill={LEVEL_COLORS[e.maxLevel]} />
          </g>
        ))}

        {/* 격자 + y축 */}
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1={M.l} x2={M.l + iw} y1={y(v)} y2={y(v)} className="grid" />
            <text x={M.l - 8} y={y(v) + 4} textAnchor="end" className="tick">{pct(v)}</text>
          </g>
        ))}
        {/* ON/OFF 기준선 */}
        <line x1={M.l} x2={M.l + iw} y1={y(onRatio)} y2={y(onRatio)} className="ref" />
        <text x={M.l + iw} y={y(onRatio) - 5} textAnchor="end" className="refTxt">경보 ON {pct(onRatio)}</text>
        <line x1={M.l} x2={M.l + iw} y1={y(offRatio)} y2={y(offRatio)} className="ref" />
        <text x={M.l + iw} y={y(offRatio) - 5} textAnchor="end" className="refTxt">OFF {pct(offRatio)}</text>

        {/* x축 */}
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 8} textAnchor="middle" className="tick">{fmtClock(t)}</text>
        ))}

        {/* 데이터 */}
        <path d={area} fill={LINE} opacity="0.14" />
        <path d={line} fill="none" stroke={LINE} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />

        {/* 호버 */}
        {hover && (
          <g pointerEvents="none">
            <line x1={x(hover.t)} x2={x(hover.t)} y1={M.t} y2={M.t + ih} className="cross" />
            {hover.face && <circle cx={x(hover.t)} cy={y(hover.ratio)} r="5" fill={LINE} stroke="#fff" strokeWidth="2" />}
          </g>
        )}
        <rect x={M.l} y={M.t} width={iw} height={ih} fill="transparent" />
      </svg>
      {hover && (
        <div className="tip" style={{ left: Math.min(Math.max(x(hover.t), 80), W - 80), top: M.t }}>
          <b>{fmtClock(hover.t)}</b>
          <span>{hover.face ? `위험 행동 비율 ${pct(hover.ratio)}` : '얼굴 미검출'}</span>
          {hover.level > 0 && <span>{LEVELS[hover.level].short}</span>}
        </div>
      )}
    </div>
  );
}
