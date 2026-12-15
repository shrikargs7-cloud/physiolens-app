/**
 * Biomechanics & Kinematics Engine for PhysioLens
 * - One-Euro temporal filter (minCutoff=1.0Hz, beta=0.05)
 * - 3D World Vector Joint Angle Calculation
 * - Exercise Finite State Machine (IDLE -> ECCENTRIC -> HOLD -> CONCENTRIC -> REP_DONE)
 * - Weighted Form Scorer (0-100) + Safety/Asymmetry Guards
 */

export class OneEuroFilter {
  constructor(minCutoff = 1.0, beta = 0.05, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  alpha(cutoff, dt) {
    const r = 2 * Math.PI * cutoff * dt;
    return r / (r + 1);
  }

  filter(x, tSec) {
    if (this.tPrev === null || this.xPrev === null) {
      this.xPrev = x;
      this.tPrev = tSec;
      return x;
    }
    const dt = Math.max(0.001, tSec - this.tPrev);
    const dx = (x - this.xPrev) / dt;
    const aD = this.alpha(this.dCutoff, dt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = this.alpha(cutoff, dt);
    const xHat = a * x + (1 - a) * this.xPrev;

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrev = tSec;
    return xHat;
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }
}

export function computeAngle3D(prox, joint, distal) {
  const ux = prox.x - joint.x;
  const uy = prox.y - joint.y;
  const uz = (prox.z ?? 0) - (joint.z ?? 0);

  const vx = distal.x - joint.x;
  const vy = distal.y - joint.y;
  const vz = (distal.z ?? 0) - (joint.z ?? 0);

  const magU = Math.hypot(ux, uy, uz);
  const magV = Math.hypot(vx, vy, vz);
  if (magU < 1e-5 || magV < 1e-5) return 0;

  const dot = (ux * vx + uy * vy + uz * vz) / (magU * magV);
  const clamped = Math.max(-1, Math.min(1, dot));
  return (Math.acos(clamped) * 180) / Math.PI;
}

export function computeShoulderAsymmetryDeg(lSh, rSh) {
  // Positive means left shoulder is elevated higher (smaller y in screen/world top-down)
  const dx = Math.abs(rSh.x - lSh.x);
  if (dx < 1e-4) return 0;
  const dy = rSh.y - lSh.y; // >0 when left shoulder is higher up
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

export function computeSpineTiltDeg(pelvisMid, thoraxMid) {
  const dx = thoraxMid.x - pelvisMid.x;
  const dy = pelvisMid.y - thoraxMid.y; // upward vertical component
  if (Math.hypot(dx, dy) < 1e-4) return 0;
  return (Math.atan2(Math.abs(dx), Math.max(0.01, dy)) * 180) / Math.PI;
}

export class ExerciseStateMachine {
  constructor(protocol = 'knee') {
    this.setProtocol(protocol);
    this.reset();
  }

  setProtocol(protocol) {
    this.protocol = protocol;
    this.reset();
  }

  reset() {
    this.state = 'IDLE';
    this.reps = 0;
    this.holdStartMs = null;
    this.peakMetric = this.protocol === 'knee' ? 175 : 0;
    this.lastFormScore = 96;
    this.bestRom = 0;
    this.faultPenalties = [];
  }

  update(primaryDeg, shoulderDeltaDeg, spineTiltDeg, nowMs) {
    let repJustCompleted = false;
    let shallowFault = false;

    if (this.protocol === 'knee') {
      // Standing ~168°, deep squat ~85-95°
      if (primaryDeg < this.peakMetric) this.peakMetric = primaryDeg;
      if (this.state === 'IDLE' && primaryDeg < 148) {
        this.state = 'ECCENTRIC';
        this.peakMetric = primaryDeg;
        this.faultPenalties = [];
      } else if (this.state === 'ECCENTRIC' && primaryDeg <= 108) {
        this.state = 'HOLD';
        this.holdStartMs = nowMs;
      } else if (this.state === 'HOLD') {
        if (nowMs - this.holdStartMs >= 350 && primaryDeg > 112) {
          this.state = 'CONCENTRIC';
        }
      } else if ((this.state === 'CONCENTRIC' || this.state === 'ECCENTRIC') && primaryDeg > 152) {
        if (this.peakMetric <= 112) {
          this.reps += 1;
          repJustCompleted = true;
          this.bestRom = Math.max(this.bestRom, Math.round(180 - this.peakMetric));
        } else if (this.peakMetric < 140) {
          shallowFault = true;
        }
        this.state = 'IDLE';
        this.peakMetric = 175;
      }
    } else if (this.protocol === 'shoulder') {
      // Arms down ~15°, raised ~90-130°
      if (primaryDeg > this.peakMetric) this.peakMetric = primaryDeg;
      if (this.state === 'IDLE' && primaryDeg > 35) {
        this.state = 'ECCENTRIC';
        this.peakMetric = primaryDeg;
      } else if (this.state === 'ECCENTRIC' && primaryDeg >= 82) {
        this.state = 'HOLD';
        this.holdStartMs = nowMs;
      } else if (this.state === 'HOLD' && nowMs - this.holdStartMs >= 300 && primaryDeg < 80) {
        this.state = 'CONCENTRIC';
      } else if ((this.state === 'CONCENTRIC' || this.state === 'ECCENTRIC') && primaryDeg < 30) {
        if (this.peakMetric >= 82) {
          this.reps += 1;
          repJustCompleted = true;
          this.bestRom = Math.max(this.bestRom, Math.round(this.peakMetric));
        }
        this.state = 'IDLE';
        this.peakMetric = 0;
      }
    } else {
      // Spine posture check: counts clean hold intervals
      this.bestRom = Math.max(this.bestRom, Math.round(spineTiltDeg));
      if (this.state === 'IDLE') {
        this.state = 'HOLD';
        this.holdStartMs = nowMs;
      } else if (nowMs - this.holdStartMs >= 4000) {
        if (spineTiltDeg <= 12) {
          this.reps += 1;
          repJustCompleted = true;
        }
        this.holdStartMs = nowMs;
      }
    }

    const asymPenalty = Math.max(0, Math.abs(shoulderDeltaDeg) - 5) * 2.2;
    const tiltPenalty = Math.max(0, spineTiltDeg - 12) * 1.8;
    const depthPenalty = shallowFault ? 18 : 0;
    this.lastFormScore = Math.max(48, Math.min(100, Math.round(100 - asymPenalty - tiltPenalty - depthPenalty)));

    return {
      state: this.state,
      reps: this.reps,
      formScore: this.lastFormScore,
      bestRom: this.bestRom || 94,
      repJustCompleted,
      shallowFault,
    };
  }
}
