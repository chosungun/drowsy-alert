/**
 * 음악 플레이어 (노래 + 라디오)
 *   - 직접 고른 로컬 파일 + public/music/ 폴더의 곡(빌드·개발 서버가 music/index.json 목록을 만들어 줌)
 *   - playEnergetic(): 폴더 곡 중 랜덤(직전 곡 제외), 폴더가 비었으면 Web Audio로 만든 비트
 *   - playRadio(station): 라디오 스트림(HLS) — Chrome은 hls.js로 재생 (필요할 때만 불러옴)
 *   - Orbit이 말하거나 듣는 동안에는 볼륨을 낮춤(duck)
 */
import { MUSIC } from '../config/alerts.js';

/** 파일 이름 → 화면 이름 (config의 MUSIC.songs, 없으면 _ → 띄어쓰기) */
export const songTitle = (stem) => MUSIC.songs[stem]?.title ?? stem.replace(/_/g, ' ');

export class MusicPlayer {
  constructor() {
    this.audio = new Audio();
    this.tracks = [];
    this.index = -1;
    this.volume = 0.6;
    this.ducked = false;
    this.beat = null;
    this.radio = null; // 지금 나오는 라디오 채널
    this.hls = null;
    this.lastLib = -1;
    this.listeners = new Set();
    this.state = { tracks: [], index: -1, playing: false, volume: 0.6, beat: false, radio: null, nowName: '', kind: null };
    this.audio.addEventListener('ended', () => { if (!this.radio) this.next(); });
    this.audio.addEventListener('play', () => this.emit());
    this.audio.addEventListener('pause', () => this.emit());
  }
  subscribe = (fn) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  getSnapshot = () => this.state;
  emit() {
    const playing = !this.audio.paused || !!this.beat;
    const kind = this.beat ? 'beat' : this.radio ? 'radio' : !this.audio.paused ? 'song' : null;
    const nowName = { beat: MUSIC.beatLabel, radio: this.radio?.name, song: this.tracks[this.index]?.title }[kind] ?? '';
    this.state = { tracks: this.tracks.map((t) => t.title), index: this.index, playing, volume: this.volume, beat: !!this.beat, radio: this.radio?.id ?? null, nowName, kind };
    this.listeners.forEach((f) => f());
  }

  /** public/music/ 목록 불러오기 (앱 시작 때 한 번) */
  async loadLibrary() {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}music/index.json`, { cache: 'no-store' });
      const files = res.ok ? await res.json() : [];
      const lib = files.map((f) => {
        const stem = f.replace(/\.[^.]+$/, '');
        return { name: stem, title: songTitle(stem), aliases: MUSIC.songs[stem]?.aliases ?? [], url: `${import.meta.env.BASE_URL}music/${encodeURIComponent(f)}`, lib: true };
      });
      this.tracks = [...lib, ...this.tracks.filter((t) => !t.lib)];
      if (this.index < 0 && this.tracks.length) this.load(0);
      this.emit();
    } catch { /* 목록 없음 → 비트로 대체 */ }
  }

  add(files) {
    for (const f of files) {
      const stem = f.name.replace(/\.[^.]+$/, '');
      this.tracks.push({ name: stem, title: songTitle(stem), aliases: [], url: URL.createObjectURL(f) });
    }
    if (this.index < 0 && this.tracks.length) this.load(0);
    this.emit();
  }
  /** public/music/ 곡 목록 [{ index, title, aliases }] — Orbit이 "어떤 노래?" 물을 때 */
  library() {
    return this.tracks.map((t, index) => ({ index, title: t.title, aliases: t.aliases ?? [], lib: t.lib })).filter((t) => t.lib);
  }

  load(i) {
    this.stopRadio();
    this.index = (i + this.tracks.length) % this.tracks.length;
    this.audio.src = this.tracks[this.index].url;
    this.applyVolume();
  }
  play(i) {
    if (!this.tracks.length) return;
    this.stopBeat();
    if (this.radio || (i != null && i !== this.index)) this.load(i ?? this.index);
    this.audio.play().catch(() => this.emit());
  }
  toggle() {
    if (this.beat || this.radio) return this.stop();
    this.audio.paused ? this.play() : this.audio.pause();
  }
  next() { if (this.tracks.length) { this.stopBeat(); this.load(this.index + 1); this.audio.play().catch(() => {}); } }
  prev() { if (this.tracks.length) { this.stopBeat(); this.load(this.index - 1); this.audio.play().catch(() => {}); } }
  stop() { this.audio.pause(); this.stopRadio(); this.stopBeat(); this.emit(); }
  setVolume(v) { this.volume = v; this.applyVolume(); this.emit(); }
  setDuck(on) { if (on !== this.ducked) { this.ducked = on; this.applyVolume(); } }
  applyVolume() {
    const v = this.volume * (this.ducked ? 0.2 : 1);
    this.audio.volume = v;
    if (this.beat) this.beat.out.gain.setTargetAtTime(v * 0.9, this.beat.ctx.currentTime, 0.08);
  }

  /** 신나는 노래: public/music/ 곡 중 랜덤(직전 곡 제외), 없으면 비트. ctx = 이미 열린 AudioContext */
  playEnergetic(ctx) {
    const lib = this.tracks.map((t, i) => (t.lib ? i : -1)).filter((i) => i >= 0);
    if (lib.length) {
      const pool = lib.length > 1 ? lib.filter((i) => i !== this.lastLib) : lib;
      const i = pool[Math.floor(Math.random() * pool.length)];
      this.lastLib = i;
      this.play(i);
      return this.tracks[i].name;
    }
    this.audio.pause();
    this.stopRadio();
    this.startBeat(ctx);
    return MUSIC.beatLabel;
  }

  /* ---------- 라디오 (HLS) ---------- */
  /** @returns {Promise<boolean>} 재생 시작 성공 여부 */
  async playRadio(station) {
    this.stopBeat();
    this.audio.pause();
    this.stopRadio();
    this.radio = station;
    const a = this.audio;
    try {
      if (a.canPlayType('application/vnd.apple.mpegurl')) a.src = station.url;
      else {
        const { default: Hls } = await import('hls.js');
        if (this.radio !== station) return false; // 기다리는 사이 다른 걸 틀었음
        if (!Hls.isSupported()) throw new Error('HLS 미지원');
        this.hls = new Hls({ lowLatencyMode: false });
        this.hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal && this.radio === station) { console.warn('[radio]', d.details); this.stop(); } });
        this.hls.loadSource(station.url);
        this.hls.attachMedia(a);
      }
      this.applyVolume();
      await a.play();
      this.emit();
      return true;
    } catch (e) {
      console.warn('[radio] 재생 실패', station.name, e?.message ?? e);
      if (this.radio === station) this.stop();
      return false;
    }
  }

  stopRadio() {
    if (!this.radio && !this.hls) return;
    this.hls?.destroy();
    this.hls = null;
    this.radio = null;
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  /* ---------- Web Audio 비트 (킥·스네어·하이햇·베이스, 4마디 반복) ---------- */
  startBeat(ctx) {
    if (!ctx || this.beat) return;
    if (ctx.state === 'suspended') ctx.resume();
    const out = ctx.createGain();
    out.gain.value = 0.0001;
    out.connect(ctx.destination);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
    const ch = noise.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const step = 60 / MUSIC.beatBpm / 4; // 16분음표
    const BASS = [45, 45, 52, 45, 48, 48, 55, 48, 43, 43, 50, 43, 47, 47, 52, 50]; // 마디마다 4개 (MIDI)
    const LEAD = [69, 72, 76, 72, 67, 72, 76, 79, 67, 71, 74, 71, 66, 69, 74, 78];
    const b = { ctx, out, next: ctx.currentTime + 0.08, n: 0 };
    const hz = (m) => 440 * 2 ** ((m - 69) / 12);
    const env = (node, t, peak, dur) => {
      node.gain.setValueAtTime(0.0001, t);
      node.gain.exponentialRampToValueAtTime(peak, t + 0.005);
      node.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    };
    const kick = (t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      env(g, t, 0.9, 0.25);
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.3);
    };
    const hiss = (t, dur, peak, freq) => {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise; f.type = 'highpass'; f.frequency.value = freq;
      env(g, t, peak, dur);
      s.connect(f).connect(g).connect(out); s.start(t); s.stop(t + dur + 0.02);
    };
    const note = (t, m, type, peak, dur) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = hz(m);
      env(g, t, peak, dur);
      o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
    };
    const schedule = () => {
      while (b.next < ctx.currentTime + 0.25) {
        const t = b.next, s = b.n % 16, bar = Math.floor(b.n / 16) % 4;
        if (s % 4 === 0) kick(t);
        if (s === 4 || s === 12) hiss(t, 0.18, 0.45, 1200);
        if (s % 2 === 1) hiss(t, 0.05, 0.18, 7000);
        if (s % 4 === 0 || s % 4 === 3) note(t, BASS[bar * 4 + Math.floor(s / 4)], 'sawtooth', 0.22, step * 1.6);
        if (s % 2 === 0 && s !== 6 && s !== 14) note(t, LEAD[bar * 4 + Math.floor(s / 4)] + (s % 4 ? 12 : 0), 'square', 0.06, step * 0.9);
        b.next += step;
        b.n++;
      }
    };
    schedule();
    b.timer = setInterval(schedule, 60);
    this.beat = b;
    this.applyVolume();
    this.emit();
  }

  stopBeat() {
    const b = this.beat;
    if (!b) return;
    this.beat = null;
    clearInterval(b.timer);
    b.out.gain.setTargetAtTime(0.0001, b.ctx.currentTime, 0.05);
    setTimeout(() => b.out.disconnect(), 400);
    this.emit();
  }
}
