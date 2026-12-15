/**
 * Local-Only Numeric ROM Storage (DPDP Act 2023 Compliant)
 * Stores zero video/image data — numeric ROM degrees, rep counts & form scores only.
 */

const STORAGE_KEY = 'physiolens_rom_sessions_v1';

const DEFAULT_SESSIONS = [
  { date: 'Day 1', protocol: 'Knee Flexion', reps: 8, peakRom: 68, formScore: 81, safetyNote: 'OK' },
  { date: 'Day 2', protocol: 'Knee Flexion', reps: 10, peakRom: 74, formScore: 84, safetyNote: 'OK' },
  { date: 'Day 3', protocol: 'Shoulder Raise', reps: 10, peakRom: 81, formScore: 88, safetyNote: 'L-Shldr Fixed' },
  { date: 'Day 4', protocol: 'Knee Flexion', reps: 12, peakRom: 88, formScore: 91, safetyNote: 'OK' },
  { date: 'Day 5', protocol: 'Spine Posture', reps: 12, peakRom: 92, formScore: 93, safetyNote: 'OK' },
  { date: 'Day 6', protocol: 'Knee Flexion', reps: 12, peakRom: 98, formScore: 95, safetyNote: 'OK' },
];

export function loadSessions() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_SESSIONS));
      return [...DEFAULT_SESSIONS];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [...DEFAULT_SESSIONS];
  } catch (_) {
    return [...DEFAULT_SESSIONS];
  }
}

export function addSession(entry) {
  const list = loadSessions();
  list.push(entry);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch (_) {}
  return list;
}

export function resetSessions() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_SESSIONS));
  } catch (_) {}
  return [...DEFAULT_SESSIONS];
}

export function renderRomSvgChart(container, sessions) {
  const pts = sessions.slice(-8);
  const w = 620;
  const h = 250;
  const padL = 48;
  const padR = 26;
  const padT = 28;
  const padB = 38;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const minRom = 50;
  const maxRom = 125;

  const coords = pts.map((s, idx) => {
    const x = padL + (pts.length === 1 ? plotW / 2 : (idx * plotW) / (pts.length - 1));
    const clamped = Math.max(minRom, Math.min(maxRom, s.peakRom));
    const y = padT + plotH - ((clamped - minRom) / (maxRom - minRom)) * plotH;
    return { x, y, s };
  });

  const polylinePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

  const circles = coords
    .map((c, idx) => {
      const isLast = idx === coords.length - 1;
      const fill = isLast ? '#E1191C' : '#10B981';
      return `
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${isLast ? 6.5 : 5}" fill="${fill}" stroke="#FFFFFF" stroke-width="1.8" />
        <text x="${c.x.toFixed(1)}" y="${(c.y - 11).toFixed(1)}" text-anchor="middle" fill="${isLast ? '#FD947C' : '#A7F3D0'}" font-size="11" font-weight="800">${c.s.peakRom}°</text>
        <text x="${c.x.toFixed(1)}" y="${h - 12}" text-anchor="middle" fill="#A8A8BA" font-size="11" font-weight="700">${c.s.date}</text>
      `;
    })
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="260" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${w}" height="${h}" rx="12" fill="#0d0d12"/>
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#2c2c3a"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#2c2c3a"/>
      <text x="10" y="${padT + 8}" fill="#A8A8BA" font-size="11">125°</text>
      <text x="10" y="${padT + plotH / 2}" fill="#A8A8BA" font-size="11">88°</text>
      <text x="10" y="${padT + plotH}" fill="#A8A8BA" font-size="11">50°</text>
      <polyline points="${polylinePts}" fill="none" stroke="#10B981" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      ${circles}
    </svg>
  `;
}

export function downloadTelemetryJson(sessions) {
  const payload = {
    app: 'PhysioLens PWA',
    privacyNote: 'Zero video/image bytes stored — numeric ROM & adherence telemetry only',
    exportedAt: new Date().toISOString(),
    sessions,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'physiolens_rom_telemetry.json';
  a.click();
  URL.revokeObjectURL(url);
}
