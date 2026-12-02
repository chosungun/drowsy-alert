import { coach, music, useCoach, useMusic } from '../../store.jsx';
import { COACH } from '../../config/alerts.js';
import { kmText } from '../../lib/restArea.js';
import { josa } from '../../lib/josa.js';
import Icon from '../../components/Icon.jsx';

/**
 * Orbit 왼쪽: 졸음 개입 카드
 *   질문(큰 버튼 + 듣는 중 표시) · 휴게소 길찾기 링크(새 탭이 막혔을 때) · 지금 나오는 노래/라디오 + 다음 · 그만
 */
export default function CoachCard() {
  const c = useCoach();
  const m = useMusic();
  const { prompt, listening, partial, rest } = c;
  if (!prompt && !rest && !m.playing) return null;
  const nowIcon = m.kind === 'radio' ? 'mic' : 'music';
  const nowLabel = { radio: '라디오', song: '노래', beat: '노래' }[m.kind] ?? '음악';

  return (
    <section className={`coachCard${prompt ? ` l${prompt.level}` : ''}`} aria-live="polite">
      {prompt && (
        <>
          <p className="coachAsk">{prompt.text}</p>
          <div className="coachBtns">
            {prompt.options.map((o) => (
              <button key={o.intent}
                className={`btn coachBtn ${o.intent === 'no' ? 'white' : prompt.level === 3 ? 'l3' : 'primary'}`}
                onClick={() => coach.answer(o.intent)}>
                {o.label}
              </button>
            ))}
          </div>
          <p className={`coachHint${listening ? ' on' : ''}`}>
            {listening ? <><span className="micDot" />{COACH.listeningLabel}{partial && <em> “{partial}”</em>}</> : prompt.hint}
          </p>
        </>
      )}

      {rest && (
        <div className="coachRest">
          {rest.rerouted ? (
            <>
              <span className="coachRestNow"><Icon name="road" size={16} /> {josa(rest.name, '으로/로')} 안내 중 · {kmText(rest.km)}km</span>
              <a className="btn soft sm" href={rest.url} target="_blank" rel="noopener noreferrer">카카오맵</a>
            </>
          ) : (
            <a className={`btn ${rest.opened ? 'soft' : 'l3'} block`} href={rest.url} target="_blank" rel="noopener noreferrer">
              <Icon name="road" size={16} /> {rest.name} 길찾기 · {kmText(rest.km)}km
            </a>
          )}
          <button className="iconBtn" onClick={() => coach.closeRest()} aria-label="길찾기 링크 닫기"><Icon name="x" size={16} /></button>
        </div>
      )}

      {m.playing && (
        <div className="coachNow">
          <Icon name={nowIcon} size={16} />
          <span>{nowLabel} · {m.nowName || '재생 중'}</span>
          {m.kind === 'song' && m.tracks.length > 1 && <button className="btn soft sm" onClick={() => music.next()}>다음</button>}
          <button className="btn soft sm" onClick={() => coach.stopPlaying()}>그만</button>
        </div>
      )}
    </section>
  );
}
