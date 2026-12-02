/**
 * 주행 감지 엔진 (React 밖에서 동작 → 화면을 옮겨 다녀도 주행이 끊기지 않음)
 *   웹캠 → YOLO → 행동 분류 → 행동별 시간 윈도우(히스테리시스) → 행동별 3단계 경고 → 음성/경고음
 *   눈 모델(eye.onnx)이면 얼굴 랜드마크 규칙(rules.js)으로 화면 이탈 · 고개 돌림도 함께 판정
 *   졸음 음성 안내는 Coach(coach.js)가 맡음 — 이 엔진은 경고음만 내고, 단계(drowsyLevel)를 알려 줌
 */
import { DrowsyWindow } from './drowsyWindow.js';
import { RuleEngine, RULE_KEYS } from './rules.js';
import { Escalator } from './escalation.js';
import { AlertOutput, RULES } from './alerts.js';
import { BEHAVIORS, BEHAVIOR, classify, paramsFor, message, DEFAULT_SENSITIVITY } from './behaviors.js';
import { drawOverlay, clearOverlay } from './overlay.js';
import { computeScore, correctionRate, behaviorCounts, CORRECT_SEC } from './scoring.js';

const IDLE = {
  running: false, level: 0, behavior: null, text: '', ratio: 0, ratios: {}, frameState: undefined,
  label: '', fps: 0, ms: 0, elapsed: 0, alarmSec: 0, eventCount: 0, error: '', speaking: false,
  yaw: null, log: [], awaitingResponse: false, drowsyLevel: 0,
};

export class Monitor {
  constructor() {
    this.alert = new AlertOutput();
    this.alert.onSpeaking = (on) => this.emit({ speaking: on });
    this.video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, autoplay: true });
    this.video.className = 'camVideo';
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'camOverlay';
    this.listeners = new Set();
    this.state = IDLE;
    this.detector = null;
    this.classMap = {};
    this.supported = new Set(); // 지원 행동 전체 = windowKeys + ruleKeys
    this.windowKeys = new Set(); // 모델 클래스 → 시간 윈도우 → 3단계 (졸음 등)
    this.ruleKeys = new Set(); // 얼굴 랜드마크 규칙 (화면 이탈 · 고개 돌림)
    this.coach = null; // 졸음 개입 (store.jsx가 연결) — handles(behavior)·busy()
    this.rules = new RuleEngine();
    this.ruleEps = {};
    this.profile = null;
    this.mirror = true;
    this.conf = 0.4;
    this.showBoxes = false; // 웹캠 위 얼굴·눈 박스 표시 (지금은 숨김 — true로 바꾸면 다시 보임)
    this.windows = {};
    this.escs = {};
  }

  /* ---------- 상태 구독 (useSyncExternalStore) ---------- */
  subscribe = (fn) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.state;
  emit(patch) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((f) => f());
  }

  /* ---------- 설정 ---------- */
  setDetector(det) {
    this.detector = det;
    this.classMap = {};
    for (const [id, name] of Object.entries(det?.names ?? {})) this.classMap[id] = classify(name);
    this.windowKeys = new Set(Object.values(this.classMap).filter(Boolean));
    this.ruleKeys = new Set(det?.kind === 'eye' ? RULE_KEYS : []);
    this.windowKeys.forEach((k) => this.ruleKeys.delete(k)); // 모델에 클래스가 있으면 모델 판정 우선
    this.supported = new Set([...this.windowKeys, ...this.ruleKeys]);
    this.configureWindows();
  }

  setProfile(profile) {
    this.profile = profile;
    const g = profile?.guide ?? {};
    this.alert.configure({ volume: (g.volume ?? 80) / 100, rate: g.rate ?? 1, voiceOn: g.voiceOn ?? true, voiceURI: g.voiceURI ?? '' });
    this.configureWindows();
  }

  setOptions({ conf, mirror, silent }) {
    if (silent != null) this.alert.setSilent(silent);
    if (conf != null) this.conf = conf;
    if (mirror != null) this.mirror = mirror;
  }

  configureWindows() {
    const sens = { ...DEFAULT_SENSITIVITY, ...(this.profile?.sensitivity ?? {}) };
    for (const b of BEHAVIORS) {
      const p = paramsFor(sens[b.key], this.profile?.sensitiveMode);
      if (!this.windows[b.key]) this.windows[b.key] = new DrowsyWindow(p);
      else this.windows[b.key].configure(p);
      this.escs[b.key] ??= new Escalator();
    }
  }

  textFor(level, behavior) {
    return message(level, behavior, { style: this.profile?.guide?.style, driverName: this.profile?.name });
  }

  /* ---------- 카메라 ---------- */
  async openCamera(cameraId) {
    this.closeCamera();
    const base = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: cameraId ? { ...base, deviceId: { exact: cameraId } } : base, audio: false });
    } catch (e) {
      if (!cameraId || !['OverconstrainedError', 'NotFoundError'].includes(e.name)) throw e;
      stream = await navigator.mediaDevices.getUserMedia({ video: base, audio: false });
    }
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play();
  }

  closeCamera() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  /* ---------- 주행 ---------- */
  async start({ cameraId, destination } = {}) {
    if (this.state.running || !this.detector) return false;
    this.alert.unlock();
    try {
      await this.openCamera(cameraId);
    } catch (e) {
      this.emit({ error: `카메라를 열 수 없어요: ${e.message}` });
      return false;
    }
    Object.values(this.windows).forEach((w) => w.reset());
    Object.values(this.escs).forEach((e) => e.reset());
    this.runs = {}; // 행동별 연속 구간 { start, last } (ms)
    this.rules.reset();
    this.ruleEps = {};
    this.ruleLevels = {}; // 규칙 항목별 직전 단계 (로그용)
    this.levelLog = []; // 단계 변경 디버그 로그
    const now = performance.now();
    this.drive = {
      startWall: Date.now(), start: now, destination: destination ?? null,
      events: [], samples: [], frames: 0, faceFrames: 0,
      acc: { ratio: 0, level: 0, face: false }, nextSample: now + 1000,
    };
    this.lastT = 0;
    this.lastVT = -1;
    this.fps = 0;
    this.prevLevel = 0;
    this.dismissed = false;
    this.running = true;
    this.emit({ ...IDLE, running: true });
    this.acquireWakeLock();
    this.schedule();
    return true;
  }

  stop() {
    if (!this.running) return null;
    this.running = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    const now = performance.now();
    for (const b of BEHAVIORS) if (this.escs[b.key].current) this.finishEpisode(b.key, now);
    for (const key of Object.keys(this.ruleEps)) this.finishRuleEpisode(key, now);
    this.alert.setLevel(0);
    this.closeCamera();
    clearOverlay(this.overlay);
    this.wakeLock?.release?.();
    this.wakeLock = null;
    const d = this.drive;
    const events = d.events;
    const record = {
      id: `d${d.startWall}`,
      profileId: this.profile?.id,
      startedAt: new Date(d.startWall).toISOString(),
      durationSec: (now - d.start) / 1000,
      destination: d.destination,
      events,
      samples: downsample(d.samples, 900),
      faceRate: d.frames ? d.faceFrames / d.frames : 0,
      score: computeScore(events),
      correctionRate: correctionRate(events),
      counts: behaviorCounts(events),
      maxLevel: events.reduce((m, e) => Math.max(m, e.maxLevel), 0),
    };
    this.emit({ ...IDLE, log: this.levelLog }); // 로그는 주행이 끝나도 남겨 둠
    return record;
  }

  /** 운전자 응답 (Orbit 카드를 누름): 반복 음성 끄기 + L2 제안에 응답한 것으로 기록 (무응답 L3 방지) */
  quiet() {
    this.alert.quietVoice();
    this.dismissed = true;
    this.respond('Orbit 카드 누름');
  }

  /** L2 제안에 운전자가 대답함 (음성·버튼) → 무응답으로는 L3에 가지 않음 */
  respond(how = '응답') {
    if (!this.running) return;
    for (const key of this.windowKeys) {
      const c = this.escs[key].current;
      if (c?.level === 2 && !c.responded) {
        this.escs[key].respond();
        this.addLog(key, c.level, c.level, `운전자 응답 · ${how}`);
      }
    }
  }

  /** Orbit이 L2 제안을 끝까지 물었는데 대답이 없음 → L3 */
  noResponse() {
    if (!this.running) return;
    for (const key of this.windowKeys) this.escs[key].noResponse();
  }

  /** 단계가 바뀔 때마다 이유와 함께 기록 (콘솔 + 연동 상태 패널) */
  addLog(behavior, from, to, reason) {
    const t = (performance.now() - this.drive.start) / 1000;
    const name = BEHAVIOR[behavior]?.name ?? behavior;
    const lv = (n) => (n ? `L${n}` : '정상');
    console.info(`[Orbit] ${t.toFixed(1)}s ${name} ${lv(from)} → ${lv(to)} · ${reason}`);
    this.levelLog = [...this.levelLog.slice(-49), { t, behavior, from, to, reason }];
  }

  async acquireWakeLock() {
    try { this.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* 미지원 */ }
  }

  schedule() {
    if (!this.running) return;
    if (document.hidden) this.timer = setTimeout(() => this.tick(), 100);
    else this.raf = requestAnimationFrame(() => this.tick());
  }

  finishEpisode(key, now, why = '주행 종료') {
    const ep = this.escs[key].end(now);
    if (!ep) return;
    this.addLog(key, ep.level, 0, why);
    const d = this.drive;
    d.events.push({
      t: (ep.start - d.start) / 1000,
      behavior: key,
      maxLevel: ep.maxLevel,
      duration: ep.duration,
      corrected: ep.duration <= CORRECT_SEC,
      reason: ep.reason,
      clock: new Date(d.startWall + (ep.start - d.start)).toISOString(),
    });
  }

  /** 규칙 항목: 단계가 0보다 크게 이어진 구간을 이벤트 하나로 기록 */
  trackRule(key, level, now, reason) {
    const ep = this.ruleEps[key];
    if (level && !ep) this.ruleEps[key] = { start: now, maxLevel: level, reason };
    else if (level && ep) { if (level > ep.maxLevel) { ep.maxLevel = level; ep.reason = reason; } }
    else if (!level && ep) this.finishRuleEpisode(key, now);
  }

  finishRuleEpisode(key, now) {
    const ep = this.ruleEps[key];
    if (!ep) return;
    delete this.ruleEps[key];
    const d = this.drive, duration = (now - ep.start) / 1000;
    d.events.push({
      t: (ep.start - d.start) / 1000,
      behavior: key,
      maxLevel: ep.maxLevel,
      duration,
      corrected: duration <= CORRECT_SEC,
      reason: ep.reason,
      clock: new Date(d.startWall + (ep.start - d.start)).toISOString(),
    });
  }

  async tick() {
    if (!this.running) return;
    const v = this.video, det = this.detector;
    // 비디오 프레임이 바뀌었을 때만 처리 (같은 프레임을 두 번 세지 않게)
    if (det && v.readyState >= 2 && v.videoWidth && v.currentTime !== this.lastVT) {
      this.lastVT = v.currentTime;
      try {
        const { best, ms, face } = await det.detect(v, this.conf);
        if (!this.running) return;
        const now = performance.now();
        // 이번 프레임: 행동 key / 'normal' / null(얼굴·사람 없음)
        const cls = best ? this.classMap[best.cls] ?? 'normal' : null;

        const ratios = {};
        for (const key of this.windowKeys) {
          const state = cls === null ? null : cls === key;
          const w = this.windows[key].push(state, now);
          ratios[key] = w.ratio;
          const esc = this.escs[key];
          // 연속 눈 감음 시간 (얼굴이 보이는 상태만): graceSec(0.3초) 미만의 짧은 '뜸'·얼굴 놓침은 끊김으로 보지 않음
          const run = (this.runs[key] ??= { start: null, last: 0 });
          if (state === true) { run.start ??= now; run.last = now; }
          else if (now - run.last > RULES.graceSec * 1000) run.start = null;
          const closedSec = run.start === null ? 0 : (now - run.start) / 1000;
          if (w.changed === 'on') {
            esc.start(now, w.ratio);
            this.addLog(key, 0, 1, esc.current.reason);
          } else if (w.changed === 'off') this.finishEpisode(key, now, `PERCLOS ${Math.round(w.ratio * 100)}% · 정상 복귀`);
          else if (w.alarm) {
            const r = esc.tick(now, closedSec, { hold: !!this.coach?.busy() });
            if (r.changed) this.addLog(key, r.from, r.level, r.reason);
          }
        }

        // 얼굴 랜드마크 규칙: 화면 이탈(gaze) · 고개 돌림(headturn)
        const ruleLv = {};
        if (this.ruleKeys.size) {
          const rule = this.rules.push(face ?? null, now);
          const up = {
            gaze: `화면 이탈 ${rule.awaySec.toFixed(1)}초`,
            headturn: `고개 돌림 ${Math.round(Math.abs(face?.yaw ?? 0))}° · ${rule.turnSec.toFixed(1)}초`,
          };
          const down = { gaze: '얼굴 다시 보임', headturn: '정면 복귀' };
          for (const key of this.ruleKeys) {
            const lv = rule[key], prev = this.ruleLevels[key] ?? 0;
            if (lv !== prev) this.addLog(key, prev, lv, lv > prev ? up[key] : down[key]);
            this.ruleLevels[key] = lv;
            ruleLv[key] = lv;
            this.trackRule(key, lv, now, up[key]);
          }
        }

        // 가장 높은 단계의 행동이 안내를 맡는다 (같은 단계면 졸음 등 모델 판정 먼저)
        let level = 0, behavior = null;
        for (const key of this.windowKeys) {
          const l = this.escs[key].level;
          if (l > level) { level = l; behavior = key; }
        }
        for (const [key, l] of Object.entries(ruleLv)) if (l > level) { level = l; behavior = key; }
        const text = level ? this.textFor(level, behavior) : '';
        // '괜찮아요'를 누른 뒤에는 단계가 바뀔 때까지 같은 안내를 반복하지 않음
        if (level !== this.prevLevel) this.dismissed = false;
        // 졸음은 Coach가 말함 → 여기서는 경고음만
        if (!this.dismissed) this.alert.setLevel(level, this.coach?.handles(behavior) ? '' : text);
        this.prevLevel = level;

        if (this.lastT) {
          const inst = 1000 / (now - this.lastT);
          this.fps = this.fps ? this.fps * 0.9 + inst * 0.1 : inst;
        }
        this.lastT = now;

        const ratio = Math.max(0, ...Object.values(ratios));
        const d = this.drive;
        d.frames++;
        if (cls !== null) d.faceFrames++;
        d.acc.ratio = Math.max(d.acc.ratio, ratio);
        d.acc.level = Math.max(d.acc.level, level);
        d.acc.face ||= cls !== null;
        if (now >= d.nextSample) {
          d.samples.push({ t: (now - d.start) / 1000, ...d.acc });
          d.acc = { ratio: 0, level: 0, face: false };
          d.nextSample = Math.max(d.nextSample + 1000, now + 500);
        }

        const label = best ? best.label ?? det.names[best.cls] ?? `class ${best.cls}` : '';
        if (this.showBoxes) drawOverlay(this.overlay, v, best, { drowsy: cls !== null && cls !== 'normal', label, mirror: this.mirror });
        const alarmStart = !behavior ? now : this.ruleKeys.has(behavior) ? this.ruleEps[behavior]?.start ?? now : this.escs[behavior].current.start;
        this.emit({
          level, behavior, text, ratio, ratios, frameState: cls, label, ms, fps: this.fps,
          elapsed: (now - d.start) / 1000,
          alarmSec: (now - alarmStart) / 1000,
          eventCount: d.events.length + BEHAVIORS.filter((b) => this.escs[b.key].current).length + Object.keys(this.ruleEps).length,
          yaw: face?.yaw ?? null, log: this.levelLog,
          // L2 졸음 제안에 아직 응답하지 않음 → 화면에 '괜찮으면 눌러 주세요'
          awaitingResponse: level === 2 && this.windowKeys.has(behavior) && !this.escs[behavior].current?.responded,
          drowsyLevel: this.escs.drowsy && this.windowKeys.has('drowsy') ? this.escs.drowsy.level : 0,
        });
      } catch (e) {
        console.error(e);
      }
    }
    this.schedule();
  }
}

function downsample(samples, maxN) {
  if (samples.length <= maxN) return samples;
  const size = Math.ceil(samples.length / maxN), out = [];
  for (let i = 0; i < samples.length; i += size) {
    const g = samples.slice(i, i + size);
    out.push({ t: g[g.length - 1].t, ratio: Math.max(...g.map((s) => s.ratio)), level: Math.max(...g.map((s) => s.level)), face: g.some((s) => s.face) });
  }
  return out;
}
