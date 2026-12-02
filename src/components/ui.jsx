import Icon from './Icon.jsx';

/** 땡그란 검은 눈 */
function Eyes() {
  return (
    <svg viewBox="0 0 100 100" className="pEyes">
      <circle cx="33" cy="50" r="6" fill="#15151d" /><circle cx="67" cy="50" r="6" fill="#15151d" />
    </svg>
  );
}

/**
 * 프로필 아바타: 프로필 색의 유리 구(Orbit 오브젝트와 같은 CSS) + 눈 — 색만 고름
 *   ring  true면 궤도 링까지 (프로필 선택 화면) — 전체 크기 size, 구는 size/2.
 *         size를 안 주면 CSS의 font-size를 따름 (반응형)
 *   ring  false면 구만 (size = 구 지름)
 */
export function Avatar({ profile, size = 64, selected = false, ring = false }) {
  const { color = '#6f92ee' } = profile ?? {};
  const vars = {
    '--b': `color-mix(in srgb, ${color} 30%, #fff)`, '--c': color, '--ring': color,
    '--glow': `color-mix(in srgb, ${color} 50%, transparent)`, '--br': '4.5s', '--sp': '3.5s',
  };
  const sphere = <div className="sph"><Eyes /></div>;
  if (!ring) {
    return <span className={`pOrb solo${selected ? ' selected' : ''}`} style={{ ...vars, fontSize: size }} aria-hidden="true">{sphere}</span>;
  }
  return (
    <div className="ow pOrb" style={{ ...vars, fontSize: size != null ? size / 2 : undefined }} aria-hidden="true">
      <div className="rb"><div className="rg" /></div>
      {sphere}
      <div className="rb f"><div className="rg" /></div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <label className={`toggle${disabled ? ' disabled' : ''}`}>
      <span>{label}</span>
      <button type="button" role="switch" aria-checked={checked} className={`switch${checked ? ' on' : ''}`} onClick={() => !disabled && onChange(!checked)} disabled={disabled}>
        <i />
      </button>
    </label>
  );
}

export function Stepper({ value, min = 1, max = 10, onChange, disabled, warn }) {
  return (
    <div className={`stepper${disabled ? ' disabled' : ''}`}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={disabled || value <= min} aria-label="낮추기">−</button>
      <b className={warn ? 'warnNum' : ''}>{value}</b>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={disabled || value >= max} aria-label="높이기">+</button>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span className="fieldLabel">{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

export function RangeField({ label, value, min, max, step, fmt = (v) => v, onChange, disabled }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className={`rangeField${disabled ? ' disabled' : ''}`}>
      <div className="rangeHead"><span>{label}</span><b>{fmt(value)}</b></div>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} style={{ '--p': `${pct}%` }} onChange={(e) => onChange(+e.target.value)} />
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{label}</button>
      ))}
    </div>
  );
}

export function Panel({ title, icon, onClose, children, className = '' }) {
  return (
    <aside className={`panel ${className}`}>
      <header className="panelHead">
        <h2>{icon && <Icon name={icon} size={18} />}{title}</h2>
        {onClose && <button className="iconBtn" onClick={onClose} aria-label="닫기"><Icon name="x" /></button>}
      </header>
      <div className="panelBody">{children}</div>
    </aside>
  );
}

export function Kpi({ label, value, sub, icon, tone }) {
  return (
    <div className="kpi">
      <div className="kpiHead">
        <span>{label}</span>
        {icon && <i className={`kpiIcon ${tone ?? ''}`}><Icon name={icon} size={16} /></i>}
      </div>
      <b>{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}
