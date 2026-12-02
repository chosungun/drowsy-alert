/**
 * 졸음 개입 (Orbit이 말을 걸고 대답을 들음) — 문구·키워드·시간·곡·라디오 채널은 config/alerts.js
 *
 *   L1 졸음 징후 : 간식·환기 팁 한마디 (질문 없음, 같은 팁 연속 X)
 *   L2 미세수면  : "노래나 라디오 틀어 드릴까요?" → "노래 틀어 줘" → "어떤 노래 틀어 드릴까요?" → 곡 이름 → "네, ○○ 재생할게요"
 *                  (라디오도 같은 식으로 채널을 물음. 첫 대답에 곡·채널 이름이 있으면 바로 재생)
 *   L3 수면 위험 : 강력 경고 → "가장 가까운 OO휴게소까지 N km예요. 안내할까요?"
 *                  네 → 카카오맵 길찾기 새 탭 / 아니·무응답 → 경고는 계속, reaskSec 뒤 다시 물음
 *
 * 대화 한 번 = 말하기(speechSynthesis) → 다 말한 뒤 listenSec초 듣기(webkitSpeechRecognition).
 *   말하는 동안에는 듣지 않음. 못 알아들으면 retries번 다시 묻고, 그래도 없으면 무응답.
 *   화면 버튼으로도 언제든 대답 가능. 음성 인식이 안 되는 브라우저·권한 거부면 버튼만.
 * L2 무응답 → monitor.noResponse() → 경보가 L3로 올라감 (묻는 동안에는 무응답 10초를 세지 않음).
 *
 * monitor·music·alert·listen·sleep·now·open을 주입할 수 있어서 브라우저 없이 테스트 가능 (tests/coach.test.js)
 */
import { COACH, RADIO, REST, VOICE_CHAT } from '../config/alerts.js';
import { looksLikeEcho, matchIntent, pickByName } from './intent.js';
import { FATAL_LISTEN_ERRORS, canListen, listenOnce, warmUpMic } from './listen.js';
import { kakaoRouteUrl, kmText, nearestRestArea } from './restArea.js';
import { fill } from './levels.js';

/** 개입을 맡는 행동 (나머지 행동은 기존 경고 음성) */
export const COACH_BEHAVIOR = 'drowsy';

const emptyStats = () => ({ tips: 0, offers: 0, accepted: { music: 0, radio: 0, rest: 0 }, declined: 0, noResponse: 0, log: [] });
const CANCEL = { intent: null, via: 'cancel' };
const listOf = (items) => items.map((it) => it.name).join(', ');
const fillArea = (t, area) => fill(t, area.name).replaceAll('{km}', kmText(area.km));

function openNewTab(url) {
  const w = window.open(url, '_blank');
  if (!w) return false; // 팝업 차단
  try { w.opener = null; } catch { /* 다른 출처 */ }
  return true;
}

export class Coach {
  constructor({
    monitor, music, alert = monitor?.alert,
    restAreas = [], stations = RADIO.stations,
    listen = listenOnce, listenSupported = canListen, warmUp = warmUpMic,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(),
    open = openNewTab, random = Math.random,
  } = {}) {
    Object.assign(this, { monitor, music, alert, restAreas, stations, listen, listenSupported, warmUp, sleep, now, open, random });
    this.getPosition = () => null; // 주행 화면이 등록 (가짜 위치 설정 포함)
    this.setDestination = null; // 주행 화면이 등록: 휴게소를 앱 내비 목적지로 (없으면 카카오맵 새 탭)
    this.listeners = new Set();
    this.seq = 0;
    this.level = 0;
    this.running = false;
    this.lastTip = -1;
    this.lastSong = -1;
    this.lastStation = -1;
    this.stats = emptyStats();
    this.state = { level: 0, prompt: null, listening: false, partial: '', heard: [], rest: null, voiceIn: true, stats: this.stats };
    monitor?.subscribe(() => this.onMonitor(monitor.state));
  }

  /* ---------- 구독 ---------- */
  subscribe = (fn) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  getSnapshot = () => this.state;
  set(patch) {
    this.state = { ...this.state, ...patch, stats: this.stats };
    this.listeners.forEach((f) => f());
  }

  /** monitor가 물어봄: 이 행동의 음성 안내를 Coach가 맡나 */
  handles(behavior) { return behavior === COACH_BEHAVIOR; }
  /** 묻고 듣는 중 → 무응답 시간을 세지 않음 */
  busy() { return !!this.state.prompt; }
  voiceIn() { return !this.voiceDown && this.listenSupported(); }
  live(seq) { return seq === this.seq && this.running; }
  say(text) { return this.alert?.say ? this.alert.say(text) : Promise.resolve(false); }
  elapsed() { return this.monitor?.drive ? Math.round((performance.now() - this.monitor.drive.start) / 1000) : 0; }
  record(level, kind, outcome, via = null) {
    this.stats.log = [...this.stats.log.slice(-49), { t: this.elapsed(), level, kind, outcome, via }];
  }

  /* ---------- 주행 시작·끝, 단계 변화 ---------- */
  onMonitor(s) {
    if (s.running !== this.running) {
      if (s.running) this.begin();
      else this.end();
    }
    if (!s.running) return;
    const lv = s.drowsyLevel ?? 0;
    if (lv === this.level) return;
    const prev = this.level;
    this.level = lv;
    this.set({ level: lv });
    if (lv > prev) this.enter(lv);
  }

  begin() {
    this.running = true;
    this.level = 0;
    this.stats = emptyStats();
    this.voiceDown = null;
    this.musicByCoach = false;
    this.set({ level: 0, prompt: null, listening: false, partial: '', heard: [], rest: null, voiceIn: this.voiceIn() });
    if (this.listenSupported()) this.warmUp?.();
  }

  end() {
    this.running = false;
    this.newFlow();
    if (this.musicByCoach) this.music?.stop();
    this.musicByCoach = false;
    this.level = 0;
    this.set({ level: 0, prompt: null, listening: false, partial: '' });
  }

  /** 주행 종료 리포트용 개입 기록 */
  finish() {
    if (this.running) this.end();
    const { log, ...counts } = this.stats;
    return { ...counts, accepted: { ...counts.accepted }, log: [...log] };
  }

  /** 새 흐름 시작 → 진행 중이던 질문·듣기는 취소 */
  newFlow() {
    this.seq++;
    this.cancelAsk?.();
    this.set({ prompt: null });
    return this.seq;
  }

  enter(level) {
    if (level === 1) {
      if (!this.state.prompt) this.tip();
    } else if (level === 2) {
      this.l2(this.newFlow());
    } else {
      this.l3(this.newFlow()); // 노래·라디오는 계속 (Orbit이 말할 때만 작아짐)
    }
  }

  /* ---------- L1: 팁 한마디 ---------- */
  tip() {
    const tips = COACH.l1.tips;
    let i = Math.floor(this.random() * tips.length);
    if (tips.length > 1 && i === this.lastTip) i = (i + 1) % tips.length;
    this.lastTip = i;
    this.stats.tips++;
    this.record(1, 'tip', 'tip');
    this.set({});
    return this.say(`${COACH.l1.prefix} ${tips[i]}`);
  }

  /* ---------- 묻고 대답 받기 ---------- */
  /** 화면 버튼·Orbit 카드: 지금 질문에 바로 대답 */
  answer(intent) {
    this.answerNow?.(intent, 'button');
  }

  setListening(on, partial = '') {
    this.alert?.setListening?.(on);
    if (on !== this.state.listening || partial !== this.state.partial) this.set({ listening: on, partial });
  }

  /** 마이크 듣기 시작 (말하는 중에는 Orbit 목소리일 수 있어 중간 글자를 화면에 안 띄움) */
  startListen(timeoutSec) {
    const L = this.listen({ lang: VOICE_CHAT.lang, timeoutSec, onPartial: (t) => { if (this.showPartial) this.setListening(true, t); } });
    this.abortListen = L.abort;
    return L;
  }

  /**
   * 한 번 듣기 → { text, alts, error } (디버그 기록 남김). match: 인식 후보들 → 대답 값 또는 null
   *   carry: 말하는 중에 켜 둔 듣기를 이어받음 (말이 끝나는 순간 하는 대답을 놓치지 않게)
   */
  async hear(timeoutSec, match, race, carry = null) {
    this.setListening(true);
    this.showPartial = true;
    const L = carry ?? this.startListen(timeoutSec);
    this.abortListen = L.abort;
    const got = carry ? Promise.race([L.promise, this.sleep(timeoutSec * 1000).then(() => { L.abort(); return L.promise; })]) : L.promise;
    try {
      const r = await (race ? race(got) : got.then((v) => ({ v })));
      if (r.intent !== undefined) return r; // 버튼이 먼저
      const res = r.v;
      if (FATAL_LISTEN_ERRORS.includes(res.error)) {
        this.voiceDown = res.error;
        this.set({ voiceIn: false });
      }
      const echo = !!(carry && res.text && looksLikeEcho(res.text, carry.line, carry.items)); // 말하는 중에 시작한 듣기면 끝부분 메아리일 수 있음
      const intent = echo ? null : match?.([res.text, ...res.alts]) ?? null;
      const entry = { t: this.elapsed(), text: res.text, alts: res.alts, intent, error: res.error };
      if (carry) Object.assign(entry, { during: true, echo });
      this.set({ heard: [...this.state.heard.slice(-19), entry] });
      return { v: res, intent: intent ?? undefined, via: intent ? 'voice' : undefined };
    } finally {
      L.abort();
      this.abortListen = null;
      this.setListening(false);
    }
  }

  /**
   * Orbit이 말하는 동안 듣기 (끼어들기). 알아들으면 말을 끊고 { intent, via:'voice' }
   *   말이 끝나면 듣던 것을 { carry }로 넘김 → hear()가 이어서 listenSec초 더 들음
   *   질문 문장·목록을 읽는 소리처럼 들리면 Orbit 목소리로 보고 버림
   */
  async hearWhileSpeaking(seq, line, match, race, spoken, items) {
    const END = {};
    const end = spoken.then(() => END);
    let over = false;
    end.then(() => { over = true; });
    this.showPartial = false;
    while (this.live(seq) && this.voiceIn()) {
      this.setListening(true);
      const L = this.startListen(60);
      const r = await race(Promise.race([L.promise, end]));
      if (r.intent !== undefined) { L.abort(); return r; } // 버튼
      if (r.v === END) return { carry: Object.assign(L, { line, items }) };
      const res = r.v;
      if (FATAL_LISTEN_ERRORS.includes(res.error)) {
        this.voiceDown = res.error;
        this.set({ voiceIn: false });
        return {};
      }
      const echo = !!res.text && looksLikeEcho(res.text, line, items);
      const intent = res.text && !echo ? match([res.text, ...res.alts]) ?? null : null;
      if (res.text) this.set({ heard: [...this.state.heard.slice(-19), { t: this.elapsed(), text: res.text, alts: res.alts, intent, error: res.error, during: true, echo }] });
      if (intent) {
        this.alert?.quietVoice?.(true); // 말 끊기
        await spoken;
        return { intent, via: 'voice' };
      }
      if (over) return {};
      if (!res.text) { // 바로 끝나 버리는 오류에 갇혀 빙빙 돌지 않게 잠깐 쉼
        const w = await race(Promise.race([this.sleep(300), end]));
        if (w.intent !== undefined) return w;
      }
    }
    return {};
  }

  /**
   * 질문 → 대답. 말하는 중에도 버튼·음성(bargeIn)을 받음. 듣기 실패면 retries번 다시.
   *   allowed: 받을 의도(KEYWORDS) 또는 match: 인식 후보들 → 대답 값(직접 판단)
   * @returns {Promise<{intent:string|null, via:'voice'|'button'|'cancel'|null}>}
   */
  async ask(seq, { level, text, retry, options, allowed, match = (texts) => matchIntent(texts, allowed), items = [] }) {
    let pressed;
    const btn = new Promise((res) => { pressed = res; });
    this.answerNow = (intent, via) => pressed({ intent, via });
    this.cancelAsk = () => pressed(CANCEL);
    const race = (p) => Promise.race([p.then((v) => ({ v })), btn]);
    try {
      for (let i = 0; i <= VOICE_CHAT.retries; i++) {
        const line = i ? retry : text;
        this.set({ prompt: { level, text: line, options, hint: this.voiceIn() ? COACH.listenHint : COACH.buttonHint } });
        const spoken = this.say(line);
        let r = VOICE_CHAT.bargeIn && this.voiceIn() ? await this.hearWhileSpeaking(seq, line, match, race, spoken, items) : await race(spoken);
        if (r.intent !== undefined) return r;
        if (!this.live(seq)) { r.carry?.abort(); return CANCEL; }
        if (this.voiceIn()) {
          r = await this.hear(VOICE_CHAT.listenSec, match, race, r.carry);
          if (r.intent !== undefined) return r;
          if (!this.live(seq)) return CANCEL;
        }
        // 음성 인식이 안 되면(미지원·권한 거부) 버튼을 기다림
        if (!this.voiceIn()) {
          r = await race(this.sleep(VOICE_CHAT.listenSec * 1000));
          if (r.intent !== undefined) return r;
          if (!this.live(seq)) return CANCEL;
        }
      }
      return { intent: null, via: null };
    } finally {
      this.answerNow = null;
      this.cancelAsk = null;
      this.abortListen?.();
      if (seq === this.seq) this.set({ prompt: null });
    }
  }

  /* ---------- L2: 노래나 라디오 틀어 드릴까요? ---------- */
  songs() {
    return (this.music?.library?.() ?? []).map((t) => ({ name: t.title, aliases: t.aliases, index: t.index }));
  }

  async l2(seq) {
    const c = COACH.l2;
    const songs = this.songs(), stations = this.stations;
    // 첫 대답에 곡·채널 이름이 들어 있으면 그걸로 ("솔리드 옐로우 틀어 줘", "YTN 라디오 틀어 줘")
    const first = (texts) => {
      const si = pickByName(texts, songs, { ordinals: false });
      if (si >= 0) return `song:${si}`;
      const ri = pickByName(texts, stations, { ordinals: false });
      if (ri >= 0) return `radio:${ri}`;
      return matchIntent(texts, ['music', 'radio', 'rest', 'no', 'yes']);
    };
    const { intent, via } = await this.ask(seq, { level: 2, text: c.ask, retry: c.retry, options: c.options, match: first, items: [...songs, ...stations] });
    if (via === 'cancel' || !this.live(seq)) return; // L3로 넘어가며 끊긴 제안은 세지 않음
    this.stats.offers++;
    const pick = intent === 'yes' ? c.yesMeans : intent;
    const how = via === 'voice' ? '음성' : '버튼';
    if (!pick) {
      this.stats.noResponse++;
      this.record(2, 'offer', 'noResponse');
      this.set({});
      this.monitor?.noResponse?.();
      return;
    }
    if (pick === 'no') {
      this.stats.declined++;
      this.record(2, 'offer', 'declined', via);
      this.monitor?.respond?.(`괜찮아요 (${how})`);
      this.set({});
      await this.say(c.ackNo);
      return;
    }
    if (pick === 'rest') {
      this.monitor?.respond?.(`휴게소 안내 (${how})`);
      this.set({});
      await this.guideRest(seq, 2, via, c.ackRest);
      return;
    }
    const kind = pick.startsWith('radio') ? 'radio' : 'music';
    this.stats.accepted[kind]++;
    this.record(2, 'offer', kind, via);
    this.monitor?.respond?.(`${kind === 'music' ? '노래' : '라디오'} 선택 (${how})`);
    this.set({});
    const named = pick.includes(':') ? +pick.split(':')[1] : null;
    if (kind === 'music') await this.playSong(seq, named);
    else await this.playStation(seq, named);
  }

  /**
   * "어떤 노래(채널)?" → 목록의 index / 'any'(아무거나·대답 없음) / 'no'(그만) / null(취소)
   */
  async choose(seq, { text, retry, items }) {
    const c = COACH.l2;
    const options = [...items.map((it, i) => ({ intent: `pick:${i}`, label: it.name })), { intent: 'any', label: c.anyLabel }];
    const match = (texts) => {
      const i = pickByName(texts, items);
      return i >= 0 ? `pick:${i}` : matchIntent(texts, ['any', 'no']);
    };
    const { intent, via } = await this.ask(seq, { level: 2, text: text.replace('{list}', listOf(items)), retry, options, match, items });
    if (via === 'cancel' || !this.live(seq)) return null;
    if (intent === 'no') return 'no';
    if (intent?.startsWith('pick:')) return +intent.slice(5);
    if (!intent) await this.say(c.ackPickForYou);
    return 'any';
  }

  randomIndex(n, last) {
    let i = Math.floor(this.random() * n);
    if (n > 1 && i === last) i = (i + 1) % n;
    return i;
  }

  async playSong(seq, index = null) {
    const c = COACH.l2, songs = this.songs();
    if (!songs.length) { // public/music/ 이 비었으면 자동 생성 비트
      await this.say(c.ackBeat);
      if (!this.live(seq)) return;
      this.music?.playEnergetic(this.alert?.ctx);
      this.musicByCoach = true;
      return;
    }
    let i = index ?? await this.choose(seq, { text: c.askSong, retry: c.retrySong, items: songs });
    if (i === null) return;
    if (i === 'no') { await this.say(c.ackNo); return; }
    if (i === 'any') i = this.randomIndex(songs.length, this.lastSong);
    this.lastSong = i;
    await this.say(fill(c.ackSong, songs[i].name));
    if (!this.live(seq)) return;
    this.music?.play(songs[i].index);
    this.musicByCoach = true;
  }

  async playStation(seq, index = null) {
    const c = COACH.l2, stations = this.stations;
    let i = index ?? await this.choose(seq, { text: c.askRadio, retry: c.retryRadio, items: stations });
    if (i === null) return;
    if (i === 'no') { await this.say(c.ackNo); return; }
    if (i === 'any') i = this.randomIndex(stations.length, this.lastStation);
    this.lastStation = i;
    await this.say(fill(c.ackRadio, stations[i].name));
    if (!this.live(seq)) return;
    this.musicByCoach = true;
    const ok = await this.music?.playRadio(stations[i]);
    if (ok === false && this.live(seq)) { // 연결 실패 → 노래로
      await this.say(c.radioFail);
      if (this.live(seq)) this.music?.playEnergetic(this.alert?.ctx);
    }
  }

  stopMusic() {
    this.music?.stop();
    this.musicByCoach = false;
  }

  /* ---------- L3: 경고 + 휴게소 안내 ---------- */
  async l3(seq) {
    const c = COACH.l3;
    await this.say(c.warn);
    while (this.live(seq) && this.level >= 3) {
      const here = this.getPosition?.();
      const area = nearestRestArea(here, this.restAreas);
      if (!area) {
        await this.say(c.noRestArea);
        await this.warnFor(seq, c.reaskSec);
        continue;
      }
      const { intent, via } = await this.ask(seq, { level: 3, text: fillArea(c.ask, area), retry: fillArea(c.retry, area), options: c.options, allowed: ['yes', 'rest', 'no'] });
      if (via === 'cancel' || !this.running) return;
      this.stats.offers++;
      if (intent === 'yes' || intent === 'rest') { // "휴게소 가자"도 네로
        await this.guideRest(seq, 3, via, c.ackYes, here, area);
        await this.warnFor(seq, Infinity); // 안내를 받아들였으면 다시 묻지 않음 (경고는 L3 동안 계속)
        return;
      }
      if (intent === 'no') {
        this.stats.declined++;
        this.record(3, 'offer', 'declined', via);
        this.set({});
        await this.say(c.ackNo);
      } else {
        this.stats.noResponse++;
        this.record(3, 'offer', 'noResponse');
        this.set({});
        await this.say(c.noAnswer);
      }
      await this.warnFor(seq, c.reaskSec);
    }
  }

  /**
   * 가장 가까운 휴게소로 안내: 앱 내비의 목적지를 휴게소로 바꿈 (경로 재탐색)
   *   주행 화면이 없으면 카카오맵 길찾기 새 탭 (막히면 카드의 버튼으로)
   */
  async guideRest(seq, level, via, ack, here = this.getPosition?.(), area = nearestRestArea(here, this.restAreas)) {
    if (!area) { await this.say(COACH.l3.noRestArea); return false; }
    this.stats.accepted.rest++;
    this.record(level, 'offer', 'rest', via);
    const url = kakaoRouteUrl({ name: REST.originName, lat: here.lat, lng: here.lng }, area);
    if (this.setDestination) {
      this.setDestination(area);
      this.set({ rest: { name: area.name, km: area.km, url, rerouted: true } });
      if (this.live(seq)) await this.say(fillArea(ack, area));
      return true;
    }
    const opened = this.open(url);
    this.set({ rest: { name: area.name, km: area.km, url, opened } });
    if (this.live(seq)) await this.say(opened ? fillArea(REST.ackOpened, area) : COACH.l3.blocked);
    return true;
  }

  /** sec초 동안 repeatSec마다 경고 (L3가 풀리거나 새 흐름이 시작되면 멈춤) */
  async warnFor(seq, sec) {
    const c = COACH.l3, end = this.now() + sec * 1000;
    while (this.live(seq) && this.level >= 3) {
      const left = end - this.now();
      if (left <= 0) return;
      await this.sleep(Math.min(c.repeatSec * 1000, left));
      if (!this.live(seq) || this.level < 3 || this.now() >= end) return;
      await this.say(c.warn);
    }
  }

  closeRest() { this.set({ rest: null }); }

  /** 연동 상태 패널의 '마이크 테스트': 한 번 듣고 결과를 디버그 목록에 남김 (권한도 이때 미리 받음) */
  async testMic() {
    if (this.state.listening || this.state.prompt) return null;
    this.voiceDown = null;
    this.set({ voiceIn: this.voiceIn() });
    if (!this.listenSupported()) return null;
    const r = await this.hear(VOICE_CHAT.listenSec, (texts) => matchIntent(texts, ['music', 'radio', 'any', 'no', 'yes']));
    return r.v;
  }

  /** 화면의 '그만' 버튼 */
  stopPlaying() {
    this.stopMusic();
  }
}
