/**
 * Ultralytics가 export한 ONNX 파일에는 클래스 이름(names), 입력 크기(imgsz) 등이
 * ModelProto.metadata_props(14번 필드, {key=1, value=2})에 문자열로 들어 있다.
 * protobuf 라이브러리 없이 최상위 필드만 훑어서 꺼낸다. (graph 같은 큰 필드는 길이만큼 건너뜀)
 */
export function readOnnxMeta(buffer) {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const dec = new TextDecoder();
  const meta = {};
  let p = 0;
  const varint = () => {
    let r = 0, s = 0, x;
    do {
      if (p >= b.length) throw new RangeError('truncated varint');
      x = b[p++];
      r += (x & 0x7f) * 2 ** s;
      s += 7;
    } while (x & 0x80);
    return r;
  };
  try {
    while (p < b.length) {
      const key = varint(), field = Math.floor(key / 8), wire = key % 8;
      if (wire === 0) varint();
      else if (wire === 1) p += 8;
      else if (wire === 5) p += 4;
      else if (wire === 2) {
        const len = varint(), end = p + len;
        if (field === 14) {
          let k = '', v = '';
          while (p < end) {
            const tag = varint();
            if (tag % 8 !== 2) break;
            const l = varint(), s = dec.decode(b.subarray(p, p + l));
            p += l;
            if (tag >> 3 === 1) k = s; else if (tag >> 3 === 2) v = s;
          }
          if (k) meta[k] = v;
        }
        p = end;
      } else break;
    }
  } catch { /* 잘린 파일이면 읽은 데까지만 */ }
  return meta;
}

/** "{0: 'awake', 1: 'drowsy'}" → { 0: 'awake', 1: 'drowsy' } */
export function parseNames(str = '') {
  const names = {};
  for (const m of String(str).matchAll(/(\d+)\s*:\s*['"]([^'"]*)['"]/g)) names[+m[1]] = m[2];
  return names;
}

/** drows/sleep/closed가 들어가면 졸음 클래스, non/not으로 시작하면 제외 (예: non_drowsy). 하품(yawn)은 경보에서 제외 */
export function isDrowsyName(name) {
  const n = String(name).toLowerCase().trim();
  if (n.startsWith('non') || n.startsWith('not')) return false;
  return ['drows', 'sleep', 'closed'].some((k) => n.includes(k));
}

/** "[320, 320]" → 320 */
export function parseImgsz(str) {
  const m = String(str ?? '').match(/\d+/);
  return m ? +m[0] : null;
}

/** ONNX(protobuf)는 ir_version(필드1, varint) 0x08로 시작한다. dev 서버가 404 대신 index.html을 주는 경우 걸러냄 */
export function looksLikeOnnx(buffer) {
  return buffer.byteLength > 16 && new Uint8Array(buffer, 0, 1)[0] === 0x08;
}
