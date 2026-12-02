/**
 * 한 번 듣기 (Web Speech API — Chrome의 webkitSpeechRecognition)
 *   Chrome은 음성을 구글 서버로 보내 인식하므로 인터넷이 필요하고, 처음 한 번 마이크 권한을 물음.
 *   지원하지 않는 브라우저(파이어폭스 등)는 canListen() = false → 버튼으로만 대답
 */
const SR = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);

export const canListen = () => !!SR();

/** 다시 시도해도 소용없는 오류 (권한 거부·마이크 없음·오프라인) → 이번 주행은 버튼으로만 */
export const FATAL_LISTEN_ERRORS = ['not-allowed', 'service-not-allowed', 'audio-capture', 'network'];

/**
 * @returns {{ promise: Promise<{text:string, alts:string[], error:string|null}>, abort: () => void }}
 */
export function listenOnce({ lang = 'ko-KR', timeoutSec = 6, onPartial } = {}) {
  const Rec = SR();
  if (!Rec) return { promise: Promise.resolve({ text: '', alts: [], error: 'unsupported' }), abort() {} };
  const rec = new Rec();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 5;

  let resolve, done = false, error = null, heard = { text: '', alts: [] };
  const promise = new Promise((r) => { resolve = r; });
  const finish = (result) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    try { rec.abort(); } catch { /* 이미 끝남 */ }
    resolve(result);
  };

  rec.onresult = (e) => {
    const r = e.results[e.results.length - 1];
    const alts = Array.from(r, (a) => a.transcript.trim()).filter(Boolean);
    heard = { text: alts[0] ?? '', alts: alts.slice(1) };
    if (r.isFinal) finish({ ...heard, error: null });
    else onPartial?.(heard.text);
  };
  rec.onerror = (e) => { error = e.error; };
  rec.onend = () => finish({ ...heard, error: heard.text ? null : error ?? 'no-speech' });
  const timer = setTimeout(() => finish({ ...heard, error: heard.text ? null : error ?? 'timeout' }), timeoutSec * 1000);
  try { rec.start(); } catch { finish({ text: '', alts: [], error: 'start-failed' }); }
  return { promise, abort: () => finish({ text: '', alts: [], error: 'aborted' }) };
}

/** 주행 시작 때 마이크 권한을 미리 받아 둠 (경고 중에 권한 창이 뜨지 않게) */
export async function warmUpMic() {
  if (!canListen() || !navigator.mediaDevices?.getUserMedia) return false;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
    return true;
  } catch {
    return false;
  }
}
