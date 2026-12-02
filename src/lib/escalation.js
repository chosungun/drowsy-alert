/**
 * 졸음 3단계 경고 (기준값: alerts.js의 RULES.drowsy, RULES.stepSec)
 *   L1 졸음 징후 : PERCLOS ≥ 70% (최근 2초) → 눈 감음 약 1.5초. 일반 눈 깜빡임(0.1~0.3초)과 구분
 *   L2 미세수면  : 연속 눈 감음 l2Sec(3초), 또는 recentMin(10분) 안에 2번째 L1
 *   L3 수면 위험 : 연속 눈 감음 l3Sec(6초, 얼굴이 보이는 상태), 또는 10분 안에 3번째 이상,
 *                  또는 L2 제안에 noResponseSec(10초) 동안 응답 없음
 *
 * 단계는 L1 → L2 → L3 순서로만 올라간다 (건너뛰기 없음):
 *   경보는 항상 L1로 시작하고, 한 단계에 최소 stepSec초 머문 뒤에야 다음 단계로 간다.
 *   한 번의 경보(에피소드) 안에서 단계는 내려가지 않는다.
 * '연속 눈 감음'은 눈을 감기 시작한 시점부터 잰다 (tick의 closedSec, monitor가 계산).
 * 단계가 바뀔 때마다 이유(reason)를 남긴다 → 디버그 로그.
 * 무응답: Orbit이 묻고 듣는 동안(tick의 hold)에는 10초를 세지 않고, 대화가 대답 없이 끝나면(noResponse) 바로 L3.
 */
import { RULES } from './alerts.js';

export class Escalator {
  constructor(cfg = RULES.drowsy, stepSec = RULES.stepSec) {
    this.cfg = { ...cfg, stepSec };
    this.reset();
  }

  reset() {
    this.starts = [];
    this.current = null;
  }

  get level() {
    return this.current?.level ?? 0;
  }

  /** 경보 ON 시점 → 항상 L1. perclos: 이 순간 PERCLOS 비율(0~1) */
  start(now, perclos) {
    const recentMs = this.cfg.recentMin * 60_000;
    this.starts = this.starts.filter((t) => now - t <= recentMs);
    this.starts.push(now);
    const reason = perclos == null ? 'PERCLOS' : `PERCLOS ${Math.round(perclos * 100)}%`;
    this.current = { start: now, level: 1, maxLevel: 1, recentCount: this.starts.length, changedAt: now, heldMs: 0, lastTick: now, responded: false, noAnswer: false, reason };
    return 1;
  }

  /** L2 제안에 운전자가 응답함 (Orbit 카드를 누름) → 무응답으로는 L3에 가지 않음. L1에서 누른 건 응답으로 치지 않음 */
  respond() {
    if (this.current?.level === 2) this.current.responded = true;
  }

  /** L2 제안을 끝까지 물었는데 대답이 없었음 → 다음 tick에 L3 */
  noResponse() {
    const c = this.current;
    if (c?.level === 2 && !c.responded) c.noAnswer = true;
  }

  /** 지금 상태로 갈 수 있는 다음 단계의 이유 (없으면 null) */
  nextReason(now, closedSec) {
    const c = this.current, cfg = this.cfg;
    const closed = `연속 눈 감음 ${closedSec.toFixed(1)}초`;
    const recent = `${cfg.recentMin}분 안에 ${c.recentCount}번째 경보`;
    if (c.level === 1) {
      if (closedSec >= cfg.l2Sec) return closed;
      if (c.recentCount >= 2) return recent;
    } else if (c.level === 2) {
      if (closedSec >= cfg.l3Sec) return closed;
      if (c.recentCount >= 3) return recent;
      if (!c.responded && c.noAnswer) return 'L2 무응답 (음성·버튼 대답 없음)';
      if (!c.responded && now - c.changedAt - c.heldMs >= cfg.noResponseSec * 1000) return `L2 무응답 ${cfg.noResponseSec}초`;
    }
    return null;
  }

  /**
   * 경보가 이어지는 동안 매 프레임 호출 → 조건이 맞고 지금 단계에 stepSec 이상 머물렀으면 한 단계만 올림
   * closedSec: 얼굴이 보이는 상태로 연속 눈 감은 시간. 없으면 경보가 켜진 뒤 지난 시간
   * hold: Orbit이 묻거나 듣는 중 → 이 시간은 무응답으로 세지 않음
   * @returns {{ level, changed, from?, reason? }}
   */
  tick(now, closedSec, { hold = false } = {}) {
    const c = this.current;
    if (!c) return { level: 0, changed: false };
    if (hold && c.level === 2) c.heldMs += now - c.lastTick;
    c.lastTick = now;
    if (c.level >= 3 || now - c.changedAt < this.cfg.stepSec * 1000) return { level: c.level, changed: false };
    const reason = this.nextReason(now, closedSec ?? (now - c.start) / 1000);
    if (!reason) return { level: c.level, changed: false };
    const from = c.level;
    c.level = c.maxLevel = from + 1;
    c.changedAt = now;
    c.heldMs = 0;
    c.reason = reason;
    return { level: c.level, changed: true, from, reason };
  }

  /** 경보 OFF 시점 → 에피소드 기록 반환 */
  end(now) {
    const c = this.current;
    if (!c) return null;
    this.current = null;
    return { ...c, end: now, duration: (now - c.start) / 1000 };
  }
}
