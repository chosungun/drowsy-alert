import { useEffect, useRef, useState } from 'react';
import { BEHAVIORS } from '../lib/behaviors.js';

function useWidth(ref, initial = 480) {
  const [w, setW] = useState(initial);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** 점수 추이 선 그래프 (값 없는 날은 선을 건너뜀). points: [{label, value|null, sub?}] */
export function LineChart({ points, min = 50, max = 100, height = 220, color = '#466cd6', unit = '점' }) {
  const ref = useRef(null);
  const W = useWidth(ref);
  const [hover, setHover] = useState(null);
  const M = { l: 36, r: 14, t: 14, b: 28 };
  const iw = Math.max(10, W - M.l - M.r), ih = height - M.t - M.b;
  const x = (i) => M.l + (points.length > 1 ? (i / (points.length - 1)) * iw : iw / 2);
  const y = (v) => M.t + (1 - (Math.min(max, Math.max(min, v)) - min) / (max - min)) * ih;
  const valid = points.map((p, i) => ({ ...p, i })).filter((p) => p.value != null);
  const line = valid.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const area = valid.length > 1 ? `${line}L${x(valid.at(-1).i)},${y(min)}L${x(valid[0].i)},${y(min)}Z` : '';
  const ticks = [];
  for (let v = min; v <= max; v += (max - min) / 5) ticks.push(v);
  const gid = `lg${color.slice(1)}`;

  return (
    <div className="chartBox" ref={ref}>
      <svg width={W} height={height} role="img" aria-label={`점수 추이: ${valid.map((p) => `${p.label} ${p.value}${unit}`).join(', ') || '데이터 없음'}`} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.22" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={M.l + iw} y1={y(v)} y2={y(v)} className="gridL" />
            <text x={M.l - 8} y={y(v) + 4} textAnchor="end" className="tickL">{Math.round(v)}</text>
          </g>
        ))}
        {points.map((p, i) => <text key={i} x={x(i)} y={height - 8} textAnchor="middle" className="tickL">{p.label}</text>)}
        {area && <path d={area} fill={`url(#${gid})`} />}
        <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {valid.map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.value)} r={hover?.i === p.i ? 5 : 3.5} fill={color} stroke="#fff" strokeWidth="2" />)}
        {hover && <line x1={x(hover.i)} x2={x(hover.i)} y1={M.t} y2={M.t + ih} className="crossL" />}
        {points.map((p, i) => (
          <rect key={i} x={x(i) - iw / Math.max(1, points.length - 1) / 2} y={M.t} width={iw / Math.max(1, points.length - 1)} height={ih} fill="transparent" onPointerEnter={() => setHover({ ...p, i })} />
        ))}
      </svg>
      {hover && (
        <div className="tipL" style={{ left: Math.min(Math.max(x(hover.i), 60), W - 60) }}>
          <b>{hover.sub ?? hover.label}</b>
          <span>{hover.value == null ? '주행 없음' : `${hover.value}${unit}`}</span>
        </div>
      )}
    </div>
  );
}

/** 행동별 가로 막대 (직접 라벨). supported 밖의 행동은 '미지원'으로 흐리게 */
export function BehaviorBars({ counts, supported, compact = false }) {
  const max = Math.max(1, ...Object.values(counts));
  return (
    <ul className={`bars${compact ? ' compact' : ''}`}>
      {BEHAVIORS.map((b) => {
        const off = supported && !supported.has(b.key);
        const n = counts[b.key] ?? 0;
        return (
          <li key={b.key} className={off ? 'off' : ''} title={`${b.name}: ${off ? '모델 미지원' : `${n}건`}`}>
            <span className="barLabel">{b.name}</span>
            <span className="barTrack">
              {n > 0 && <i style={{ width: `${(n / max) * 100}%`, background: b.color }} />}
            </span>
            <span className="barVal">{off ? '미지원' : `${n}건`}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** 행동 분포 도넛 + 범례 */
export function Donut({ counts, size = 150 }) {
  const [hover, setHover] = useState(null);
  const items = BEHAVIORS.map((b) => ({ ...b, n: counts[b.key] ?? 0 }));
  const total = items.reduce((s, i) => s + i.n, 0);
  const r = size / 2 - 12, c = size / 2, sw = 22;
  let acc = 0;
  const arcs = total
    ? items.filter((i) => i.n).map((i) => {
        const a0 = (acc / total) * Math.PI * 2 - Math.PI / 2;
        acc += i.n;
        const a1 = (acc / total) * Math.PI * 2 - Math.PI / 2;
        const gap = items.filter((x) => x.n).length > 1 ? 0.03 : 0;
        const p = (a) => `${(c + r * Math.cos(a)).toFixed(2)},${(c + r * Math.sin(a)).toFixed(2)}`;
        const large = a1 - a0 - gap > Math.PI ? 1 : 0;
        const d = a1 - a0 >= Math.PI * 2 - 1e-6
          ? `M${c},${c - r}A${r},${r} 0 1 1 ${c - 0.01},${c - r}`
          : `M${p(a0 + gap / 2)}A${r},${r} 0 ${large} 1 ${p(a1 - gap / 2)}`;
        return { ...i, d };
      })
    : [];
  const focus = hover ? items.find((i) => i.key === hover) : null;

  return (
    <div className="donutWrap">
      <svg width={size} height={size} role="img" aria-label={`행동 분포: ${items.filter((i) => i.n).map((i) => `${i.name} ${i.n}건`).join(', ') || '없음'}`}>
        <circle cx={c} cy={c} r={r} fill="none" stroke="rgba(100, 124, 200, .14)" strokeWidth={sw} />
        {arcs.map((a) => (
          <path key={a.key} d={a.d} fill="none" stroke={a.color} strokeWidth={hover === a.key ? sw + 4 : sw} onPointerEnter={() => setHover(a.key)} onPointerLeave={() => setHover(null)} />
        ))}
        <text x={c} y={c - 2} textAnchor="middle" className="donutNum">{focus ? focus.n : total}</text>
        <text x={c} y={c + 16} textAnchor="middle" className="donutSub">{focus ? focus.name : '전체 건수'}</text>
      </svg>
      <ul className="legendList">
        {items.map((i) => (
          <li key={i.key} onPointerEnter={() => setHover(i.key)} onPointerLeave={() => setHover(null)} className={hover === i.key ? 'on' : ''}>
            <i style={{ background: i.color }} />
            <span>{i.name}</span>
            <b>{i.n}건</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
