/**
 * Orbit 경고·개입 설정 — 문구, 대답 키워드, 대기 시간, 기준값은 이 파일에서 고치면 됩니다.
 *   노래 파일        : public/music/ (곡 이름·부르는 말은 아래 MUSIC.songs)
 *   휴게소 목록       : src/data/restAreas.json
 *   단계 이름·화면 문구·졸음 외 경고 음성 : src/lib/levels.js
 * 문구 안의 {name}·{km}는 자동으로 채워집니다. {name으로/로}처럼 쓰면 받침에 맞는 조사가 붙어요.
 */

/** 경고 기준값 (초·횟수·각도) */
export const RULES = {
  // 졸음 3단계 (L1은 PERCLOS — 민감도 설정의 판단 시간·ON 비율)
  //   L2: 연속 눈 감음 l2Sec초, 또는 recentMin분 안에 2번째 경보
  //   L3: 연속 눈 감음 l3Sec초(얼굴이 보이는 상태), 또는 recentMin분 안에 3번째 이상, 또는 L2 제안에 noResponseSec초 무응답
  //       (Orbit이 묻고 듣는 동안에는 무응답 시간을 세지 않음 — 대답할 시간을 줌)
  drowsy: { l2Sec: 3, l3Sec: 6, recentMin: 10, noResponseSec: 10 },
  // 단계는 L1 → L2 → L3 순서로만: 한 단계에 최소 stepSec초 머문 뒤 다음 단계로
  stepSec: 1.5,
  // 화면 이탈: 얼굴이 안 보이는 시간(초) → L2 '전방을 봐 주세요', l3Sec초 이상이면 L3
  away: { l2Sec: 3, l3Sec: 5 },
  // 고개 돌림: 얼굴 좌우 각도가 yawDeg° 이상으로 holdSec초 유지 → L1 '전방 주시' 안내
  headTurn: { yawDeg: 30, holdSec: 2 },
  // 잠깐 기준 아래로 떨어지거나 얼굴을 놓쳐도 이 시간(초)까지는 같은 상태가 이어진 것으로 봄
  graceSec: 0.3,
};

/**
 * 음성 대화: 질문이 끝나면 listenSec초 동안 대답을 듣고, 못 알아들으면 retries번 다시 물음
 *   bargeIn: Orbit이 말하는 중에도 들음 — 알아들으면 말을 끊고 바로 그 대답으로.
 *            노트북 스피커처럼 Orbit 목소리가 마이크에 크게 들어가면 자기 말을 대답으로 착각할 수 있어
 *            질문 문장과 같은 말은 버림. 그래도 혼자 고르면 false로 (이어폰을 쓰면 괜찮음)
 */
export const VOICE_CHAT = {
  lang: 'ko-KR',
  listenSec: 6,
  retries: 1,
  bargeIn: true,
};

/**
 * 대답 키워드 (띄어쓰기 무시). 두 글자 이상은 문장 어디에 있어도, 한 글자('네'·'응'·'예')는 단어 첫머리에 있을 때만 인정.
 * '예'·'아뇨'는 자주 쓰는 대답이라 추가해 둠.
 */
export const KEYWORDS = {
  music: ['노래', '음악', '뮤직'],
  radio: ['라디오', '방송', '에프엠', 'fm', '채널'],
  rest: ['휴게소', '쉼터', '쉴래', '쉬었다', '길찾기', '길 안내'],
  any: ['아무거나', '아무 거나', '아무거', '랜덤', '알아서', '상관없', '아무 노래', '아무 채널', '추천'],
  no: ['아니', '아뇨', '괜찮아', '됐어', '싫어', '그만'],
  yes: ['네', '응', '예', '좋아', '그래', '틀어', '해줘'],
};

/** 단계별 졸음 개입 */
export const COACH = {
  // L1 졸음 징후: 간식·환기 제안 (음성만, 질문 없음). tips 중 랜덤, 같은 문구 연속 X
  l1: {
    prefix: '눈꺼풀이 무거워 보여요.',
    tips: [
      '껌을 씹거나 찬물을 마셔 보세요.',
      '창문을 잠깐 열어 환기해 볼까요?',
      '사탕이나 견과류 같은 간식을 조금 드셔 보세요.',
      '에어컨 온도를 조금 낮춰 보세요. 시원하면 잠이 깨요.',
      '숨을 크게 들이쉬고 내쉬어 보세요. 두세 번이면 충분해요.',
    ],
  },

  // L2 미세수면: 노래나 라디오 틀어 드릴까요? → (노래) 어떤 노래? → 곡 이름 → 재생
  //   '휴게소'라고 하면 가장 가까운 휴게소 길찾기를 바로 엶 (L3처럼 다시 묻지 않음)
  //   첫 대답에 곡 이름·채널 이름이 들어 있으면 두 번째 질문 없이 바로 재생
  //   {list}는 곡·채널 목록으로 채워짐, {name}은 고른 곡·채널
  l2: {
    ask: '방금 잠깐 졸았어요. 노래나 라디오 틀어 드릴까요? 가까운 휴게소로 안내해 드릴 수도 있어요.',
    retry: '잘 못 들었어요. 노래, 라디오, 휴게소, 아니면 괜찮아요라고 말씀해 주세요.',
    yesMeans: 'music', // '네·좋아'처럼 고르지 않고 긍정만 하면 이걸로
    options: [
      { intent: 'music', label: '노래' },
      { intent: 'radio', label: '라디오' },
      { intent: 'rest', label: '휴게소' },
      { intent: 'no', label: '괜찮아요' },
    ],
    ackRest: '가장 가까운 {name}까지 {km}킬로미터예요. {name으로/로} 경로를 바꿨어요.',
    askSong: '어떤 노래 틀어 드릴까요? {list} 중에 골라 주세요.',
    retrySong: '어떤 노래요? 곡 이름이나 아무거나라고 말씀해 주세요.',
    askRadio: '어느 채널 틀어 드릴까요? {list}가 있어요.',
    retryRadio: '어느 채널이요? 채널 이름이나 아무거나라고 말씀해 주세요.',
    anyLabel: '아무거나',
    ackSong: '네, {name} 재생할게요.',
    ackRadio: '네, {name} 틀어 드릴게요.',
    ackPickForYou: '그럼 제가 골라서 틀어 드릴게요.', // 곡·채널을 물었는데 대답이 없을 때
    ackBeat: '네, 신나는 비트 틀어 드릴게요.', // public/music/ 이 비어 있을 때
    radioFail: '라디오 연결이 안 돼요. 대신 노래 틀어 드릴게요.',
    ackNo: '알겠어요. 졸리면 언제든 쉬어 가세요.',
  },

  // L3 수면 위험: 강력 경고 → 가까운 휴게소 안내 권유
  l3: {
    warn: '위험해요! 지금 바로 안전한 곳에 차를 세우세요.',
    ask: '가장 가까운 {name}까지 {km}킬로미터예요. 안내할까요?',
    retry: '잘 못 들었어요. {name으로/로} 안내할까요? 네, 아니요로 대답해 주세요.',
    ackYes: '{name으로/로} 경로를 바꿨어요. 조심해서 가세요.',
    blocked: '길찾기 창이 막혔어요. 화면의 길찾기 버튼을 눌러 주세요.',
    ackNo: '알겠어요. 그래도 위험하니 1분 뒤에 다시 여쭤볼게요.',
    noAnswer: '대답이 없으시네요. 1분 뒤에 다시 여쭤볼게요.',
    noRestArea: '근처 휴게소 정보가 없어요. 안전한 곳에 차를 세우고 꼭 쉬어 가세요.',
    reaskSec: 60, // 거절·무응답이면 이 시간 뒤 다시 권유 (경고는 계속)
    repeatSec: 7, // 묻지 않는 동안 경고 음성 반복 간격
    options: [
      { intent: 'yes', label: '안내해 줘' },
      { intent: 'no', label: '괜찮아요' },
    ],
  },

  // 화면 표시
  listeningLabel: '듣는 중…',
  listenHint: '말로 대답하거나 버튼을 눌러 주세요',
  buttonHint: '버튼을 눌러 주세요',
};

/**
 * 노래: public/music/ 의 파일. 곡마다 화면 이름(title)과 음성으로 알아들을 말(aliases)
 *   파일 이름(확장자 빼고)을 키로. 여기 없으면 파일 이름의 _ 를 띄어쓰기로 바꿔 씀
 *   영어 제목은 한국어 음성 인식이 '솔리드 옐로우'처럼 한글로 받아 적을 때가 많아서 한글 별칭을 꼭 넣어 주세요
 *   (조금 다르게 받아 적어도 — '쏠리드', '브레익' — 비슷한 소리면 알아들음. 세 글자 이상 별칭일수록 잘 맞음)
 */
export const MUSIC = {
  songs: {
    Solid_Yellow_Line: { title: 'Solid Yellow Line', aliases: ['솔리드', '옐로', '옐로우', '엘로우', '옐로우 라인', '노란 선', '중앙선', 'solid', 'yellow'] },
    The_Night_Breaks_Up: { title: 'The Night Breaks Up', aliases: ['나이트', '나잇', '브레이크', '브레익', '브레익스', '브레이크스 업', '밤이', 'night', 'breaks', 'break'] },
  },
  beatLabel: '신나는 비트 (자동 생성)',
  beatBpm: 124,
};

/**
 * 라디오 (시연용 — 방송사 웹 재생용 공개 스트림, HLS)
 *   KBS·MBC·SBS는 주소에 금방 만료되는 토큰이 붙어 있어 넣지 않음
 *   aliases: 음성으로 알아들을 말
 */
export const RADIO = {
  stations: [
    { id: 'cbs939', name: 'CBS 음악FM', aliases: ['음악 fm', '음악에프엠', '음악 에프엠', '93.9', '구삼점구'], url: 'https://m-aac.cbs.co.kr/cbs939/_definst_/cbs939.stream/playlist.m3u8' },
    { id: 'cbs981', name: 'CBS 표준FM', aliases: ['표준', '98.1', '구팔점일'], url: 'https://m-aac.cbs.co.kr/mweb_cbs981/_definst_/cbs981.stream/playlist.m3u8' },
    { id: 'ytn', name: 'YTN 라디오', aliases: ['ytn', '와이티엔', '와이티앤', '와이 티', '뉴스'], url: 'https://radiolive.ytn.co.kr/radio/_definst_/20211118_fmlive/playlist.m3u8' },
    { id: 'joy4u', name: 'CBS JOY4U', aliases: ['조이', 'joy', '조이포유', '조이 포 유', '조이4유'], url: 'https://m-aac.cbs.co.kr/mweb_cbscmc/_definst_/cbscmc.stream/playlist.m3u8' },
  ],
};

/** 휴게소 안내 */
export const REST = {
  // 설정 '가짜 현재 위치'를 켜면 지도의 차와 휴게소 계산 모두 여기서 시작 (시연용)
  //   경부고속도로 신갈분기점 바로 남쪽, 부산 방향 차로 위 — 목적지를 '안성휴게소'로 잡으면
  //   31km 내내 경부고속도로로 가면서 4.6km 지점에서 기흥휴게소를 지남
  fakePosition: { lat: 37.2779, lng: 127.10364, label: '경부고속도로 신갈분기점 남쪽 · 부산 방향 (시연용 가짜 위치)' },
  originName: '현재 위치', // 카카오맵 길찾기 출발지 이름
  // 앱 안 내비가 없을 때(테스트 등)만 카카오맵 새 탭으로 — 보통은 앱의 목적지를 휴게소로 바꿈
  ackOpened: '{name으로/로} 카카오맵 길찾기를 열었어요. 조심해서 가세요.',
};
