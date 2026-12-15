import {
  OneEuroFilter,
  computeAngle3D,
  computeShoulderAsymmetryDeg,
  computeSpineTiltDeg,
  ExerciseStateMachine,
} from './kinematics.js';
import { VoiceCoach } from './voiceCoach.js';
import { PoseEngine } from './poseEngine.js';
import { ImuEngine } from './imuEngine.js';
import {
  loadSessions,
  addSession,
  resetSessions,
  renderRomSvgChart,
  downloadTelemetryJson,
} from './storage.js';

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// DOM Elements
const tabBtns = document.querySelectorAll('.tab-btn');
const tabPanels = document.querySelectorAll('.tab-panel');

const videoEl = document.getElementById('webcamVideo');
const poseCanvas = document.getElementById('poseCanvas');
const poseCtx = poseCanvas.getContext('2d');

const hudFpsText = document.getElementById('hudFpsText');
const hudLatencyPill = document.getElementById('hudLatencyPill');
const modeBadge = document.getElementById('modeBadge');
const protocolTitle = document.getElementById('protocolTitle');
const hudJointChip = document.getElementById('hudJointChip');
const hudShoulderChip = document.getElementById('hudShoulderChip');

const voiceBanner = document.getElementById('voiceBanner');
const voiceWave = document.getElementById('voiceWave');
const voiceLabel = document.getElementById('voiceLabel');
const voiceQuote = document.getElementById('voiceQuote');
const coachLogList = document.getElementById('coachLogList');

const fsmStatePill = document.getElementById('fsmStatePill');
const repCountVal = document.getElementById('repCountVal');
const formScoreVal = document.getElementById('formScoreVal');
const peakRomVal = document.getElementById('peakRomVal');

// IMU Elements
const swayCanvas = document.getElementById('swayCanvas');
const swayCtx = swayCanvas.getContext('2d');
const tremorCanvas = document.getElementById('tremorCanvas');
const tremorCtx = tremorCanvas.getContext('2d');
const imuSourceBadge = document.getElementById('imuSourceBadge');
const imuStabilityVal = document.getElementById('imuStabilityVal');
const imuSwayVal = document.getElementById('imuSwayVal');
const imuRmsVal = document.getElementById('imuRmsVal');
const imuStatusVal = document.getElementById('imuStatusVal');

// Report Elements
const romChartContainer = document.getElementById('romChartContainer');
const romTableBody = document.getElementById('romTableBody');
const totalSessionsBadge = document.getElementById('totalSessionsBadge');

// Pain Modal Elements
const painModal = document.getElementById('painModal');
const painAngleReadout = document.getElementById('painAngleReadout');

// Core Engines
const angleFilter = new OneEuroFilter(1.0, 0.05);
const shFilter = new OneEuroFilter(1.0, 0.05);
const spineFilter = new OneEuroFilter(1.0, 0.05);
const fsm = new ExerciseStateMachine('knee');
const poseEngine = new PoseEngine();
const imuEngine = new ImuEngine();

let currentPrimaryDeg = 165;
let activeTab = 'coach';
let sessions = loadSessions();

function appendLog(type, tag, msg) {
  const li = document.createElement('li');
  li.className = type === 'fault' ? 'log-fault' : type === 'warn' ? 'log-warn' : 'log-ok';
  li.innerHTML = `<strong>[${tag}]</strong> ${msg}`;
  coachLogList.prepend(li);
  while (coachLogList.children.length > 8) {
    coachLogList.removeChild(coachLogList.lastChild);
  }
}

const voiceCoach = new VoiceCoach(({ ruleKey, priority, displayQuote, language, isSafety }) => {
  voiceLabel.textContent = `${language === 'hinglish' ? 'HINGLISH' : 'ENGLISH'} VOICE COACH • ${
    isSafety ? 'P1 SAFETY FLUSH' : priority === 2 ? 'P2 FORM FIX' : 'P3 PRAISE'
  }`;
  voiceQuote.textContent = `"${displayQuote}"`;
  voiceBanner.classList.toggle('aligned', priority === 3);
  voiceWave.classList.add('speaking');
  setTimeout(() => voiceWave.classList.remove('speaking'), 1600);
  appendLog(priority === 3 ? 'ok' : 'fault', ruleKey, `"${displayQuote}"`);
});

// Tab Switching
tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab;
    tabBtns.forEach((b) => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-selected', String(b === btn));
    });
    tabPanels.forEach((p) => p.classList.toggle('active', p.id === `tab-${activeTab}`));
    if (activeTab === 'report') refreshReportView();
  });
});

// Protocol Selector
const PROTOCOL_LABELS = {
  knee: 'Knee Flexion & Squat',
  shoulder: 'Shoulder Raise / Abduction',
  spine: 'Spine & Neck Posture',
};

document.getElementById('protocolPills').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-protocol]');
  if (!btn) return;
  const proto = btn.dataset.protocol;
  document.querySelectorAll('#protocolPills .pill-choice').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  protocolTitle.textContent = PROTOCOL_LABELS[proto];
  poseEngine.setProtocol(proto);
  fsm.setProtocol(proto);
  angleFilter.reset();
  appendLog('ok', 'PROTOCOL', `Switched to ${PROTOCOL_LABELS[proto]}`);
});

// Language Selector
document.getElementById('langPills').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-lang]');
  if (!btn) return;
  document.querySelectorAll('#langPills .pill-choice').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  voiceCoach.setLanguage(btn.dataset.lang);
  voiceCoach.triggerRule('REP_GOOD', Date.now(), null, true);
});

document.getElementById('btnTestVoice').addEventListener('click', () => {
  voiceCoach.triggerRule('SHLDR_L_HIGH', Date.now(), null, true);
});

// Stage Demo Fault Triggers
document.querySelectorAll('[data-fault]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const f = btn.dataset.fault;
    poseEngine.setFaultMode(f);
    if (f === 'clean') {
      voiceCoach.triggerRule('REP_GOOD', Date.now(), null, true);
    } else if (f === 'shoulder') {
      voiceCoach.triggerRule('SHLDR_L_HIGH', Date.now(), null, true);
    } else if (f === 'shallow') {
      voiceCoach.triggerRule('KNEE_SHALLOW', Date.now(), null, true);
    } else if (f === 'spine') {
      voiceCoach.triggerRule('SAFETY_SPINE', Date.now(), null, true);
    }
  });
});

// Camera vs Stage Simulator Toggle
const btnModeSim = document.getElementById('btnModeSim');
const btnModeCam = document.getElementById('btnModeCam');

btnModeSim.addEventListener('click', () => {
  poseEngine.disableCamera(videoEl);
  btnModeSim.classList.add('active');
  modeBadge.textContent = 'STAGE SIMULATOR';
  modeBadge.className = 'badge badge-red';
  appendLog('ok', 'SOURCE', 'Switched to Interactive Stage Simulator');
});

btnModeCam.addEventListener('click', async () => {
  try {
    modeBadge.textContent = 'LOADING MEDIAPIPE...';
    await poseEngine.enableCamera(videoEl);
    btnModeSim.classList.remove('active');
    modeBadge.textContent = 'LIVE CAMERA + MEDIAPIPE';
    modeBadge.className = 'badge badge-green';
    appendLog('ok', 'CAMERA', 'Live on-device MediaPipe PoseLandmarker started (0 video uploaded).');
  } catch (err) {
    modeBadge.textContent = 'STAGE SIMULATOR';
    appendLog('warn', 'CAMERA', `Camera unavailable (${err.message}). Continuing in Stage Simulator.`);
  }
});

// Save Session & Pain-Stop Modal
document.getElementById('btnSaveSession').addEventListener('click', () => {
  const entry = {
    date: `Day ${sessions.length + 1}`,
    protocol: PROTOCOL_LABELS[fsm.protocol].split('&')[0].trim(),
    reps: Math.max(1, fsm.reps),
    peakRom: fsm.bestRom || 94,
    formScore: fsm.lastFormScore,
    safetyNote: poseEngine.faultMode === 'clean' ? 'OK' : 'Form Corrected',
  };
  sessions = addSession(entry);
  appendLog('ok', 'ROOM DB', `Saved numeric ROM telemetry (${entry.peakRom}°, Score ${entry.formScore}/100).`);
  refreshReportView();
});

document.getElementById('btnPainStop').addEventListener('click', () => {
  painAngleReadout.textContent = `${Math.round(currentPrimaryDeg)}°`;
  painModal.classList.remove('hidden');
  voiceCoach.triggerRule('SAFETY_SPINE', Date.now(), 'Rukiye! Aaram kijiye — pain angle logged.', true);
});

document.getElementById('btnClosePainModal').addEventListener('click', () => painModal.classList.add('hidden'));
document.getElementById('btnConfirmPainLog').addEventListener('click', () => {
  const entry = {
    date: `Day ${sessions.length + 1}`,
    protocol: PROTOCOL_LABELS[fsm.protocol].split('&')[0].trim(),
    reps: fsm.reps,
    peakRom: Math.round(currentPrimaryDeg),
    formScore: fsm.lastFormScore,
    safetyNote: `PAIN @ ${Math.round(currentPrimaryDeg)}°`,
  };
  sessions = addSession(entry);
  painModal.classList.add('hidden');
  appendLog('fault', 'PAIN STOP', `Session aborted & logged at ${Math.round(currentPrimaryDeg)}°.`);
  refreshReportView();
});

// IMU Controls
document.querySelectorAll('[data-imu-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    imuEngine.setSimMode(btn.dataset.imuMode);
    imuSourceBadge.textContent = `SIM: ${btn.dataset.imuMode.toUpperCase()}`;
  });
});

document.getElementById('btnEnableDeviceImu').addEventListener('click', async () => {
  try {
    await imuEngine.enableLiveDeviceSensors();
    imuSourceBadge.textContent = 'LIVE PHONE IMU';
    imuSourceBadge.className = 'badge badge-green';
  } catch (err) {
    imuSourceBadge.textContent = 'SIMULATED (NO SENSOR)';
  }
});

document.getElementById('btnSaveImu').addEventListener('click', () => {
  sessions = addSession({
    date: `Day ${sessions.length + 1}`,
    protocol: 'IMU Balance',
    reps: 1,
    peakRom: imuEngine.stabilityScore,
    formScore: imuEngine.stabilityScore,
    safetyNote: `RMS ${imuEngine.rmsG}g`,
  });
  refreshReportView();
});

// Report Actions
function refreshReportView() {
  renderRomSvgChart(romChartContainer, sessions);
  totalSessionsBadge.textContent = `${sessions.length} SESSIONS`;
  romTableBody.innerHTML = sessions
    .slice()
    .reverse()
    .map(
      (s) => `
    <tr>
      <td><strong>${s.date}</strong></td>
      <td>${s.protocol}</td>
      <td class="mono">${s.reps}</td>
      <td class="mono emerald"><strong>${s.peakRom}°</strong></td>
      <td class="mono">${s.formScore}/100</td>
      <td><span class="badge ${s.safetyNote.includes('PAIN') ? 'badge-red' : 'badge-green'}">${s.safetyNote}</span></td>
    </tr>`
    )
    .join('');
}

document.getElementById('btnExportPdf').addEventListener('click', () => window.print());
document.getElementById('btnExportJson').addEventListener('click', () => downloadTelemetryJson(sessions));
document.getElementById('btnResetDb').addEventListener('click', () => {
  sessions = resetSessions();
  refreshReportView();
});

// Skeleton Drawing Helper
const CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
];

function drawSkeletonCanvas(lm, isShldrFault, isSpineFault, fromCamera) {
  const cw = poseCanvas.width;
  const ch = poseCanvas.height;
  poseCtx.clearRect(0, 0, cw, ch);

  if (fromCamera && videoEl.readyState >= 2) {
    poseCtx.save();
    poseCtx.scale(-1, 1);
    poseCtx.drawImage(videoEl, -cw, 0, cw, ch);
    poseCtx.restore();
    poseCtx.fillStyle = 'rgba(10, 10, 14, 0.35)';
    poseCtx.fillRect(0, 0, cw, ch);
  } else {
    // Dark engineering grid
    poseCtx.fillStyle = '#0c0c12';
    poseCtx.fillRect(0, 0, cw, ch);
    poseCtx.strokeStyle = 'rgba(255,255,255,0.05)';
    poseCtx.lineWidth = 1;
    for (let x = 0; x < cw; x += 60) {
      poseCtx.beginPath(); poseCtx.moveTo(x, 0); poseCtx.lineTo(x, ch); poseCtx.stroke();
    }
    for (let y = 0; y < ch; y += 60) {
      poseCtx.beginPath(); poseCtx.moveTo(0, y); poseCtx.lineTo(cw, y); poseCtx.stroke();
    }
  }

  if (!lm) return;

  const pt = (idx) => {
    const p = lm[idx];
    const x = fromCamera ? (1 - p.x) * cw : p.x * cw;
    const y = p.y * ch;
    return { x, y };
  };

  // Draw head circle
  const head = pt(0);
  poseCtx.beginPath();
  poseCtx.arc(head.x, head.y, 20, 0, Math.PI * 2);
  poseCtx.fillStyle = '#14141d';
  poseCtx.fill();
  poseCtx.lineWidth = 3;
  poseCtx.strokeStyle = isSpineFault ? '#E1191C' : '#FD947C';
  poseCtx.stroke();

  // Bones
  CONNECTIONS.forEach(([a, b]) => {
    const pa = pt(a);
    const pb = pt(b);
    const isLeftArm = (a === 11 && b === 13) || (a === 13 && b === 15);
    const isTorso = (a === 11 && b === 23) || (a === 12 && b === 24);
    let color = '#10B981';
    if (isLeftArm && isShldrFault) color = '#E1191C';
    else if (isTorso && isSpineFault) color = '#E1191C';
    else if (a === 11 && b === 12) color = isShldrFault ? '#F59E0B' : '#FD947C';
    else if (a === 23 && b === 24) color = '#FD947C';

    poseCtx.beginPath();
    poseCtx.moveTo(pa.x, pa.y);
    poseCtx.lineTo(pb.x, pb.y);
    poseCtx.strokeStyle = color;
    poseCtx.lineWidth = 5;
    poseCtx.lineCap = 'round';
    poseCtx.stroke();
  });

  // Angle arcs on left knee & left shoulder
  const lKnee = pt(25);
  poseCtx.beginPath();
  poseCtx.arc(lKnee.x, lKnee.y, 26, -0.7, 1.1);
  poseCtx.strokeStyle = '#10B981';
  poseCtx.lineWidth = 3.5;
  poseCtx.stroke();

  if (isShldrFault) {
    const lSh = pt(11);
    poseCtx.beginPath();
    poseCtx.arc(lSh.x, lSh.y, 28, 2.2, 4.1);
    poseCtx.strokeStyle = '#E1191C';
    poseCtx.lineWidth = 4;
    poseCtx.stroke();
  }

  // Joints
  [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].forEach((idx) => {
    const p = pt(idx);
    const bad = (isShldrFault && (idx === 11 || idx === 13 || idx === 15)) || (isSpineFault && (idx === 11 || idx === 12));
    poseCtx.beginPath();
    poseCtx.arc(p.x, p.y, 6.5, 0, Math.PI * 2);
    poseCtx.fillStyle = bad ? '#E1191C' : '#10B981';
    poseCtx.fill();
    poseCtx.lineWidth = 2;
    poseCtx.strokeStyle = '#FFFFFF';
    poseCtx.stroke();
  });
}

function drawImuCanvases(imuState) {
  // 1. Sway Bullseye Radar
  const sw = swayCanvas.width;
  const sh = swayCanvas.height;
  swayCtx.fillStyle = '#0c0c12';
  swayCtx.fillRect(0, 0, sw, sh);
  const cx = sw / 2;
  const cy = sh / 2;

  [140, 92, 46].forEach((r, idx) => {
    swayCtx.beginPath();
    swayCtx.arc(cx, cy, r, 0, Math.PI * 2);
    swayCtx.strokeStyle = idx === 2 ? '#10B981' : idx === 1 ? '#78350F' : '#2c2c3a';
    swayCtx.lineWidth = idx === 2 ? 2.5 : 1.5;
    swayCtx.stroke();
  });
  swayCtx.strokeStyle = '#1f1f2b';
  swayCtx.beginPath();
  swayCtx.moveTo(cx - 150, cy); swayCtx.lineTo(cx + 150, cy);
  swayCtx.moveTo(cx, cy - 150); swayCtx.lineTo(cx, cy + 150);
  swayCtx.stroke();

  if (imuState.swayHistory.length > 1) {
    swayCtx.beginPath();
    imuState.swayHistory.forEach((p, idx) => {
      const px = cx + p.x * 130;
      const py = cy + p.y * 130;
      if (idx === 0) swayCtx.moveTo(px, py);
      else swayCtx.lineTo(px, py);
    });
    swayCtx.strokeStyle = '#F59E0B';
    swayCtx.lineWidth = 2.5;
    swayCtx.stroke();
    const last = imuState.swayHistory[imuState.swayHistory.length - 1];
    swayCtx.beginPath();
    swayCtx.arc(cx + last.x * 130, cy + last.y * 130, 7, 0, Math.PI * 2);
    swayCtx.fillStyle = imuState.status === 'STEADY' ? '#10B981' : '#E1191C';
    swayCtx.fill();
    swayCtx.strokeStyle = '#fff';
    swayCtx.lineWidth = 2;
    swayCtx.stroke();
  }

  // 2. Tremor Oscilloscope
  const tw = tremorCanvas.width;
  const th = tremorCanvas.height;
  tremorCtx.fillStyle = '#0c0c12';
  tremorCtx.fillRect(0, 0, tw, th);
  tremorCtx.strokeStyle = '#22222e';
  tremorCtx.beginPath();
  tremorCtx.moveTo(0, th / 2); tremorCtx.lineTo(tw, th / 2);
  tremorCtx.stroke();

  tremorCtx.beginPath();
  imuState.tremorHistory.forEach((v, idx) => {
    const x = (idx / (imuState.tremorHistory.length - 1)) * tw;
    const y = th / 2 - v * (th * 0.40);
    if (idx === 0) tremorCtx.moveTo(x, y);
    else tremorCtx.lineTo(x, y);
  });
  tremorCtx.strokeStyle = imuState.rmsG > 0.32 ? '#E1191C' : '#FD947C';
  tremorCtx.lineWidth = 3;
  tremorCtx.stroke();

  imuStabilityVal.innerHTML = `${imuState.stabilityScore}<small>/100</small>`;
  imuSwayVal.innerHTML = `${imuState.swayAreaCm2} <small>cm²</small>`;
  imuRmsVal.innerHTML = `${imuState.rmsG.toFixed(2)} <small>g</small>`;
  imuStatusVal.textContent = imuState.status;
  imuStatusVal.className = `kpi-val ${imuState.status === 'STEADY' ? 'emerald' : 'coral'}`;
}

// Main Animation Loop
let frameCount = 0;
let lastFpsCheck = performance.now();
let measuredFps = 60;

function tick(nowMs) {
  const tSec = nowMs / 1000;
  frameCount += 1;
  if (nowMs - lastFpsCheck >= 500) {
    measuredFps = Math.min(60, Math.round((frameCount * 1000) / (nowMs - lastFpsCheck)));
    frameCount = 0;
    lastFpsCheck = nowMs;
    hudFpsText.textContent = `${measuredFps} FPS • ${poseEngine.mode === 'camera' ? 'CAM' : 'SIM'}`;
  }

  // Update Pose Coach
  const res = poseEngine.detectFrame(videoEl, tSec);
  if (res.landmarks) {
    const wlm = res.worldLandmarks;
    const kneeDegRaw = computeAngle3D(wlm[23], wlm[25], wlm[27]);
    const shRaiseDegRaw = computeAngle3D(wlm[23], wlm[11], wlm[13]);
    const pelvisMid = { x: (wlm[23].x + wlm[24].x) / 2, y: (wlm[23].y + wlm[24].y) / 2, z: 0 };
    const thoraxMid = { x: (wlm[11].x + wlm[12].x) / 2, y: (wlm[11].y + wlm[12].y) / 2, z: 0 };
    const spineDegRaw = computeSpineTiltDeg(pelvisMid, thoraxMid);
    const shAsymRaw = computeShoulderAsymmetryDeg(wlm[11], wlm[12]);

    const primaryRaw =
      fsm.protocol === 'knee' ? kneeDegRaw : fsm.protocol === 'shoulder' ? shRaiseDegRaw : spineDegRaw;

    const primaryDeg = angleFilter.filter(primaryRaw, tSec);
    const shAsymDeg = shFilter.filter(shAsymRaw, tSec);
    const spineDeg = spineFilter.filter(spineDegRaw, tSec);
    currentPrimaryDeg = primaryDeg;

    const fsmOut = fsm.update(primaryDeg, shAsymDeg, spineDeg, nowMs);

    const isShldrFault = Math.abs(shAsymDeg) > 8;
    const isSpineFault = spineDeg > 20;

    drawSkeletonCanvas(res.landmarks, isShldrFault, isSpineFault, res.fromCamera);

    // Update UI Readouts
    hudLatencyPill.textContent = `NPU ${res.inferenceMs.toFixed(1)} ms • 0 VIDEO`;
    const lblPrefix = fsm.protocol === 'knee' ? 'KNEE' : fsm.protocol === 'shoulder' ? 'SHLDR' : 'SPINE';
    hudJointChip.textContent = `${lblPrefix}: ${Math.round(primaryDeg)}°`;
    hudJointChip.classList.toggle('fault', isSpineFault);

    hudShoulderChip.textContent = isShldrFault
      ? `L-SHLDR: +${Math.round(Math.abs(shAsymDeg))}° HIGH`
      : 'SHOULDERS: LEVEL';
    hudShoulderChip.classList.toggle('fault', isShldrFault);

    fsmStatePill.textContent = `STATE: ${fsmOut.state}`;
    repCountVal.textContent = String(fsmOut.reps).padStart(2, '0');
    formScoreVal.innerHTML = `${fsmOut.formScore}<small>/100</small>`;
    peakRomVal.textContent = `${fsmOut.bestRom}°`;

    // Voice Coach Evaluation
    const nowEpoch = Date.now();
    if (voiceCoach.evaluateHysteresis('SAFETY_SPINE', isSpineFault, nowEpoch)) {
      voiceCoach.triggerRule('SAFETY_SPINE', nowEpoch);
    } else if (voiceCoach.evaluateHysteresis('SHLDR_L_HIGH', isShldrFault, nowEpoch)) {
      voiceCoach.triggerRule('SHLDR_L_HIGH', nowEpoch);
    } else if (fsmOut.shallowFault) {
      voiceCoach.triggerRule('KNEE_SHALLOW', nowEpoch);
    } else if (fsmOut.repJustCompleted && fsmOut.formScore >= 85) {
      voiceCoach.triggerRule('REP_GOOD', nowEpoch);
    }
  } else {
    drawSkeletonCanvas(null, false, false, res.fromCamera);
  }

  // Update IMU Lab
  const imuState = imuEngine.step(tSec);
  if (activeTab === 'imu') {
    drawImuCanvases(imuState);
  }

  requestAnimationFrame(tick);
}

refreshReportView();
requestAnimationFrame(tick);
