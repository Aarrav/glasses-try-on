// Guided scan: front, one side, other side. Fed one tracked frame at a time.
import { $ } from './dom.js';
import { createScanAccumulator } from '../tracker.js';

const NEED = { front: 24, side1: 10, side2: 10 };
const PHASES = ['front', 'side1', 'side2'];
const TITLES = {
  front: 'Look straight at the camera',
  side1: 'Turn your head slowly to one side',
  side2: 'Now turn slowly to the other side',
};
const TURN_MIN = 17, TURN_MAX = 40;

export function createScan({ onDone }) {
  let acc, phase, count, sign, since, still, hintText, hintAt, lightAt, dark, finished = true;
  const probe = document.createElement('canvas'); probe.width = 24; probe.height = 32;
  const probeCtx = probe.getContext('2d', { willReadFrequently: true });

  function hint(text, now = performance.now()) {
    // Hold each hint briefly so it can be read (and spoken) before it changes.
    if (text === hintText || (hintText && now - hintAt < 700)) return;
    hintText = text; hintAt = now; $('scan-hint').textContent = text;
  }
  function draw() {
    const i = PHASES.indexOf(phase);
    $('scan-title').textContent = TITLES[phase];
    $('guide-fill').style.strokeDashoffset = 100 - (100 * Math.min(1, count / NEED[phase]));
    [...$('scan-steps').children].forEach((li, k) => { li.className = k < i ? 'done' : k === i ? 'now' : ''; });
  }
  function enter(p) {
    phase = p; count = 0; since = performance.now(); hintText = ''; hintAt = 0;
    $('btn-scan-skip').hidden = true;
    draw();
  }
  function advance() {
    const next = PHASES[PHASES.indexOf(phase) + 1];
    if (next) return enter(next);
    finished = true;
    onDone({ acc, still });
  }
  function isDark(canvas, t) {
    if (t - lightAt > 500) {
      lightAt = t;
      const w = canvas.width, hh = canvas.height, side = Math.min(w, hh);
      probeCtx.drawImage(canvas, (w - side * 0.6) / 2, (hh - side * 0.8) / 2, side * 0.6, side * 0.8, 0, 0, 24, 32);
      const d = probeCtx.getImageData(0, 0, 24, 32).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.21 + d[i + 1] * 0.72 + d[i + 2] * 0.07;
      dark = sum / (d.length / 4) < 48;
    }
    return dark;
  }
  function keepStill(canvas, track) {
    const score = Math.abs(track.yaw) + Math.abs(track.pitch) * 0.6 + Math.abs(track.roll) * 0.6;
    if (still && score > still.score - 0.4) return;
    const c = still?.canvas || document.createElement('canvas');
    if (c.width !== canvas.width || c.height !== canvas.height) { c.width = canvas.width; c.height = canvas.height; }
    c.getContext('2d').drawImage(canvas, 0, 0);
    still = { score, canvas: c, matrix: track.raw.clone(), local: track.local.slice(), landmarks: track.landmarks.map((p) => ({ x: p.x, y: p.y, z: p.z })) };
  }

  return {
    get phase() { return finished ? null : phase; },
    start() { acc = createScanAccumulator(); still = null; sign = 0; lightAt = 0; dark = false; finished = false; enter('front'); hint('Hold the phone at arm\'s length, level with your eyes. Take off any glasses.'); },
    stop() { finished = true; },
    skipTurn() { if (!finished && phase !== 'front') advance(); },
    frame(canvas, track, t) {
      if (finished) return;
      if (phase !== 'front' && t - since > 8000) $('btn-scan-skip').hidden = false;
      if (!track) return hint('Put your face inside the outline.', t);
      if (phase === 'front') {
        const fill = (track.faceFill * canvas.width) / Math.min(canvas.width, canvas.height);
        if (isDark(canvas, t)) return hint('It is a bit dark. Face a window or a lamp.', t);
        // Arm's length: closer than this, small errors in the camera angle widen the face noticeably.
        if (fill < 0.26) return hint('Bring the phone a little closer.', t);
        if (fill > 0.64) return hint('Hold the phone further away, at arm\'s length.', t);
        if (Math.abs(track.yaw) > 9) return hint('Turn to face the camera.', t);
        if (Math.abs(track.pitch) > 15) return hint('Hold the phone level with your eyes.', t);
        if (Math.abs(track.roll) > 12) return hint('Straighten your head.', t);
        hint('Hold still, with a relaxed face.', t);
        acc.add(track); keepStill(canvas, track);
      } else {
        const a = Math.abs(track.yaw), dir = Math.sign(track.yaw);
        if (phase === 'side2' && dir === sign && a > 8) return hint('Turn the other way.', t);
        if (a < TURN_MIN) return hint(a > 8 ? 'A little further.' : 'Turn your head and keep the phone still.', t);
        if (a > TURN_MAX) return hint('Too far. Come back a little.', t);
        if (phase === 'side1') sign ||= dir;
        hint('Hold it there.', t);
        acc.add(track);
      }
      count++; draw();
      if (count >= NEED[phase]) advance();
    },
  };
}
