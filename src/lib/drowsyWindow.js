/**
 * 프레임 단위 판정(졸음/정상/얼굴없음) → 최근 N초 졸음 비율 → 경보 ON/OFF (히스테리시스)
 *
 * - 시간 기준 윈도우: FPS가 달라도 "최근 1.5초"의 의미가 같다.
 * - 얼굴 없음(null)은 기록하지 않는다 → 이전 상태 유지.
 * - 윈도우가 minCoverage(70%) 이상 채워졌을 때만 ON 판단 → 시작 직후/눈 깜빡임(0.2초)에 울리지 않음.
 * - ON ≥ onRatio, OFF ≤ offRatio 로 기준을 나눠 경보가 깜빡거리지 않게 한다.
 */
export class DrowsyWindow {
  constructor(opts = {}) {
    this.windowSec = 1.5;
    this.onRatio = 0.7;
    this.offRatio = 0.3;
    this.minCoverage = 0.7;
    this.configure(opts);
    this.reset();
  }

  configure({ windowSec, onRatio, offRatio, minCoverage } = {}) {
    if (windowSec != null) this.windowSec = windowSec;
    if (onRatio != null) this.onRatio = onRatio;
    if (offRatio != null) this.offRatio = offRatio;
    if (minCoverage != null) this.minCoverage = minCoverage;
  }

  reset() {
    this.hist = [];
    this.drowsyCount = 0;
    this.alarm = false;
  }

  /**
   * @param {boolean|null} state true=졸음, false=정상, null=얼굴 없음
   * @param {number} now ms (performance.now())
   */
  push(state, now) {
    if (state === true || state === false) {
      this.hist.push({ t: now, s: state ? 1 : 0 });
      this.drowsyCount += state ? 1 : 0;
    }
    const win = this.windowSec * 1000;
    while (this.hist.length && this.hist[0].t < now - win) this.drowsyCount -= this.hist.shift().s;

    const n = this.hist.length;
    const ratio = n ? this.drowsyCount / n : 0;
    const coverage = n >= 2 ? Math.min(1, (now - this.hist[0].t) / win) : 0;

    let changed = null;
    if (!this.alarm && coverage >= this.minCoverage && ratio >= this.onRatio) {
      this.alarm = true;
      changed = 'on';
    } else if (this.alarm && n && ratio <= this.offRatio) {
      this.alarm = false;
      changed = 'off';
    }
    return { ratio, coverage, samples: n, alarm: this.alarm, changed };
  }
}
