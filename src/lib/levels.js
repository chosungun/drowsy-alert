/**
 * Orbit 단계 문구 — 화면과 음성에 나오는 단계별 글은 전부 이 파일에서만 바꾸면 됩니다.
 *
 *   LEVELS[n].name     오브젝트 아래·기록에 붙는 단계 이름  (예: 'L1 · 졸음 징후')
 *   LEVELS[n].short    좁은 자리용 짧은 이름              (예: 'L1')
 *   LEVELS[n].title    리포트·차트·알림 설정의 단계 제목    (예: '졸음 징후')
 *   LEVELS[n].caption  주행 화면 오브젝트 아래 한 줄 설명
 *   BY_BEHAVIOR        행동별로 단계 제목·설명을 바꿀 때 (없으면 LEVELS 그대로 = 졸음 기준)
 *   VOICE              단계별 음성 안내 (행동별 · 안내 스타일별) — 졸음 외 행동(화면 이탈·고개 돌림 등)
 *
 * 졸음 단계의 음성(팁·질문·대답)과 기준값(초·횟수·각도)은 src/config/alerts.js에 있습니다 (COACH · RULES).
 *
 * 색은 여기 말고 styles.css의 .lv0~.lv3 (오브젝트)와 --l1Text~--l3Text (글씨)에 있습니다.
 */
import { josa } from './josa.js';

/** L2 제안에 응답을 기다리는 동안 Orbit 카드에 붙는 안내 (누르면 응답 — 응답이 없으면 L3) */
export const RESPOND_HINT = '괜찮으면 눌러 주세요';

/** 주행 전(감지 꺼짐) */
export const IDLE = {
  name: '대기 중',
  caption: '주행을 시작하면 곁에서 지켜볼게요.',
};

export const LEVELS = {
  0: { name: '정상', short: '정상', title: '정상', caption: '좋아요, 잘 가고 있어요.' },
  1: { name: 'L1 · 졸음 징후', short: 'L1', title: '졸음 징후', caption: '눈꺼풀이 무거워 보여요.' },
  2: { name: 'L2 · 미세수면', short: 'L2', title: '미세수면', caption: '방금 잠깐 졸았어요.' },
  3: { name: 'L3 · 수면 위험', short: 'L3', title: '수면 위험', caption: '지금 바로 차를 세우세요.' },
};

/** 행동별 단계 제목·설명 (화면 이탈 = 시선 이탈은 L2부터, 고개 돌림은 L1만) */
export const BY_BEHAVIOR = {
  gaze: {
    2: { title: '시선 이탈', caption: '전방을 봐 주세요.' },
    3: { title: '시선 이탈', caption: '지금 바로 전방을 보세요.' },
  },
  headturn: {
    1: { title: '전방 주시', caption: '고개를 돌린 채예요. 앞을 봐 주세요.' },
  },
};

/** 단계 + 행동 → { name, short, title, caption } */
export function levelText(level, behavior) {
  const base = LEVELS[level] ?? LEVELS[0];
  const o = (level && BY_BEHAVIOR[behavior]?.[level]) || {};
  const title = o.title ?? base.title;
  return { ...base, ...o, title, name: level ? `${base.short} · ${title}` : base.name };
}

/** 차트·리포트용 { 1: '졸음 징후', 2: …, 3: … } */
export const LEVEL_TITLES = { 1: LEVELS[1].title, 2: LEVELS[2].title, 3: LEVELS[3].title };

/**
 * 음성 안내. {name} 자리에는 행동 이름(휴대폰 사용 등)이 조사와 함께 들어갑니다.
 *  - default: 기본 스타일 (친근형도 같은 문장 앞에 '○○님, '만 붙음)
 *  - concise: 간결형
 */
export const VOICE = {
  default: {
    1: {
      drowsy: '눈꺼풀이 무거워 보여요. 어깨를 펴고 정면을 봐 주세요.',
      phone: '운전 중 휴대폰 사용이 감지됐어요. 휴대폰을 내려놓아 주세요.',
      gaze: '시선이 전방을 벗어났어요. 앞을 봐 주세요.',
      food: '음식이나 음료 섭취가 감지됐어요. 안전한 곳에서 드세요.',
      inattentive: '주의가 흐트러졌어요. 운전에 집중해 주세요.',
      look_back: '뒤쪽을 보고 있어요. 전방을 먼저 확인해 주세요.',
      smoke: '흡연이 감지됐어요. 운전에 집중하고 환기해 주세요.',
      headturn: '고개가 돌아가 있어요. 전방을 주시해 주세요.',
    },
    2: {
      drowsy: '방금 잠깐 졸았어요. 잠을 깨워 드릴까요?',
      gaze: '전방을 봐 주세요.',
      other: '{name이/가} 계속되고 있어요. 위험하니 운전에 집중해 주세요.',
    },
    3: {
      drowsy: '위험해요! 지금 바로 안전한 곳에 차를 세우세요.',
      gaze: '위험해요! 지금 바로 전방을 보세요.',
      other: '위험한 행동이 반복되고 있어요. 안전한 곳에 정차해 주세요.',
    },
  },
  concise: {
    1: '{name} 감지. 전방을 주시하세요.',
    2: '{name} 지속. 휴식이 필요합니다.',
    3: '위험합니다. 즉시 정차하세요.',
  },
};

/** '{name}'·'{name이/가}' 자리 채우기 */
export function fill(text, name) {
  return text.replace(/\{name(?:([^}/]+)\/([^}]+))?\}/g, (_, a, b) => (a ? josa(name, `${a}/${b}`) : name));
}
