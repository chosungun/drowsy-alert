/** 대시보드 시연용 샘플 주행 (sample: true 로 표시되어 화면에 '샘플' 배지가 붙음) */
import { BEHAVIORS } from './behaviors.js';
import { computeScore, correctionRate, behaviorCounts } from './scoring.js';

const PLACES = [['집', 12.4], ['회사', 18.2], ['본가', 166.8], ['마트', 4.1], ['헬스장', 6.3]];

export function makeSampleDrives(profileId, n = 9, now = Date.now()) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const drives = [];
  for (let i = 0; i < n; i++) {
    const start = now - Math.floor((i / n) * 7 * 86400_000) - Math.floor(rnd() * 3600_000) - 3600_000;
    const [name, km] = PLACES[Math.floor(rnd() * PLACES.length)];
    const durationSec = Math.round((km / 45) * 3600 + rnd() * 600);
    const events = [];
    const k = Math.floor(rnd() * 4);
    for (let j = 0; j < k; j++) {
      const b = rnd() < 0.55 ? 'drowsy' : BEHAVIORS[1 + Math.floor(rnd() * 3)].key;
      const maxLevel = rnd() < 0.6 ? 1 : rnd() < 0.7 ? 2 : 3;
      // 실제 규칙과 맞춤: 2단계는 3초 이상, 3단계는 6초 이상 지속
      const duration = +([0, 1, 3, 6][maxLevel] + rnd() * (maxLevel === 1 ? 2 : 3)).toFixed(1);
      const t = Math.round(rnd() * durationSec);
      events.push({ t, behavior: b, maxLevel, duration, corrected: duration <= 5, reason: ['', '졸음 감지', '3초 지속', '6초 지속'][maxLevel], clock: new Date(start + t * 1000).toISOString() });
    }
    events.sort((a, b) => a.t - b.t);
    const samples = [];
    for (let t = 1; t < durationSec; t += Math.max(1, Math.round(durationSec / 600))) {
      const ev = events.find((e) => t >= e.t && t <= e.t + e.duration);
      samples.push({ t, ratio: ev ? 0.75 + rnd() * 0.25 : rnd() * 0.15, level: ev ? ev.maxLevel : 0, face: rnd() > 0.02 });
    }
    drives.push({
      id: `s${start}`, profileId, sample: true, startedAt: new Date(start).toISOString(), durationSec,
      destination: { name, address: '', distanceKm: km }, events, samples, faceRate: 0.98,
      score: computeScore(events), correctionRate: correctionRate(events), counts: behaviorCounts(events),
      maxLevel: events.reduce((m, e) => Math.max(m, e.maxLevel), 0),
    });
  }
  return drives;
}
