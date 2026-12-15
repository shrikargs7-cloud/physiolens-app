/**
 * 100Hz IMU Balance Sway & Hand Tremor Engine
 * - Uses browser DeviceMotionEvent / DeviceOrientationEvent on real phones
 * - Falls back seamlessly to realistic 100Hz DSP simulation for laptop/stage demo
 */

export class ImuEngine {
  constructor() {
    this.mode = 'steady'; // 'steady' | 'sway' | 'tremor'
    this.usingLiveSensor = false;
    this.swayHistory = []; // [{x, y}] normalized -1..1
    this.tremorHistory = new Array(120).fill(0);
    this.stabilityScore = 94;
    this.swayAreaCm2 = 1.6;
    this.rmsG = 0.13;
    this.liveAccel = { x: 0, y: 0, z: 0 };
    this.liveOrient = { beta: 0, gamma: 0 };
    this.lpVal = 0;
  }

  setSimMode(mode) {
    this.mode = mode;
    this.usingLiveSensor = false;
  }

  async enableLiveDeviceSensors() {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      const resp = await DeviceMotionEvent.requestPermission();
      if (resp !== 'granted') throw new Error('Motion permission denied');
    }
    window.addEventListener('devicemotion', (ev) => {
      const a = ev.acceleration || ev.accelerationIncludingGravity;
      if (!a) return;
      this.liveAccel = { x: a.x || 0, y: a.y || 0, z: a.z || 0 };
    });
    window.addEventListener('deviceorientation', (ev) => {
      this.liveOrient = { beta: ev.beta || 0, gamma: ev.gamma || 0 };
    });
    this.usingLiveSensor = true;
  }

  step(tSec) {
    let sx = 0;
    let sy = 0;
    let tremorSample = 0;

    if (this.usingLiveSensor) {
      sx = Math.max(-0.9, Math.min(0.9, (this.liveOrient.gamma || 0) / 20));
      sy = Math.max(-0.9, Math.min(0.9, ((this.liveOrient.beta || 0) - 45) / 20));
      const mag = Math.hypot(this.liveAccel.x, this.liveAccel.y, this.liveAccel.z) / 9.81;
      // High-pass approximation for 3-12 Hz tremor
      this.lpVal = 0.85 * this.lpVal + 0.15 * mag;
      tremorSample = Math.max(-1, Math.min(1, (mag - this.lpVal) * 4.5));
    } else if (this.mode === 'steady') {
      sx = 0.10 * Math.sin(tSec * 2.1) + 0.05 * Math.cos(tSec * 3.7);
      sy = 0.09 * Math.cos(tSec * 1.8) + 0.05 * Math.sin(tSec * 4.1);
      tremorSample = 0.12 * Math.sin(tSec * 24) * Math.cos(tSec * 5.2);
    } else if (this.mode === 'sway') {
      sx = 0.52 * Math.sin(tSec * 1.7) + 0.18 * Math.cos(tSec * 3.1);
      sy = 0.44 * Math.cos(tSec * 1.4) + 0.15 * Math.sin(tSec * 2.8);
      tremorSample = 0.20 * Math.sin(tSec * 22);
    } else {
      // Tremor burst 3-12Hz
      sx = 0.18 * Math.sin(tSec * 3.5);
      sy = 0.16 * Math.cos(tSec * 3.2);
      tremorSample = 0.78 * Math.sin(tSec * 44) * (0.65 + 0.35 * Math.sin(tSec * 7.5));
    }

    this.swayHistory.push({ x: sx, y: sy });
    if (this.swayHistory.length > 48) this.swayHistory.shift();

    this.tremorHistory.push(tremorSample);
    if (this.tremorHistory.length > 120) this.tremorHistory.shift();

    // Compute metrics
    let varSum = 0;
    for (const p of this.swayHistory) varSum += p.x * p.x + p.y * p.y;
    const meanR2 = varSum / Math.max(1, this.swayHistory.length);
    this.swayAreaCm2 = Math.max(0.6, +(1.2 + meanR2 * 18.5).toFixed(1));

    let sqSum = 0;
    for (const v of this.tremorHistory) sqSum += v * v;
    const rmsRaw = Math.sqrt(sqSum / this.tremorHistory.length);
    this.rmsG = +(0.08 + rmsRaw * 0.65).toFixed(2);

    const penalty = (this.swayAreaCm2 - 1.2) * 3.8 + Math.max(0, this.rmsG - 0.16) * 65;
    this.stabilityScore = Math.max(35, Math.min(99, Math.round(98 - penalty)));

    return {
      swayHistory: this.swayHistory,
      tremorHistory: this.tremorHistory,
      swayAreaCm2: this.swayAreaCm2,
      rmsG: this.rmsG,
      stabilityScore: this.stabilityScore,
      status: this.rmsG > 0.32 ? 'TREMOR BURST' : (this.swayAreaCm2 > 4.2 ? 'HIGH SWAY' : 'STEADY'),
    };
  }
}
