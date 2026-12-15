/**
 * Dual-Mode Pose Engine for PhysioLens
 * - Mode 1: Interactive Stage Simulator (instant zero-permission demo with articulated 33-pt skeleton)
 * - Mode 2: Real On-Device MediaPipe PoseLandmarker via WebGPU/WASM + getUserMedia front camera
 */

const MEDIAPIPE_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/+esm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export class PoseEngine {
  constructor() {
    this.mode = 'sim'; // 'sim' | 'camera'
    this.faultMode = 'clean'; // 'clean' | 'shoulder' | 'shallow' | 'spine'
    this.protocol = 'knee';
    this.poseLandmarker = null;
    this.stream = null;
    this.lastVideoTime = -1;
    this.inferenceMs = 11.2;
  }

  setProtocol(protocol) {
    this.protocol = protocol;
  }

  setFaultMode(fault) {
    this.faultMode = fault;
  }

  async enableCamera(videoEl) {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    this.stream = stream;
    videoEl.srcObject = stream;
    await videoEl.play();

    if (!this.poseLandmarker) {
      const vision = await import(MEDIAPIPE_CDN);
      const { PoseLandmarker, FilesetResolver } = vision;
      const fileset = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
      );
      this.poseLandmarker = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
      });
    }
    this.mode = 'camera';
  }

  disableCamera(videoEl) {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (videoEl) videoEl.srcObject = null;
    this.mode = 'sim';
  }

  getSimulatedLandmarks(tSec) {
    // Returns normalized [0..1] 33-point-compatible landmark map for key joints
    const cycle = 0.5 - 0.5 * Math.cos(tSec * 1.65); // 0..1 rep oscillation
    const depth = this.faultMode === 'shallow' ? cycle * 0.42 : cycle;
    const squatDrop = this.protocol === 'knee' ? depth * 0.14 : 0;

    const shRaise = this.protocol === 'shoulder' ? depth * 0.24 : 0;
    const lShHike = this.faultMode === 'shoulder' ? -0.055 : 0; // negative y is higher up
    const spineLeanX = this.faultMode === 'spine' ? 0.13 : 0;

    const cx = 0.5;
    const hipY = 0.44 + squatDrop * 0.85;
    const shY = 0.24 + squatDrop * 0.85;
    const headY = 0.13 + squatDrop * 0.85;

    const kneeOut = this.protocol === 'knee' ? depth * 0.065 : 0;

    const lm = new Array(33).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));

    lm[0] = { x: cx + spineLeanX * 1.1, y: headY, z: 0, visibility: 0.99 };
    lm[7] = { x: cx - 0.03 + spineLeanX, y: headY, z: 0, visibility: 0.99 };
    lm[8] = { x: cx + 0.03 + spineLeanX, y: headY, z: 0, visibility: 0.99 };

    // Left / Right Shoulders (11 / 12)
    lm[11] = { x: cx - 0.12 + spineLeanX * 0.7, y: shY + lShHike, z: 0, visibility: 0.99 };
    lm[12] = { x: cx + 0.12 + spineLeanX * 0.7, y: shY + 0.005, z: 0, visibility: 0.99 };

    // Elbows (13 / 14) & Wrists (15 / 16)
    lm[13] = { x: lm[11].x - 0.08, y: lm[11].y + 0.10 - shRaise * 1.15, z: -0.05, visibility: 0.99 };
    lm[15] = { x: lm[13].x - 0.05, y: lm[13].y + 0.08 - shRaise * 1.4, z: -0.08, visibility: 0.99 };
    lm[14] = { x: lm[12].x + 0.08, y: lm[12].y + 0.10 - shRaise * 1.15, z: -0.05, visibility: 0.99 };
    lm[16] = { x: lm[14].x + 0.05, y: lm[14].y + 0.08 - shRaise * 1.4, z: -0.08, visibility: 0.99 };

    // Hips (23 / 24)
    lm[23] = { x: cx - 0.075, y: hipY, z: 0, visibility: 0.99 };
    lm[24] = { x: cx + 0.075, y: hipY, z: 0, visibility: 0.99 };

    // Knees (25 / 26) — z depth shifts forward during squat so 3D angle bends cleanly
    const kneeZ = this.protocol === 'knee' ? -depth * 0.22 : 0;
    lm[25] = { x: cx - 0.085 - kneeOut, y: 0.60 + squatDrop * 0.3, z: kneeZ, visibility: 0.99 };
    lm[26] = { x: cx + 0.085 + kneeOut, y: 0.60 + squatDrop * 0.3, z: kneeZ, visibility: 0.99 };

    // Ankles (27 / 28)
    lm[27] = { x: cx - 0.08, y: 0.77, z: 0.02, visibility: 0.99 };
    lm[28] = { x: cx + 0.08, y: 0.77, z: 0.02, visibility: 0.99 };

    return { landmarks: lm, worldLandmarks: lm, inferenceMs: 9.8 + (Math.sin(tSec * 3) * 0.9) };
  }

  detectFrame(videoEl, tSec) {
    if (this.mode === 'camera' && this.poseLandmarker && videoEl.readyState >= 2) {
      const t0 = performance.now();
      const nowVideoMs = Math.round(videoEl.currentTime * 1000);
      if (nowVideoMs !== this.lastVideoTime) {
        this.lastVideoTime = nowVideoMs;
        const result = this.poseLandmarker.detectForVideo(videoEl, performance.now());
        this.inferenceMs = Math.max(4, performance.now() - t0);
        if (result.landmarks && result.landmarks.length > 0) {
          return {
            landmarks: result.landmarks[0],
            worldLandmarks: result.worldLandmarks?.[0] || result.landmarks[0],
            inferenceMs: this.inferenceMs,
            fromCamera: true,
          };
        }
      }
      return { landmarks: null, worldLandmarks: null, inferenceMs: this.inferenceMs, fromCamera: true };
    }

    const sim = this.getSimulatedLandmarks(tSec);
    return { ...sim, fromCamera: false };
  }
}
