/**
 * 학습 없이 얼굴 랜드마크 규칙으로 판정하는 감지 항목 (기준값: alerts.js의 RULES)
 *   gaze      화면 이탈 — 얼굴이 away.l2Sec초 이상 안 보이면 L2 '전방을 봐 주세요', away.l3Sec초 이상이면 L3
 *   headturn  고개 돌림 — |yaw| ≥ headTurn.yawDeg 가 headTurn.holdSec초 이상 이어지면 L1 (돌아오면 0)
 * push()를 프레임마다 부르면 항목별 단계를 돌려준다.
 */
import { RULES } from './alerts.js';

export const RULE_KEYS = ['gaze', 'headturn'];

/** 기준을 넘은 상태가 이어진 시간 (graceSec 미만으로 잠깐 떨어지는 건 이어진 것으로 봄) */
class Hold {
  constructor() { this.start = null; this.last = 0; }
  update(on, now, graceMs) {
    if (on) { this.start ??= now; this.last = now; }
    else if (now - this.last > graceMs) this.start = null;
    // 유예 중에는 시간이 늘지 않음 (기준을 실제로 넘은 마지막 순간까지만 셈)
    return this.start === null ? 0 : (this.last - this.start) / 1000;
  }
  reset() { this.start = null; this.last = 0; }
}

export class RuleEngine {
  constructor(cfg = RULES) {
    this.cfg = cfg;
    this.reset();
  }

  reset() {
    this.missingSince = null;
    this.turn = new Hold();
  }

  /**
   * @param {{yaw:number|null}|null} face  null = 얼굴 없음
   * @param {number} now ms (performance.now())
   * @returns {{ gaze:0|2|3, headturn:0|1, awaySec:number, turnSec:number }}
   */
  push(face, now) {
    const c = this.cfg;

    // 화면 이탈
    if (face) this.missingSince = null;
    else this.missingSince ??= now;
    const awaySec = this.missingSince === null ? 0 : (now - this.missingSince) / 1000;
    const gaze = awaySec >= c.away.l3Sec ? 3 : awaySec >= c.away.l2Sec ? 2 : 0;

    // 고개 돌림 (얼굴이 안 보이면 화면 이탈이 맡음)
    const turned = !!face && face.yaw != null && Math.abs(face.yaw) >= c.headTurn.yawDeg;
    if (!face) this.turn.reset();
    const turnSec = face ? this.turn.update(turned, now, c.graceSec * 1000) : 0;
    const headturn = turnSec >= c.headTurn.holdSec ? 1 : 0;

    return { gaze, headturn, awaySec, turnSec };
  }
}
