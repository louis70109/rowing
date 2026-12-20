// Input: phone gyroscope, keyboard and touch all become the same two actions:
//   { type: 'stroke', power }  - a row stroke in the race, an attack in a fight
//   { type: 'block', down }    - hold to block in a fight

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Turns gyroscope rotation speed (deg/s) into strokes.
 * One back-and-forth swing of the phone gives one stroke. The stroke fires when
 * the swing speed passes its peak. A harder swing gives a stronger stroke.
 */
export class StrokeDetector {
  constructor({ on = 110, off = 55, drop = 0.8, full = 450, maxHold = 0.4 } = {}) {
    Object.assign(this, { on, off, drop, full, maxHold });
    this.armed = false;
    this.cooling = false;
    this.peak = 0;
    this.since = 0;
  }

  /** `rate` is the rotation speed in deg/s, `t` is time in seconds. Returns power (0.25..1) or null. */
  push(rate, t) {
    if (this.cooling) {
      if (rate < this.off) this.cooling = false;
      return null;
    }
    if (!this.armed) {
      if (rate >= this.on) {
        this.armed = true;
        this.peak = rate;
        this.since = t;
      }
      return null;
    }
    if (rate > this.peak) this.peak = rate;
    if (rate < this.peak * this.drop || t - this.since > this.maxHold) {
      const power = clamp(0.25 + (0.75 * (this.peak - this.on)) / (this.full - this.on), 0.25, 1);
      this.armed = false;
      this.cooling = true;
      this.peak = 0;
      return power;
    }
    return null;
  }
}

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export class Input {
  constructor() {
    this.listeners = new Set();
    this.enabled = false; // the game turns this on during a race or a fight
    this.motion = 'idle'; // idle | active | denied | unsupported
    this.detector = new StrokeDetector();
    this._onMotion = this._onMotion.bind(this);
    this._motionSeen = null;
    window.addEventListener('keydown', (e) => this._onKey(e, true));
    window.addEventListener('keyup', (e) => this._onKey(e, false));
    window.addEventListener('blur', () => this.emit({ type: 'block', down: false }));
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(action) {
    if (!this.enabled) return;
    for (const fn of this.listeners) fn(action);
  }

  /**
   * Start the gyroscope. Call it inside a tap or click handler: iOS only shows
   * its permission prompt after a user gesture. Resolves to the new motion state.
   */
  async enableMotion() {
    if (this.motion === 'active') return this.motion;
    const DME = window.DeviceMotionEvent;
    if (!DME) return (this.motion = 'unsupported');
    if (typeof DME.requestPermission === 'function') {
      try {
        // Only an answer of "denied" stops us. Some browsers answer "prompt" and still send data.
        if ((await DME.requestPermission()) === 'denied') return (this.motion = 'denied');
      } catch {
        return (this.motion = 'denied');
      }
    }
    window.addEventListener('devicemotion', this._onMotion);
    // Desktop browsers fire one event with empty values. Wait for real data.
    const seen = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 1000);
      this._motionSeen = () => {
        clearTimeout(timer);
        resolve(true);
      };
    });
    this._motionSeen = null;
    return (this.motion = seen ? 'active' : 'unsupported');
  }

  /** Stop listening to the gyroscope, for the button mode. */
  disableMotion() {
    window.removeEventListener('devicemotion', this._onMotion);
    this.motion = 'idle';
  }

  _onMotion(e) {
    const r = e.rotationRate;
    if (!r || r.alpha == null || r.beta == null || r.gamma == null) return;
    if (this._motionSeen) this._motionSeen();
    const speed = Math.hypot(r.alpha, r.beta, r.gamma);
    const power = this.detector.push(speed, performance.now() / 1000);
    if (power != null) this.emit({ type: 'stroke', power });
  }

  _onKey(e, down) {
    if (TYPING.has(e.target?.tagName)) return;
    if (e.key === ' ' || e.key === 'Enter') {
      if (!this.enabled) return;
      e.preventDefault();
      if (down && !e.repeat) this.emit({ type: 'stroke', power: 0.85 });
    } else if (e.key === 'Shift' || e.key === 'b' || e.key === 'B') {
      if (this.enabled) this.emit({ type: 'block', down });
    }
  }
}
