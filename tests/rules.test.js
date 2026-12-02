import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RuleEngine } from '../src/lib/rules.js';
import { eyeCenters, yawFromMatrix } from '../src/lib/faceGeom.js';

/** 0초부터 dt간격(초)으로 sec초 동안 같은 얼굴을 넣고 마지막 결과를 돌려줌 */
function run(eng, face, sec, from = 0, dt = 0.05) {
  let r;
  const n = Math.round(sec / dt);
  for (let i = 0; i <= n; i++) r = eng.push(face, Math.round((from + i * dt) * 1000));
  return r;
}
const FRONT = { yaw: 0 };

test('화면 이탈: 3초 미만 0 → 3초 L2 → 5초 L3, 얼굴이 돌아오면 바로 0', () => {
  const e = new RuleEngine();
  run(e, FRONT, 1);
  assert.equal(run(e, null, 2.9, 1.05).gaze, 0);
  assert.equal(run(e, null, 0.15, 3.95).gaze, 2); // 1.05초부터 이탈 → 4.1초 시점 3.05초
  assert.equal(run(e, null, 1.85, 4.15).gaze, 2); // 6.0초 시점 4.95초
  assert.equal(run(e, null, 0.1, 6.05).gaze, 3); // 6.15초 시점 5.1초
  assert.equal(e.push(FRONT, 6200).gaze, 0);
});

test('화면 이탈: 처음부터 얼굴이 없어도 3초 뒤 L2', () => {
  const e = new RuleEngine();
  assert.equal(run(e, null, 3.0).gaze, 2);
});

test('고개 돌림: 30° 이상 2초 유지해야 L1, 짧게 돌렸다 오면 0', () => {
  const e = new RuleEngine();
  assert.equal(run(e, { yaw: 35 }, 1.5).headturn, 0);
  assert.equal(run(e, FRONT, 1, 1.55).headturn, 0);
  assert.equal(run(e, { yaw: -40 }, 1.9, 2.6).headturn, 0);
  assert.equal(run(e, { yaw: -40 }, 0.2, 4.55).headturn, 1); // 2.15초
  assert.equal(run(e, { yaw: 25 }, 0.5, 4.8).headturn, 0); // 30° 미만으로 돌아옴
});

test('고개 돌림: 0.3초 미만으로 잠깐 기준 아래로 흔들려도 이어진 것으로 봄', () => {
  const e = new RuleEngine();
  run(e, { yaw: 33 }, 1.2);
  run(e, { yaw: 28 }, 0.2, 1.25);
  assert.equal(run(e, { yaw: 33 }, 0.6, 1.5).headturn, 1); // 시작부터 2.1초
});

test('얼굴 기하: 눈 중심 · yaw', () => {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  Object.assign(lm, {
    33: { x: 0.3, y: 0.4 }, 133: { x: 0.4, y: 0.4 }, 362: { x: 0.6, y: 0.4 }, 263: { x: 0.7, y: 0.42 },
  });
  const [l, r] = eyeCenters(lm, 1000, 1000);
  assert.deepEqual([Math.round(l.x), Math.round(l.y), Math.round(r.x), Math.round(r.y)], [350, 400, 650, 410]);
  const rad = (35 * Math.PI) / 180;
  // y축 회전 35° (열 우선 4×4)
  const m = [Math.cos(rad), 0, -Math.sin(rad), 0, 0, 1, 0, 0, Math.sin(rad), 0, Math.cos(rad), 0, 0, 0, -40, 1];
  assert.ok(Math.abs(yawFromMatrix(m) - 35) < 1e-9);
  assert.equal(yawFromMatrix(null), null);
});
