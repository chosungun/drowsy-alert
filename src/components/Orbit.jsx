/**
 * Orbit 메인 오브젝트: 유리 구 + 궤도 링 (CSS는 styles.css의 '오브젝트' 블록, 디자인 시안 그대로)
 *   level   0 정상 · 1 L1 · 2 L2 · 3 L3 → 구 색 (L2부터 링 2개)
 *   talking 음성 안내가 나오는 동안에만 true → 링 회전 (L3는 흔들림까지)
 *   size    1em 크기(px). 오브젝트 전체는 2em × 2em
 *   idle    주행 전: 구를 살짝 흐리게
 */
export default function Orbit({ level = 0, talking = false, size = 64, idle = false, className = '' }) {
  const two = level >= 2;
  const rg = `rg${talking ? ' on' : ''}`;
  return (
    <div className={`ow lv${level}${talking ? ' talk' : ''}${idle ? ' idle' : ''} ${className}`} style={{ fontSize: size }} aria-hidden="true">
      <div className="rb"><div className={rg} /></div>
      {two && <div className="rb r2"><div className={rg} /></div>}
      <div className="sph" />
      <div className="rb f"><div className={rg} /></div>
      {two && <div className="rb r2 f"><div className={rg} /></div>}
    </div>
  );
}
