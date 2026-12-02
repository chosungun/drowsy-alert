import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DrowsyWindow } from '../src/lib/drowsyWindow.js';
import { Escalator } from '../src/lib/escalation.js';
import { readOnnxMeta, parseNames, isDrowsyName, parseImgsz, looksLikeOnnx } from '../src/lib/onnxMeta.js';

const FPS = 30, DT = 1000 / FPS;

/** segments: [[state, seconds], ...] → 프레임별로 push, 이벤트 기록 */
function simulate(segments, win = new DrowsyWindow()) {
  let t = 0;
  const events = [];
  for (const [state, sec] of segments) {
    const end = t + sec * 1000;
    for (; t < end; t += DT) {
      const r = win.push(state, t);
      if (r.changed) events.push({ type: r.changed, t: t / 1000 });
    }
  }
  return { events, win };
}

test('눈 깜빡임(0.2초)에는 경보가 울리지 않는다', () => {
  const { events } = simulate([[false, 3], [true, 0.2], [false, 1], [true, 0.3], [false, 2]]);
  assert.deepEqual(events, []);
});

test('졸음이 지속되면 ~1.05초 뒤 ON, 깨어나면 ~1.05초 뒤 OFF', () => {
  const { events } = simulate([[false, 3], [true, 3], [false, 3]]);
  assert.equal(events.length, 2);
  assert.equal(events[0].type, 'on');
  assert.ok(events[0].t > 3.9 && events[0].t < 4.2, `on at ${events[0].t}`);
  assert.equal(events[1].type, 'off');
  assert.ok(events[1].t > 6.9 && events[1].t < 7.2, `off at ${events[1].t}`);
});

test('시작 직후에는 윈도우가 70% 채워지기 전까지 ON 판단을 안 한다', () => {
  const { events } = simulate([[true, 2]]);
  assert.equal(events[0].type, 'on');
  assert.ok(events[0].t >= 1.05 - 1e-9, `on at ${events[0].t}`);
});

test('얼굴이 안 보이면 기록하지 않고 상태를 유지한다', () => {
  const { events, win } = simulate([[true, 2], [null, 5]]);
  assert.deepEqual(events.map((e) => e.type), ['on']);
  assert.equal(win.alarm, true);
});

test('히스테리시스: 비율이 30~70% 사이에서는 상태가 바뀌지 않는다', () => {
  // ON 후 졸음/정상 반반 → OFF 안 됨
  const segs = [[true, 2]];
  for (let i = 0; i < 20; i++) segs.push([false, 0.1], [true, 0.1]);
  const { events } = simulate(segs);
  assert.deepEqual(events.map((e) => e.type), ['on']);
});

test('3단계 경고: 연속 눈 감음 3초 → L2, 6초 → L3 (감기 시작부터), 이유 기록', () => {
  const esc = new Escalator();
  assert.equal(esc.start(1500, 0.72), 1); // 눈 감은 지 1.5초에 L1
  assert.equal(esc.current.reason, 'PERCLOS 72%');
  assert.equal(esc.tick(2900, 2.9).changed, false);
  assert.deepEqual(esc.tick(3000, 3.0), { level: 2, changed: true, from: 1, reason: '연속 눈 감음 3.0초' });
  assert.equal(esc.tick(5900, 5.9).changed, false);
  assert.deepEqual(esc.tick(6000, 6.0), { level: 3, changed: true, from: 2, reason: '연속 눈 감음 6.0초' });
  const ep = esc.end(7000);
  assert.equal(ep.maxLevel, 3);
  assert.equal(ep.duration, 5.5);
  assert.equal(esc.level, 0);
});

test('3단계 경고: 건너뛰기 없음 — 6초 이상 감고 있어도 L1 → L2 → L3, 한 단계에 최소 1.5초', () => {
  const esc = new Escalator();
  esc.start(0);
  assert.equal(esc.tick(1000, 7).changed, false); // L1 머문 지 1초
  assert.equal(esc.tick(1500, 7).level, 2);
  assert.equal(esc.tick(2000, 7).changed, false);
  assert.equal(esc.tick(3000, 7).level, 3);
});

test('3단계 경고: 10분 안에 2번째는 L1 → L2, 3번째 이상은 L1 → L2 → L3, 10분 지나면 초기화', () => {
  const esc = new Escalator();
  const min = 60_000;
  esc.start(0); esc.end(1000);
  esc.start(4 * min);
  assert.equal(esc.level, 1);
  assert.deepEqual(esc.tick(4 * min + 1500, 0), { level: 2, changed: true, from: 1, reason: '10분 안에 2번째 경보' });
  assert.equal(esc.tick(4 * min + 3000, 0).changed, false); // 2번째는 L2까지
  esc.end(4 * min + 4000);
  esc.start(8 * min);
  assert.equal(esc.level, 1);
  assert.equal(esc.tick(8 * min + 1500, 0).level, 2);
  assert.deepEqual(esc.tick(8 * min + 3000, 0), { level: 3, changed: true, from: 2, reason: '10분 안에 3번째 경보' });
  esc.end(8 * min + 4000);
  esc.start(30 * min);
  assert.equal(esc.tick(30 * min + 5000, 0).changed, false); // 10분 지나 1번째
});

test('3단계 경고: L2 제안에 10초 무응답 → L3, 응답하면 무응답으로는 안 올라감 (L1에서 누른 건 응답 아님)', () => {
  const min = 60_000;
  const make = () => { const e = new Escalator(); e.start(0); e.end(1000); e.start(min); e.tick(min + 1500, 0); return e; };
  const a = make();
  assert.equal(a.level, 2);
  assert.equal(a.tick(min + 1500 + 9900, 0).changed, false);
  assert.deepEqual(a.tick(min + 1500 + 10000, 0), { level: 3, changed: true, from: 2, reason: 'L2 무응답 10초' });

  const b = make();
  b.respond();
  assert.equal(b.tick(min + 1500 + 20000, 0).changed, false);
  assert.equal(b.tick(min + 1500 + 20000, 6).level, 3); // 연속 눈 감음 6초는 그대로 적용

  const c = new Escalator();
  c.start(0); c.respond(); // L1에서 누름
  c.tick(3000, 3);
  assert.equal(c.level, 2);
  assert.equal(c.tick(3000 + 10000, 3).reason, 'L2 무응답 10초');
});

test('ONNX metadata에서 names / imgsz 읽기', () => {
  const enc = new TextEncoder();
  const str = (field, s) => { const b = enc.encode(s); return [(field << 3) | 2, b.length, ...b]; };
  const prop = (k, v) => { const inner = [...str(1, k), ...str(2, v)]; return [(14 << 3) | 2, inner.length, ...inner]; };
  const graph = [(7 << 3) | 2, 5, 1, 2, 3, 4, 5];
  const bytes = new Uint8Array([0x08, 0x09, ...graph, ...prop('names', "{0: 'awake', 1: 'drowsy'}"), ...prop('imgsz', '[320, 320]'), ...prop('end2end', 'True')]);
  const meta = readOnnxMeta(bytes.buffer);
  assert.deepEqual(parseNames(meta.names), { 0: 'awake', 1: 'drowsy' });
  assert.equal(parseImgsz(meta.imgsz), 320);
  assert.equal(meta.end2end, 'True');
  assert.equal(looksLikeOnnx(bytes.buffer), true);
  assert.equal(looksLikeOnnx(enc.encode('<!doctype html><html></html>').buffer), false);
});

test('졸음 클래스 이름 규칙', () => {
  for (const n of ['drowsy', 'Drowsiness', 'sleepy', 'eyes_closed']) assert.equal(isDrowsyName(n), true, n);
  for (const n of ['awake', 'non_drowsy', 'NonDrowsy', 'not_sleepy', 'open_eyes', 'yawn']) assert.equal(isDrowsyName(n), false, n); // 하품은 경보에서 제외
});

import { eyeSquares, clipSquare, rgbaToGrayCHW } from '../src/lib/eyeCrop.js';

test('눈 crop: 한 변 = 눈 사이 거리 × 0.7, 프레임 밖은 잘라냄', () => {
  const [a] = eyeSquares([{ x: 100, y: 200 }, { x: 200, y: 200 }]);
  assert.deepEqual(a, { cx: 100, cy: 200, size: 70 });
  assert.deepEqual(clipSquare(a, 640, 480), { x: 65, y: 165, w: 70, h: 70 });
  assert.deepEqual(clipSquare({ cx: 10, cy: 10, size: 40 }, 640, 480), { x: 0, y: 0, w: 30, h: 30 });
  assert.equal(clipSquare({ cx: -50, cy: 10, size: 40 }, 640, 480), null);
});

test('눈 crop: 흑백 3채널 CHW 0~1', () => {
  const out = new Float32Array(3);
  rgbaToGrayCHW(new Uint8ClampedArray([255, 0, 0, 255]), out);
  assert.deepEqual([...out], Array(3).fill(Math.fround(Math.round(0.299 * 255) / 255)));
});

import { bearing, headingAlongRoute, unwrapAngle } from '../src/lib/heading.js';

test('진행 방향: 경로를 따라 앞쪽 방위각', () => {
  const p = { lat: 37.5665, lng: 126.978 };
  const north = [[37.5665, 126.978], [37.5765, 126.978]];
  const east = [[37.5665, 126.978], [37.5665, 126.988]];
  assert.ok(Math.abs(headingAlongRoute(p, north)) < 0.5);
  assert.ok(Math.abs(headingAlongRoute(p, east) - 90) < 0.5);
  // 경로에서 옆으로 20m 벗어나 있어도 길의 방향을 따름
  assert.ok(Math.abs(headingAlongRoute({ lat: 37.5665, lng: 126.97823 }, north)) < 0.5);
  // 30m 북쪽으로 간 뒤 동쪽으로 꺾이면, 40m 앞은 꺾인 뒤 → 북동쪽 사이
  const turn = [[37.5665, 126.978], [37.56677, 126.978], [37.56677, 126.988]];
  const h = headingAlongRoute(p, turn);
  assert.ok(h > 5 && h < 45, `h=${h}`);
  assert.equal(headingAlongRoute(p, [[37.5665, 126.978]]), null);
  assert.ok(Math.abs(bearing(p, { lat: 37.5665, lng: 126.9 }) - 270) < 0.5);
});

test('회전 각도는 가까운 쪽으로', () => {
  assert.equal(unwrapAngle(350, 10), 370);
  assert.equal(unwrapAngle(10, 350), -10);
  assert.equal(unwrapAngle(720, 90), 810);
});

import { cumulative, pointAt, nextManeuver, sliceFrom } from '../src/lib/simulate.js';

test('가상 주행: 경로를 따라 d미터 지점과 다음 안내', () => {
  const coords = [[37.5665, 126.978], [37.5674, 126.978], [37.5674, 126.9791]]; // 북쪽 100m → 동쪽 약 97m
  const cum = cumulative(coords);
  assert.ok(Math.abs(cum[1] - 100) < 1);
  const mid = pointAt(coords, cum, 50);
  assert.ok(Math.abs(mid.lat - 37.56695) < 1e-5 && mid.lng === 126.978);
  const turned = pointAt(coords, cum, 150);
  assert.ok(Math.abs(turned.lat - 37.5674) < 1e-9 && turned.lng > 126.978);
  assert.deepEqual(pointAt(coords, cum, 1e9), { lat: 37.5674, lng: 126.9791 });
  const man = [{ at: 100, turn: '우회전', modifier: 'right', road: '세종대로' }, { at: 197, turn: '도착', modifier: 'straight', road: '' }];
  assert.deepEqual(nextManeuver(man, 30), { distanceM: 70, turn: '우회전', modifier: 'right', road: '세종대로' });
  assert.equal(nextManeuver(man, 120).turn, '도착');
  assert.equal(nextManeuver(man, 300), null);
});

test('가상 주행: 지나온 길은 빼고 앞으로 갈 길만', () => {
  const coords = [[37.5665, 126.978], [37.5674, 126.978], [37.5674, 126.9791]];
  const cum = cumulative(coords);
  const ahead = sliceFrom(coords, cum, 50);
  assert.equal(ahead.length, 3);
  assert.ok(Math.abs(ahead[0][0] - 37.56695) < 1e-5);
  assert.deepEqual(ahead.slice(1), coords.slice(1));
  assert.equal(sliceFrom(coords, cum, 1e9).length, 1);
});
