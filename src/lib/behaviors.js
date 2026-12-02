/**
 * 감지 행동 정의. 모델의 클래스 이름을 키워드로 매칭해 행동에 연결한다.
 * 모델에 해당 클래스가 없으면 UI에서 '모델 미지원'으로 비활성 표시.
 * 색은 dataviz 기본 범주 팔레트 순서를 그대로 사용 (고정 순서).
 */
import { LEVEL_TITLES, VOICE, fill } from './levels.js';

export const BEHAVIORS = [
  { key: 'drowsy', name: '졸음', color: '#257de0', important: true, keywords: ['drows', 'sleep', 'closed', 'tired', 'fatigue'] },
  { key: 'phone', name: '휴대폰 사용', color: '#f47230', important: true, keywords: ['phone', 'cell', 'mobile', 'text', 'call'] },
  { key: 'gaze', name: '시선 이탈', color: '#00b894', important: true, keywords: ['gaze', 'distract', 'look_away', 'lookaway', 'away'] },
  { key: 'food', name: '음식/음료 섭취', color: '#f2a600', important: true, keywords: ['eat', 'drink', 'food', 'bever', 'cup'] },
  { key: 'inattentive', name: '부주의 행동', color: '#ee7fac', keywords: ['radio', 'makeup', 'hair', 'operat', 'inatten', 'adjust'] },
  { key: 'look_back', name: '뒤쪽 확인/손 뻗기', color: '#008a17', keywords: ['back', 'behind', 'rear'] },
  { key: 'smoke', name: '흡연', color: '#6a4ce2', keywords: ['smok', 'cig', 'vape'] },
  // 모델 클래스가 아니라 얼굴 랜드마크 규칙으로 감지 (rules.js · 기준값 alerts.js) — 시선 이탈(gaze)도 눈 모델에서는 규칙(화면 이탈)
  { key: 'headturn', name: '고개 돌림', color: '#0f9fb8', rule: true, keywords: [] },
];
export const BEHAVIOR = Object.fromEntries(BEHAVIORS.map((b) => [b.key, b]));
export const DEFAULT_SENSITIVITY = { drowsy: 6, phone: 6, gaze: 5, food: 5, inattentive: 5, look_back: 5, smoke: 5, headturn: 5 };

const NORMAL_WORDS = ['awake', 'normal', 'safe', 'alert', 'attentive', 'focus', 'open', 'neutral'];

/** 클래스 이름 → 행동 key, 정상 클래스면 null */
export function classify(name) {
  const n = String(name).toLowerCase().trim();
  if (n.startsWith('non') || n.startsWith('not') || n.startsWith('no_')) return null;
  if (NORMAL_WORDS.some((w) => n === w || n.startsWith(w))) return null;
  return BEHAVIORS.find((b) => b.keywords.some((k) => n.includes(k)))?.key ?? null;
}

/**
 * 민감도(1~10) → 판정 파라미터. 6 = 기본값(최근 2초, ON 70%) — L1 졸음 징후: 눈 감음 약 1.5초.
 * 민감할수록 판단 시간이 짧고 ON 기준이 낮아져 더 빨리 경고한다.
 */
export function paramsFor(sensitivity, sensitiveMode = false) {
  const s = Math.min(10, Math.max(1, sensitivity + (sensitiveMode ? 2 : 0)));
  return {
    windowSec: +(2.0 + (6 - s) * 0.2).toFixed(2),
    onRatio: +(0.7 - (s - 6) * 0.04).toFixed(2),
    offRatio: 0.3,
  };
}

/** 단계·행동·안내 스타일별 안내 문구 (문구 자체는 levels.js) */
export function message(level, behaviorKey, { style = 'default', driverName = '' } = {}) {
  const b = BEHAVIOR[behaviorKey] ?? BEHAVIOR.drowsy;
  if (style === 'concise') return fill(VOICE.concise[level], b.name);
  const set = VOICE.default[level];
  const text = fill(set[b.key] ?? set.other, b.name);
  return style === 'friendly' && driverName ? `${driverName}님, ${text}` : text;
}

export { LEVEL_TITLES };
/** 차트 띠 색 (Orbit 링 색과 같음, 코랄 레드는 L3 전용) */
export const LEVEL_COLORS = { 1: '#E08A2A', 2: '#E8702C', 3: '#F05A50' };
