/**
 * 단계별 경보 출력: 경고음(Web Audio) + 음성 안내(Web Speech API, ko-KR)
 * 음성이 나오는 동안에는 경고음을 줄여(ducking) 안내가 잘 들리게 한다.
 */

// 경고 기준값은 src/config/alerts.js — 예전 import 경로도 그대로 쓸 수 있게 다시 내보냄
export { RULES } from '../config/alerts.js';

const REPEAT_SEC = { 1: 0, 2: 12, 3: 7 };

export function koreanVoices() {
  if (typeof speechSynthesis === 'undefined') return [];
  return speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('ko'));
}

export class AlertOutput {
  constructor() {
    this.ctx = null;
    this.key = '';
    this.volume = 0.8;
    this.rate = 1;
    this.voiceOn = true;
    this.voiceURI = '';
    this.timer = null;
    this.voiceTimer = null;
    this.testTimer = null;
    this.siren = null;
    this.speaking = false;
    this.listening = false;
    this.ownTalking = false; // 경고 음성(speak)이 나오는 중 — Orbit 대화(say)와 구분
    this.onSpeaking = null;
    this.silent = false; // 무음 테스트 모드: 경고음·음성 모두 내지 않음
  }

  setSilent(on) {
    this.silent = !!on;
    if (this.silent) {
      this.stopSound();
      this.quietVoice(true);
    } else if (this.key) {
      // 경고 중에 무음을 끄면 지금 단계 소리를 다시 냄
      const [level, ...rest] = this.key.split('|');
      this.key = '';
      this.apply(+level, rest.join('|'));
    }
  }

  configure({ volume, rate, voiceOn, voiceURI } = {}) {
    if (volume != null) {
      this.volume = volume;
      if (this.master) this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.02);
    }
    if (rate != null) this.rate = rate;
    if (voiceOn != null) this.voiceOn = voiceOn;
    if (voiceURI != null) this.voiceURI = voiceURI;
  }

  /** 브라우저 정책상 소리는 사용자 클릭 안에서 한 번 열어 둬야 한다 */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.duck = this.ctx.createGain();
      this.duck.connect(this.master).connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** 감지 루프에서 호출: level 0=끔, 1~3=단계, text=음성 안내 */
  setLevel(level, text = '') {
    clearTimeout(this.testTimer);
    this.apply(level, text);
  }

  /** 미리 듣기 */
  test(level, text, ms = 4500) {
    this.unlock();
    clearTimeout(this.testTimer);
    this.apply(0);
    this.apply(level, text);
    this.testTimer = setTimeout(() => this.apply(0), ms);
  }

  /**
   * 사용자가 '괜찮아요'를 누르면 이번 경고의 반복 음성만 멈춤 (경고음은 유지)
   * all=false면 경고 음성만 끊고, Orbit이 들려주는 이야기·대답은 그대로 둠
   */
  quietVoice(all = false) {
    clearInterval(this.voiceTimer);
    this.voiceTimer = null;
    if (typeof speechSynthesis !== 'undefined' && (all || this.ownTalking)) speechSynthesis.cancel();
  }

  apply(level, text = '') {
    const key = level ? `${level}|${text}` : '';
    if (key === this.key) return;
    const prevLevel = +this.key.split('|')[0] || 0;
    this.key = key;
    if (level !== prevLevel) {
      this.stopSound();
      if (level) this.startSound(level);
    }
    clearInterval(this.voiceTimer);
    this.voiceTimer = null;
    if (!level) {
      this.quietVoice();
      return;
    }
    this.speak(text);
    if (REPEAT_SEC[level]) this.voiceTimer = setInterval(() => this.speak(text), REPEAT_SEC[level] * 1000);
  }

  tone(freq, dur, { type = 'sine', gain = 0.5, at = 0 } = {}) {
    const ctx = this.ctx;
    if (!ctx || this.silent) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.duck);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** 짧은 안내음 (주행 시작 등) */
  chime() {
    this.unlock();
    this.tone(880, 0.18, { gain: 0.25 });
    this.tone(1320, 0.25, { gain: 0.25, at: 0.16 });
  }

  startSound(level) {
    if (!this.ctx || this.silent) return;
    if (level === 1) {
      const play = () => { this.tone(660, 0.28, { gain: 0.35 }); this.tone(880, 0.28, { gain: 0.35, at: 0.3 }); };
      play();
      this.timer = setInterval(play, 1600);
    } else if (level === 2) {
      const play = () => [0, 0.18, 0.36].forEach((at, i) => this.tone(i % 2 ? 1100 : 880, 0.14, { type: 'square', gain: 0.3, at }));
      play();
      this.timer = setInterval(play, 800);
    } else {
      const ctx = this.ctx, t = ctx.currentTime;
      const o = ctx.createOscillator(), lfo = ctx.createOscillator(), depth = ctx.createGain(), g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.value = 1000;
      lfo.type = 'triangle';
      lfo.frequency.value = 2.5;
      depth.gain.value = 400;
      lfo.connect(depth).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.4, t + 0.05);
      o.connect(g).connect(this.duck);
      o.start(t);
      lfo.start(t);
      this.siren = { o, lfo, g };
    }
  }

  stopSound() {
    clearInterval(this.timer);
    this.timer = null;
    if (this.siren && this.ctx) {
      const { o, lfo, g } = this.siren, t = this.ctx.currentTime;
      g.gain.setTargetAtTime(0.0001, t, 0.03);
      o.stop(t + 0.2);
      lfo.stop(t + 0.2);
    }
    this.siren = null;
  }

  utterance(text) {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    const voices = koreanVoices();
    u.voice = voices.find((v) => v.voiceURI === this.voiceURI) || voices[0] || null;
    u.rate = this.rate;
    u.volume = Math.min(1, Math.max(0.05, this.volume));
    return u;
  }

  canSpeak(force = false) {
    return !this.silent && (this.voiceOn || force) && typeof speechSynthesis !== 'undefined';
  }

  /** 경고 음성 (말하던 것은 끊고 바로) */
  speak(text, { force = false } = {}) {
    if (!text || !this.canSpeak(force)) return;
    speechSynthesis.cancel();
    const u = this.utterance(text);
    u.onstart = () => { this.ownTalking = true; this.setSpeaking(true); };
    u.onend = u.onerror = () => { this.ownTalking = false; this.setSpeaking(false); };
    speechSynthesis.speak(u);
  }

  /**
   * Orbit 대화용: 다 말할 때까지 기다릴 수 있음 → true(끝까지 말함) / false(무음·음성 끔·끊김)
   * 브라우저가 끝 이벤트를 놓치는 경우를 대비해 글자 수로 잡은 시간이 지나면 끝난 것으로 봄
   */
  say(text) {
    if (!text || !this.canSpeak()) return Promise.resolve(false);
    speechSynthesis.cancel();
    return new Promise((resolve) => {
      const u = this.utterance(text);
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(guard);
        this.setSpeaking(false);
        resolve(ok);
      };
      const guard = setTimeout(() => finish(true), 4000 + (text.length * 220) / this.rate);
      u.onstart = () => this.setSpeaking(true);
      u.onend = () => finish(true);
      u.onerror = (e) => finish(e.error !== 'interrupted' && e.error !== 'canceled');
      speechSynthesis.speak(u);
    });
  }

  /** 말하는 중·듣는 중에는 경고음을 줄임 (듣는 동안은 마이크에 덜 들어가게 더 많이) */
  applyDuck() {
    if (this.duck) this.duck.gain.setTargetAtTime(this.listening ? 0.06 : this.speaking ? 0.25 : 1, this.ctx.currentTime, 0.05);
  }

  setSpeaking(on) {
    this.speaking = on;
    this.applyDuck();
    this.onSpeaking?.(on);
  }

  setListening(on) {
    this.listening = on;
    this.applyDuck();
  }
}
