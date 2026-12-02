/**
 * 안전 점수·교정률·민감도 업데이트 제안
 *   점수   = 100 − Σ(단계별 감점 × 행동 가중치), 0~100
 *   교정   = 경고 후 5초 안에 정상으로 돌아온 경우
 */
import { levelText } from './levels.js';
import { BEHAVIORS, BEHAVIOR } from './behaviors.js';

const LEVEL_PENALTY = { 1: 2, 2: 5, 3: 10 };
const WEIGHT = { drowsy: 1.5, phone: 1.2 };
export const CORRECT_SEC = 5;

export function computeScore(events) {
  const penalty = events.reduce((s, e) => s + LEVEL_PENALTY[e.maxLevel] * (WEIGHT[e.behavior] ?? 1), 0);
  return Math.max(0, Math.min(100, Math.round(100 - penalty)));
}

export function correctionRate(events) {
  return events.length ? events.filter((e) => e.corrected).length / events.length : 1;
}

export function grade(score) {
  if (score >= 85) return { label: '안정적', cls: 'good' };
  if (score >= 70) return { label: '보통', cls: 'warn' };
  return { label: '주의 필요', cls: 'bad' };
}

export function behaviorCounts(events) {
  const c = Object.fromEntries(BEHAVIORS.map((b) => [b.key, 0]));
  events.forEach((e) => c[e.behavior]++);
  return c;
}

/** 이번 주행 결과 → 민감도 상향 제안 (안전을 위해 자동으로 낮추지는 않음)
 *  ruleKeys: 규칙(고정 기준값)으로 감지한 행동 — 민감도와 상관없으므로 제안하지 않음 */
export function suggestUpdates(profile, drive, ruleKeys = new Set()) {
  const out = [];
  const counts = behaviorCounts(drive.events);
  for (const b of BEHAVIORS) {
    if (b.rule || ruleKeys.has(b.key)) continue;
    const evs = drive.events.filter((e) => e.behavior === b.key);
    if (!evs.length) continue;
    const from = profile.sensitivity[b.key];
    const reachedL3 = evs.some((e) => e.maxLevel === 3);
    const slow = evs.filter((e) => !e.corrected).length;
    if ((reachedL3 || counts[b.key] >= 3 || slow >= 2) && from < 10) {
      const reason = reachedL3 ? `${levelText(3, b.key).name}까지 이어졌어요` : counts[b.key] >= 3 ? `${counts[b.key]}회 반복됐어요` : '경고 후 교정이 늦었어요';
      out.push({ behavior: b.key, name: BEHAVIOR[b.key].name, from, to: from + 1, reason });
    }
  }
  return out;
}

/** 여러 주행 요약 */
export function summarize(drives) {
  const events = drives.flatMap((d) => d.events);
  return {
    count: drives.length,
    avgScore: drives.length ? Math.round(drives.reduce((s, d) => s + d.score, 0) / drives.length) : null,
    totalSec: drives.reduce((s, d) => s + d.durationSec, 0),
    totalKm: drives.reduce((s, d) => s + (d.destination?.distanceKm || 0), 0),
    events: events.length,
    correction: correctionRate(events),
    counts: behaviorCounts(events),
  };
}

/** 최근 n일 날짜별 평균 점수 */
export function dailyScores(drives, days = 7, now = new Date()) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = d.toDateString();
    const ds = drives.filter((x) => new Date(x.startedAt).toDateString() === key);
    out.push({ date: d, score: ds.length ? Math.round(ds.reduce((s, x) => s + x.score, 0) / ds.length) : null });
  }
  return out;
}
