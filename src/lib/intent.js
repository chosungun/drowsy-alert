/**
 * 음성 인식 결과 → 대답 의도 (키워드는 config/alerts.js의 KEYWORDS)
 *   띄어쓰기 무시. 두 글자 이상 키워드는 문장 어디에 있어도, 한 글자('네'·'응')는 단어 첫머리일 때만 인정
 *   ('네비'처럼 다른 낱말 속 글자는 어쩔 수 없지만, '아니네' 같은 끝 글자는 안 걸림)
 *   여러 의도가 겹치면 고른 것(노래·라디오·휴게소) > 아무거나 > 거절 > 긍정 순 — "아니 노래 틀어 줘" → 노래
 * pickByName(): 곡·채널 목록에서 이름·별칭·'두 번째' 같은 순서로 하나 고르기
 *   한국어 발음으로 말한 영어 이름은 인식 결과가 매번 조금씩 달라서('와이티앤'·'쏠리드'·'브레익')
 *   자모로 풀어 비슷한 소리는 같게 보고(된소리→예사소리, ㅐ→ㅔ), 별칭과 25% 이내로 다르면 맞은 것으로 침
 * looksLikeEcho(): Orbit이 말하는 중에 들은 말이 Orbit 자기 목소리(스피커 소리)인지
 */
import { KEYWORDS } from '../config/alerts.js';

const PRIORITY = ['music', 'radio', 'rest', 'any', 'no', 'yes'];
const squash = (s) => String(s).replace(/\s+/g, '').toLowerCase();

/** 문장에 키워드가 하나라도 있나 */
export function hasKeyword(text, words) {
  if (!text) return false;
  const flat = squash(text);
  const tokens = String(text).trim().toLowerCase().split(/\s+/);
  return words.some((w) => (squash(w).length >= 2 ? flat.includes(squash(w)) : tokens.some((t) => t.startsWith(w))));
}

/**
 * @param {string|string[]} texts 인식 결과 (첫째가 가장 그럴듯한 것, 나머지는 다른 후보)
 * @param {string[]} allowed 이번 질문에서 받을 의도 (예: L3는 yes·no만)
 * @returns {string|null}
 */
export function matchIntent(texts, allowed = PRIORITY, keywords = KEYWORDS) {
  const order = [...PRIORITY, ...Object.keys(keywords)].filter((k, i, a) => a.indexOf(k) === i && allowed.includes(k));
  for (const text of [].concat(texts).filter(Boolean)) {
    const hit = order.find((k) => keywords[k] && hasKeyword(text, keywords[k]));
    if (hit) return hit;
  }
  return null;
}

/* ---------- 자모 풀기 · 비슷한 소리 ---------- */
const CHO = 'ㄱㄱㄴㄷㄷㄹㅁㅂㅂㅅㅅㅇㅈㅈㅊㅋㅌㅍㅎ'; // 된소리는 예사소리로
const JUNG = 'ㅏㅔㅑㅖㅓㅔㅕㅖㅗㅘㅞㅞㅛㅜㅝㅞㅟㅠㅡㅢㅣ'; // ㅐ→ㅔ, ㅒ→ㅖ, ㅙ·ㅚ→ㅞ
const JONG = ['', 'ㄱ', 'ㄱ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅅ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
export function jamo(s) {
  let out = '';
  for (const ch of squash(s).replace(/[^\p{L}\p{N}]/gu, '')) {
    const c = ch.charCodeAt(0) - 0xac00;
    if (c < 0 || c > 11171) { out += ch; continue; }
    out += CHO[Math.floor(c / 588)] + JUNG[Math.floor((c % 588) / 28)] + JONG[c % 28];
  }
  return out;
}

/** 긴 문자열 t 안에서 a와 가장 비슷한 부분까지의 편집 거리 (어디서 시작하든 상관없음) */
function nearDistance(a, t) {
  let prev = new Array(t.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= t.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === t[j - 1] ? 0 : 1));
    prev = cur;
  }
  return Math.min(...prev);
}

/** 별칭이 문장 안에 '비슷한 소리'로 들어 있나 (자모 6개 이상인 말만 — 짧은 말은 엉뚱한 게 걸려서) */
export function soundsLike(text, word, ratio = 0.25) {
  const a = jamo(word);
  if (a.length < 6) return false;
  return nearDistance(a, jamo(text)) <= Math.floor(a.length * ratio);
}

const ORDINALS = [['첫', '1번', '하나'], ['두 번째', '두번째', '2번', '둘'], ['세 번째', '세번째', '3번', '셋'], ['네 번째', '네번째', '4번', '넷']];

/**
 * 목록에서 하나 고르기 → 목록의 index 또는 -1
 * @param {string|string[]} texts 인식 결과 (다른 후보 포함)
 * @param {{name:string, aliases?:string[]}[]} items 곡·채널
 *   이름 전체나 별칭이 많이 들어맞는 것, 없으면 '두 번째'·'2번' 같은 순서
 */
export function pickByName(texts, items, { ordinals = true } = {}) {
  const said = [].concat(texts).filter(Boolean);
  let best = -1, bestScore = 0;
  items.forEach((it, i) => {
    const words = [it.name, ...(it.aliases ?? [])];
    const score = Math.max(0, ...said.map((t) => words.reduce((n, w) => n + (hasKeyword(t, [w]) ? 1 : soundsLike(t, w) ? 0.6 : 0), 0) + (hasKeyword(t, [it.name]) ? 2 : 0)));
    if (score > bestScore) { best = i; bestScore = score; }
  });
  if (best >= 0 || !ordinals) return best;
  for (const t of said) {
    const i = ORDINALS.findIndex((ws) => hasKeyword(t, ws));
    if (i >= 0 && i < items.length) return i;
  }
  return -1;
}

/**
 * Orbit이 말하는 동안 들은 말이 Orbit 목소리가 마이크로 다시 들어온 것 같나
 *   - 질문 문장의 한 토막(5글자 이상)과 같거나 거의 같음 ("틀어 드릴까요", "중에 골라 주세요")
 *   - 목록을 읽는 소리처럼 곡·채널 이름이 둘 이상 들어 있음
 *   짧은 대답("노래", "YTN", "괜찮아요")은 질문에 들어 있어도 사람 말로 봄
 */
export function looksLikeEcho(text, spoken, items = []) {
  const t = squash(text).replace(/[^\p{L}\p{N}]/gu, '');
  if (!t) return false;
  const s = squash(spoken).replace(/[^\p{L}\p{N}]/gu, '');
  if (t.length >= 5 && s.includes(t)) return true;
  const a = jamo(t);
  if (a.length >= 12 && nearDistance(a, jamo(s)) <= Math.floor(a.length * 0.2)) return true;
  return items.filter((it) => pickByName(text, [it], { ordinals: false }) === 0).length >= 2;
}
