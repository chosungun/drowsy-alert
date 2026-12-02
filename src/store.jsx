/**
 * 앱 전역 상태: 프로필 · 주행 기록 · 설정(localStorage 저장) + 감지 모델 + 감지 엔진/음악 싱글턴
 * 모든 데이터는 이 브라우저에만 저장된다.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Detector } from './lib/detector.js';
import { EyeDetector, isEyeClassifier } from './lib/eyeDetector.js';
import { looksLikeOnnx, readOnnxMeta } from './lib/onnxMeta.js';
import { Monitor } from './lib/monitor.js';
import { MusicPlayer } from './lib/music.js';
import { Coach } from './lib/coach.js';
import restAreaData from './data/restAreas.json';
import { BEHAVIOR, DEFAULT_SENSITIVITY } from './lib/behaviors.js';
import { makeSampleDrives } from './lib/sample.js';

export const monitor = new Monitor();
export const music = new MusicPlayer();
// 졸음 개입 (L1 팁 · L2 노래/이야기 · L3 휴게소 안내) — 졸음 음성 안내를 맡음
export const coach = new Coach({ monitor, music, restAreas: restAreaData.areas });
monitor.coach = coach;
music.loadLibrary();
// 개발 서버에서만: 브라우저 콘솔·자동 테스트에서 감지 상태를 볼 수 있게 (배포 빌드에는 안 들어감)
if (import.meta.env.DEV) Object.assign(window, { __monitor: monitor, __coach: coach, __music: music });

const STORE_KEY = 'pompom-v1';
const CACHE_NAME = 'pompom-model';
const CACHE_KEY = 'model.onnx';
export const AVATAR_COLORS = ['#6f92ee', '#8cc4f2', '#a08cf0', '#f2a5b8', '#7fcfc4', '#f5c46b'];

export function defaultNotifications() {
  return {
    types: { weekly: true, highRisk: true, driveDone: false, videoReady: false, scoreDrop: true },
    channels: { app: true, email: false, push: false, sms: false },
    frequency: 'weekly',
    threshold: 3,
    quiet: { start: '22:00', end: '07:00' },
  };
}

export function newProfile(name, i = 0) {
  return {
    id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name,
    callName: '오르빗',
    email: '',
    color: AVATAR_COLORS[i % AVATAR_COLORS.length],
    guide: { style: 'default', voiceURI: '', rate: 1, volume: 80, voiceOn: true },
    sensitivity: { ...DEFAULT_SENSITIVITY },
    sensitiveMode: false,
    mapMode: '2d',
    favorites: [],
    notifications: defaultNotifications(),
  };
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    // silent(무음 테스트 모드): 임시로 기본 켬 — 소리·음성 없이 화면에 작게만 표시
    // Orbit으로 이름이 바뀌기 전 기본 호출 이름(폼폼이)은 '오르빗'으로
    const profiles = s?.profiles?.map((p) => (p.callName === '폼폼이' ? { ...p, callName: '오르빗' } : p));
    // 없어진 감지 항목(예: 하품)의 기록은 버림 — 리포트 화면이 모르는 행동을 만나지 않게
    const drives = s?.drives?.map((d) => (d.events?.every((e) => BEHAVIOR[e.behavior]) ? d : { ...d, events: d.events.filter((e) => BEHAVIOR[e.behavior]) }));
    if (profiles) return { ...s, profiles, drives: drives ?? [], settings: { silent: true, ...s.settings } };
  } catch { /* 처음 */ }
  const p = newProfile('나', 0);
  return { profiles: [p], activeId: p.id, drives: [], settings: { conf: 0.4, mirror: true, cameraId: '', silent: true } };
}

const Ctx = createContext(null);

export function StoreProvider({ children }) {
  const [state, setState] = useState(loadState);
  const [model, setModel] = useState({ phase: 'searching', detector: null, label: '', message: '모델을 찾는 중…' });
  const modelRef = useRef(null);

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { console.warn('저장 공간 부족', e); }
  }, [state]);

  const active = state.profiles.find((p) => p.id === state.activeId) ?? state.profiles[0] ?? null;

  useEffect(() => { monitor.setProfile(active); }, [active]);
  useEffect(() => { monitor.setOptions(state.settings); }, [state.settings]);
  useEffect(() => {
    // 음악은 Orbit이 말하거나 듣는 동안에만 줄임 (경고 중이라도 노래로 잠을 깨우는 중이면 그대로)
    const duck = () => music.setDuck(monitor.getSnapshot().speaking || coach.getSnapshot().listening);
    const offs = [monitor.subscribe(duck), coach.subscribe(duck)];
    return () => offs.forEach((f) => f());
  }, []);

  /* ---------- 모델 ---------- */
  const loadModel = useCallback(async (buf, label, save = false) => {
    if (!looksLikeOnnx(buf)) {
      setModel((m) => ({ ...m, phase: m.detector ? 'ready' : 'missing', message: '❌ ONNX 파일이 아니에요. eye.onnx(또는 best.onnx)를 선택해 주세요.' }));
      return false;
    }
    setModel((m) => ({ ...m, phase: 'loading', message: `${label} 불러오는 중…` }));
    try {
      // 분류 모델(eye.onnx) → 얼굴·눈 + 눈 감음 분류, 검출 모델(best.onnx) → YOLO 행동 검출
      const det = isEyeClassifier(readOnnxMeta(buf)) ? await EyeDetector.load(buf) : await Detector.load(buf);
      modelRef.current?.dispose();
      modelRef.current = det;
      monitor.setDetector(det);
      setModel({ phase: 'ready', detector: det, label, message: '' });
      if (save && 'caches' in window) {
        try { await (await caches.open(CACHE_NAME)).put(CACHE_KEY, new Response(buf)); } catch { /* 무시 */ }
      }
      return true;
    } catch (e) {
      console.error(e);
      setModel((m) => ({ ...m, phase: m.detector ? 'ready' : 'error', message: `❌ 모델을 불러오지 못했어요: ${e.message || e}` }));
      return false;
    }
  }, []);

  const autoLoaded = useRef(false);
  useEffect(() => {
    if (autoLoaded.current) return;
    autoLoaded.current = true;
    (async () => {
      for (const file of ['eye.onnx', 'best.onnx']) {
        try {
          const res = await fetch(`${import.meta.env.BASE_URL}${file}`, { cache: 'no-cache' });
          if (res.ok) {
            const buf = await res.arrayBuffer();
            if (looksLikeOnnx(buf) && (await loadModel(buf, `${file} (public 폴더)`))) return;
          }
        } catch { /* 없음 */ }
      }
      try {
        if ('caches' in window) {
          const res = await (await caches.open(CACHE_NAME)).match(CACHE_KEY);
          if (res && (await loadModel(await res.arrayBuffer(), '저장된 모델'))) return;
        }
      } catch { /* 없음 */ }
      setModel({ phase: 'missing', detector: null, label: '', message: '학습한 eye.onnx(또는 best.onnx)를 불러와 주세요.' });
    })();
  }, [loadModel]);

  const loadModelFile = useCallback(async (file) => file && loadModel(await file.arrayBuffer(), file.name, true), [loadModel]);

  /* ---------- 데이터 ---------- */
  const actions = useMemo(() => ({
    setActive: (id) => setState((s) => ({ ...s, activeId: id })),
    addProfile: (p) => setState((s) => ({ ...s, profiles: [...s.profiles, p] })),
    updateProfile: (id, patch) => setState((s) => ({ ...s, profiles: s.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),
    deleteProfile: (id) => setState((s) => {
      const profiles = s.profiles.filter((p) => p.id !== id);
      return { ...s, profiles, drives: s.drives.filter((d) => d.profileId !== id), activeId: s.activeId === id ? profiles[0]?.id ?? null : s.activeId };
    }),
    addDrive: (d) => setState((s) => ({ ...s, drives: [d, ...s.drives].slice(0, 300) })),
    addSampleDrives: (profileId) => setState((s) => ({ ...s, drives: [...s.drives, ...makeSampleDrives(profileId)].sort((a, b) => b.startedAt.localeCompare(a.startedAt)) })),
    removeSampleDrives: () => setState((s) => ({ ...s, drives: s.drives.filter((d) => !d.sample) })),
    updateSettings: (patch) => setState((s) => ({ ...s, settings: { ...s.settings, ...patch } })),
  }), []);

  const value = { ...state, active, actions, model, loadModelFile };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);
export const useLive = () => useSyncExternalStore(monitor.subscribe, monitor.getSnapshot);
export const useMusic = () => useSyncExternalStore(music.subscribe, music.getSnapshot);
export const useCoach = () => useSyncExternalStore(coach.subscribe, coach.getSnapshot);
export const profileDrives = (drives, profileId) => drives.filter((d) => d.profileId === profileId);
