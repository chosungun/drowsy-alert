import { useState } from 'react';
import { searchPlaces } from '../lib/geo.js';
import { hasKakaoKey } from '../lib/kakao.js';
import Icon from './Icon.jsx';

/** 장소 검색 (카카오 로컬, 키가 없거나 실패하면 OpenStreetMap Nominatim) */
export default function PlaceSearch({ near, onPick, onSave, isSaved, onSetHere, autoFocus }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const run = async (e) => {
    e?.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    setErr('');
    try { setResults(await searchPlaces(q.trim(), near)); }
    catch (ex) { setErr(ex.message); setResults(null); }
    finally { setBusy(false); }
  };

  return (
    <div className="placeSearch">
      <form className="searchBox" onSubmit={run}>
        <Icon name="search" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="어디로 갈까요? (예: 서울역, 강남구청)" autoFocus={autoFocus} />
        <button className="btn primary sm" disabled={busy}>{busy ? '검색 중' : '검색'}</button>
      </form>
      {err && <p className="errTxt">{err}</p>}
      {results && (
        <ul className="placeList">
          {!results.length && <li className="muted">검색 결과가 없어요</li>}
          {results.map((r, i) => (
            <li key={i}>
              <div className="placeInfo">
                <b>{r.name}{r.kind && <em className="badge">{r.kind}</em>}</b>
                <small>{r.address}</small>
              </div>
              {onSave && (
                <button className={`iconBtn star${isSaved?.(r) ? ' on' : ''}`} onClick={() => onSave(r)} aria-label="즐겨찾기">
                  <Icon name="star" size={18} />
                </button>
              )}
              {onSetHere && <button className="btn outline sm" onClick={() => onSetHere(r)} title="여기를 현재 위치로">현위치</button>}
              {onPick && <button className="btn soft sm" onClick={() => onPick(r)}>안내</button>}
            </li>
          ))}
        </ul>
      )}
      <small className="muted srcNote">검색: {hasKakaoKey ? '카카오맵' : 'OpenStreetMap Nominatim'}</small>
    </div>
  );
}
