# PhysioLens — On-Device Smartphone Rehab & Posture Coach (PWA Prototype)

**Live Hosted Demo:** `https://shrikargs7-cloud.github.io/physiolens-app/`

PhysioLens turns any smartphone into an offline, real-time physiotherapy & posture coach:
- **60 FPS On-Device Pose AI:** Supports both an interactive **Stage Simulator** (zero camera permission needed for instant judging) and **Live Camera Mode** powered by **MediaPipe Tasks Vision `PoseLandmarker`** (WebGPU/WASM) with One-Euro temporal filtering and 3D world-vector joint angles.
- **Deterministic English + Hinglish Voice Coach:** `5°` deadband + `300ms` hysteresis + `Priority Arbitrator (Safety > Form > Praise)` + `2.5s` cooldown using `window.speechSynthesis` (`hi-IN` / `en-IN`).
- **Zero-Wearable 100Hz IMU Balance & Tremor Lab:** Interactive postural sway bullseye radar & 3–12 Hz hand tremor oscilloscope with live phone `DeviceMotion` support.
- **DPDP Act 2023 Zero-Video Privacy:** Camera frames remain strictly in volatile memory; only numeric ROM°, rep counts, and form scores are stored locally with 1-tap **Clinician PDF** & **Numeric Angle JSON** export.

## Local Development
```bash
python3 -m http.server 8765
# Open http://localhost:8765
```
