/** 한국어 조사: 받침 유무에 따라 '이/가', '을/를', '은/는', '와/과', '(으)로' */
function hasBatchim(word) {
  const c = String(word).trim().slice(-1).charCodeAt(0);
  if (c < 0xac00 || c > 0xd7a3) return false;
  return (c - 0xac00) % 28 !== 0;
}
function isRieul(word) {
  const c = String(word).trim().slice(-1).charCodeAt(0);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 === 8;
}

export function josa(word, pair) {
  if (pair === '으로/로') return word + (hasBatchim(word) && !isRieul(word) ? '으로' : '로');
  const [a, b] = pair.split('/');
  return word + (hasBatchim(word) ? a : b);
}
