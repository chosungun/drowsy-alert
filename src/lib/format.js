/** 초 → "m:ss" 또는 "h:mm:ss" */
export function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const pad = (v) => String(v).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

/** 초 → "1시간 3분 20초" */
export function fmtDuration(sec) {
  const s = Math.max(0, Math.round(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return [h && `${h}시간`, m && `${m}분`, (r || (!h && !m)) && `${r}초`].filter(Boolean).join(' ');
}

export const pct = (v) => `${Math.round(v * 100)}%`;
