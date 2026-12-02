import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, paramsFor, message } from '../src/lib/behaviors.js';
import { josa } from '../src/lib/josa.js';
import { computeScore, correctionRate, suggestUpdates, grade } from '../src/lib/scoring.js';

test('클래스 이름 → 행동 분류', () => {
  const cases = { awake: null, drowsy: 'drowsy', non_drowsy: null, eyes_closed: 'drowsy', open_eyes: null, yawn: null,
    phone: 'phone', texting_right: 'phone', talking_on_phone: 'phone', safe_driving: null, normal: null,
    drinking: 'food', eating: 'food', smoking: 'smoke', reaching_behind: 'look_back', hair_and_makeup: 'inattentive', distracted: 'gaze' };
  for (const [name, want] of Object.entries(cases)) assert.equal(classify(name), want, name);
});

test('민감도 6 = 기본값(1.5초, 70%), 민감할수록 짧고 낮아짐', () => {
  assert.deepEqual(paramsFor(6), { windowSec: 2, onRatio: 0.7, offRatio: 0.3 });
  const hi = paramsFor(10), lo = paramsFor(1);
  assert.ok(hi.windowSec < 2 && hi.onRatio < 0.7);
  assert.ok(lo.windowSec > 2 && lo.onRatio > 0.7);
  assert.deepEqual(paramsFor(9, true), paramsFor(10)); // 민감 모드 +2, 최대 10
  // 가장 민감해도 눈 깜빡임(0.2초)은 ON 기준을 넘지 못함
  assert.ok(0.2 / hi.windowSec < hi.onRatio);
});

test('조사', () => {
  assert.equal(josa('엄마', '으로/로'), '엄마로');
  assert.equal(josa('지민', '으로/로'), '지민으로');
  assert.equal(josa('서울', '으로/로'), '서울로');
  assert.equal(josa('졸음', '이/가'), '졸음이');
  assert.equal(josa('흡연', '이/가'), '흡연이');
  assert.equal(josa('휴대폰 사용', '이/가'), '휴대폰 사용이');
  assert.equal(josa('아빠', '이/가'), '아빠가');
});

test('안내 문구 스타일', () => {
  assert.match(message(1, 'drowsy'), /눈꺼풀이 무거워/);
  assert.match(message(2, 'phone'), /휴대폰 사용이 계속/);
  assert.match(message(1, 'drowsy', { style: 'friendly', driverName: '엄마' }), /^엄마님, /);
  assert.ok(message(3, 'drowsy', { style: 'concise' }).length < 20);
});

test('점수·교정률·민감도 제안', () => {
  const ev = (behavior, maxLevel, duration) => ({ behavior, maxLevel, duration, corrected: duration <= 5 });
  assert.equal(computeScore([]), 100);
  assert.equal(computeScore([ev('drowsy', 3, 8)]), 85);
  assert.equal(computeScore(Array(30).fill(ev('drowsy', 3, 8))), 0);
  assert.equal(correctionRate([ev('drowsy', 1, 2), ev('drowsy', 2, 7)]), 0.5);
  assert.equal(correctionRate([]), 1);
  assert.equal(grade(90).label, '안정적');
  const profile = { sensitivity: { drowsy: 6, phone: 6, gaze: 5, food: 5, inattentive: 5, look_back: 5, smoke: 5 } };
  const s = suggestUpdates(profile, { events: [ev('drowsy', 3, 8), ev('phone', 1, 2)] });
  assert.deepEqual(s.map((x) => [x.behavior, x.from, x.to]), [['drowsy', 6, 7]]);
  assert.deepEqual(suggestUpdates({ sensitivity: { ...profile.sensitivity, drowsy: 10 } }, { events: [ev('drowsy', 3, 8)] }), []);
});
