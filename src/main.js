import * as THREE from 'three';
import { FRAMES, frameById, COLOURS } from './frames.js';
import { createTracker } from './tracker.js';
import { createStage } from './stage.js';
import { measure, samplePhoto, analyse, recommend, fitFor, PROFILE_VERSION } from './analysis.js';
import * as store from './store.js';
import { $, h, toast, nextTask, blobToCanvas, canvasToBlob } from './ui/dom.js';
import { createCamera } from './ui/camera.js';
import { createScan } from './ui/scan.js';
import { createPhotos } from './ui/photos.js';
import { renderReport, clearReport } from './ui/report.js';

const state = {
  screen: 'start', mode: null, // mode: 'scan' | 'live' while the camera screen is open
  profile: null, recs: [], scan: null, scanCanvas: null,
  order: FRAMES.map((f) => f.id), frameId: FRAMES[0].id, colours: {}, sizeStep: 0, dyMm: 0,
  track: null, busy: false, reportStale: true,
};
let tracker = null, trackerLoading = null, stage = null, lastFace = 0, failures = 0, retry = null, openId = 0;
window.__app = { state, get tracker() { return tracker; }, get stage() { return stage; } };

/* ---------- screens ---------- */

const SCREENS = ['start', 'camera', 'report', 'photos', 'compare', 'problem'];
function show(name) {
  state.screen = name;
  $('toast').classList.remove('on');
  for (const s of SCREENS) $(s).hidden = s !== name;
  $('app').dataset.screen = name;
  if (name !== 'camera') camera.pause();
  const focus = { report: 'report-body', photos: 'photos-body', compare: 'compare-body', problem: 'problem-title' }[name];
  if (focus) $(focus).focus({ preventScroll: true });
}

function problem(title, text, again) {
  retry = again; scan.stop(); state.mode = null;
  $('problem-title').textContent = title; $('problem-text').textContent = text;
  $('btn-retry').hidden = !again;
  show('problem');
}

function explain(e, again) {
  console.error(e);
  const n = e?.name;
  if (n === 'InsecureContext') problem('The camera is not available here', 'Browsers only allow camera access on a secure page. Open this app with an https link, in Safari.', null);
  else if (n === 'NotAllowedError' || n === 'SecurityError') problem('Camera access is off', 'On an iPhone, open Settings, Apps, Safari, Camera and choose Ask or Allow. Then come back and try again.', again);
  else if (n === 'NotFoundError' || n === 'OverconstrainedError') problem('No camera found', 'This device does not seem to have a front camera the browser can use.', again);
  else if (n === 'NotReadableError' || n === 'AbortError') problem('The camera is busy', 'Another app may be using it. Close that app, then try again.', again);
  else if (n === 'TrackerError') problem('Face tracking did not load', 'Check your connection and try again. The first visit downloads about 17 MB.', again);
  else problem('Something went wrong', 'Try again. If it keeps happening, close the page and open it once more.', again);
}

/* ---------- tracker, stage, camera ---------- */

function loadTracker() {
  if (tracker) return Promise.resolve(tracker);
  trackerLoading ||= createTracker((p) => { if (typeof p === 'number' && p < 1) $('loading-bar').value = p; else $('loading-bar').removeAttribute('value'); })
    .then((t) => (tracker = t))
    .catch((e) => { trackerLoading = null; throw Object.assign(new Error(e?.message || 'load failed'), { name: 'TrackerError', cause: e }); });
  return trackerLoading;
}
function ensureStage() {
  if (!stage) {
    stage = createStage($('stage'));
    $('stage').addEventListener('webglcontextlost', () => problem('The 3D view stopped', 'The phone ran low on graphics memory. Reload to carry on. Your analysis and photos are saved.', () => location.reload()));
  }
  return stage;
}

const camera = createCamera($('video'), {
  onLost: () => { if (state.screen === 'camera' && !document.hidden) openCamera(state.mode); },
  onFrame(canvas, t) {
    if (state.busy || state.screen !== 'camera' || !tracker) return;
    try {
      const track = tracker.process(canvas, t);
      state.track = track; failures = 0;
      if (track) lastFace = t;
      stage.render(canvas, track);
      if (!$('loading').hidden) $('loading').hidden = true;
      if (state.mode === 'scan') scan.frame(canvas, track, t);
      else viewHint(!track && t - lastFace > 1500 ? 'No face found. Centre yours in the picture.' : '');
    } catch (e) {
      if (++failures > 20) explain(e, () => openCamera(state.mode || 'live'));
    }
  },
});

function viewHint(text) {
  const el = $('view-hint');
  if (el.textContent !== text) el.textContent = text;
  el.hidden = !text;
}

async function openCamera(mode) {
  const id = ++openId;
  state.mode = mode; state.track = null; failures = 0;
  const scanning = mode === 'scan';
  $('scan-panel').hidden = !scanning;
  $('guide').toggleAttribute('hidden', !scanning); // SVG elements have no .hidden property
  $('tray').hidden = $('btn-adjust').hidden = $('btn-top4').hidden = scanning;
  viewHint('');
  $('loading').hidden = false;
  $('loading-text').textContent = tracker ? 'Starting the camera' : 'Loading face tracking. The first time takes a little longer.';
  if (scanning) { $('scan-title').textContent = 'Getting ready'; $('scan-hint').textContent = 'Allow the camera when your phone asks.'; $('btn-scan-skip').hidden = true; }
  show('camera');
  try {
    // Ask for the camera first: it must follow the tap directly.
    const cam = camera.open();
    const load = loadTracker();
    load.catch(() => {});
    await cam;
    await nextTask();
    ensureStage();
    if (!scanning) buildCarousel();
    await load;
    if (id !== openId || state.screen !== 'camera') return;
    tracker.reset(); lastFace = performance.now();
    if (scanning) { stage.clearFrame(); scan.start(); } else applyFrame();
    camera.run();
  } catch (e) {
    if (id === openId) explain(e, () => openCamera(mode));
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return camera.pause();
  if (state.screen !== 'camera') return;
  // iOS often ends the stream while the app is in the background.
  if (camera.active) { lastFace = performance.now(); if (tracker && stage) camera.run(); } else openCamera(state.mode);
});

/* ---------- scan and analysis ---------- */

const scan = createScan({ onDone: finishScan });

async function finishScan({ acc, still }) {
  state.busy = true;
  $('scan-title').textContent = 'Working out your fit'; $('scan-hint').textContent = '';
  $('btn-scan-skip').hidden = true;
  await new Promise((r) => setTimeout(r, 60));
  try {
    const { local, mmPerUnit, pdMm } = acc.solve();
    const contrast = samplePhoto(still.canvas, still.landmarks);
    const profile = analyse(measure({ local, mmPerUnit, pdMm, contrast }));
    const record = { blob: await canvasToBlob(still.canvas, 0.93), matrix: still.matrix.toArray(), local: still.local, mmPerUnit, w: still.canvas.width, h: still.canvas.height, landmarks: still.landmarks };
    useProfile(profile);
    state.scan = record; state.scanCanvas = still.canvas;
    state.sizeStep = 0; state.dyMm = 0; state.colours = {}; state.frameId = state.order[0];
    Promise.all([store.profile.set(profile), store.scan.set(record)]).catch((e) => { console.error(e); toast('Your analysis could not be saved on this device'); });
    state.busy = false;
    openReport();
  } catch (e) {
    state.busy = false;
    console.error(e);
    problem('The scan did not work', 'Try again facing a window, with your hair away from your face and your glasses off.', () => openCamera('scan'));
  }
}

function useProfile(p) {
  const recs = recommend(p, FRAMES);
  state.profile = p; state.recs = recs; state.order = recs.map((r) => r.id); state.reportStale = true;
}
const recOf = (id) => state.recs.find((r) => r.id === id);

async function openReport() {
  if (!state.profile) return openCamera('scan');
  show('report');
  if (!state.reportStale) return;
  state.reportStale = false;
  try {
    ensureStage();
    if (state.scan && !state.scanCanvas) state.scanCanvas = await blobToCanvas(state.scan.blob);
  } catch (e) { console.error(e); state.scan = null; }
  const sc = state.scan, matrix = sc && new THREE.Matrix4().fromArray(sc.matrix);
  $('report-body').scrollTop = 0;
  renderReport($('report-body'), {
    profile: state.profile, recs: state.recs, scan: sc,
    snapshot: (o) => stage.snapshot({ source: state.scanCanvas, matrix, local: sc.local, mmPerUnit: sc.mmPerUnit, dyMm: 0, crop: 'face', mirror: true, ...o }),
    onTry: (id, colour) => { state.frameId = id; state.colours[id] = colour; openCamera('live'); },
  });
}

/* ---------- live try-on ---------- */

const colourOf = (id) => {
  const f = frameById(id), best = recOf(id)?.bestColour;
  return state.colours[id] || (f.colours.includes(best) ? best : f.colours[0]);
};
const fitOf = (id) => fitFor(state.profile, frameById(id), state.sizeStep);
const thumbs = new Map();
function thumb(id) {
  const key = `${id}/${colourOf(id)}`;
  if (!thumbs.has(key)) thumbs.set(key, stage.thumbnail(id, colourOf(id), 240, 108));
  return thumbs.get(key);
}

let carouselKey = '';
function buildCarousel() {
  const key = state.order.join() + (state.profile?.createdAt || '');
  if (key === carouselKey) return;
  carouselKey = key;
  $('carousel').replaceChildren(...state.order.map((id) => {
    const r = recOf(id);
    return h('button.item', { type: 'button', 'data-frame': id, onclick: () => select(id) },
      h('img', { src: thumb(id), alt: '', width: 120, height: 54 }), h('span', null, frameById(id).name), r ? h('span.num', null, `${Math.round(r.score)}`) : null);
  }));
  $('btn-top4').textContent = state.profile ? 'Shoot my top 4' : 'Shoot 4 frames at once';
}

function applyFrame() {
  const id = state.frameId, f = frameById(id), colour = colourOf(id), fit = fitOf(id), r = recOf(id);
  stage.setFrame(id, colour);
  stage.setFit({ scale: fit.scale, dyMm: state.dyMm });
  $('frame-name').textContent = f.name;
  $('frame-size').textContent = `${fit.sizeLabel}, ${Math.round(fit.totalMm)} mm wide`;
  $('size-out').textContent = fit.sizeLabel;
  $('size-down').disabled = state.sizeStep <= -3; $('size-up').disabled = state.sizeStep >= 3;
  $('height').value = state.dyMm;
  $('btn-analysis').textContent = state.profile ? 'Analysis' : 'Scan face';
  $('frame-reason').textContent = r ? (r.verdict === 'Less suited' ? r.cons[0] || r.pros[0] : r.pros[0] || r.cons[0]) || f.about : f.about;
  $('frame-reason').classList.toggle('against', r?.verdict === 'Less suited' && !!r.cons[0]);
  $('swatches').replaceChildren(...f.colours.map((c) => h('button', { type: 'button', 'aria-label': COLOURS[c].label, 'aria-pressed': String(c === colour), 'data-colour': c, style: { '--c': COLOURS[c].hex }, onclick: () => setColour(c) })));
  for (const b of $('carousel').children) {
    const on = b.dataset.frame === id;
    b.setAttribute('aria-pressed', on);
    if (on) { const box = $('carousel'); box.scrollTo({ left: b.offsetLeft - (box.clientWidth - b.offsetWidth) / 2, behavior: calm() ? 'auto' : 'smooth' }); }
  }
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function select(id) { state.frameId = id; applyFrame(); }
function step(d) {
  const n = state.order.length, i = state.order.indexOf(state.frameId);
  select(state.order[(i + d + n) % n]);
}
function setColour(c) {
  state.colours[state.frameId] = c; applyFrame();
  $('swatches').querySelector(`[data-colour="${c}"]`)?.focus({ preventScroll: true });
  const img = $('carousel').querySelector(`[data-frame="${state.frameId}"] img`);
  if (img) img.src = thumb(state.frameId);
}

/** Freeze this instant so several frames can be rendered on the same moment. */
function freeze() {
  const t = state.track;
  if (!t) { toast('No face in view'); return null; }
  const c = document.createElement('canvas'); c.width = camera.canvas.width; c.height = camera.canvas.height;
  c.getContext('2d').drawImage(camera.canvas, 0, 0);
  return { source: c, matrix: t.matrix.clone(), local: t.local.slice(), mmPerUnit: t.mmPerUnit };
}
async function shoot(moment, id) {
  const fit = fitOf(id), colour = colourOf(id);
  const blob = await stage.snapshot({ ...moment, frameId: id, colour, scale: fit.scale, dyMm: state.dyMm, crop: 'face', width: 1000, mirror: true });
  return photos.add({ blob, frameId: id, colour, label: `${frameById(id).name}, ${COLOURS[colour].label.toLowerCase()}, ${fit.sizeLabel}` });
}
async function capture(ids, after) {
  if (state.busy || !stage) return;
  const moment = freeze();
  if (!moment) return;
  state.busy = true;
  $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on');
  try {
    const saved = [];
    for (const id of ids) { saved.push(await shoot(moment, id)); await nextTask(); }
    after(saved);
  } catch (e) {
    console.error(e);
    toast(e?.name === 'QuotaExceededError' ? 'Storage is full. Delete some photos first.' : 'The photo could not be saved');
  } finally {
    state.busy = false;
    if (state.screen === 'camera') applyFrame();
  }
}

const photos = createPhotos({
  show,
  onCount(items) {
    const b = $('btn-photos');
    b.textContent = items.length ? `Photos ${items.length}` : 'Photos';
  },
});

/* ---------- controls ---------- */

$('btn-scan').onclick = $('btn-rescan').onclick = () => openCamera('scan');
$('btn-live').onclick = $('btn-try').onclick = () => openCamera('live');
$('btn-report').onclick = openReport;
$('btn-analysis').onclick = openReport;
$('btn-scan-cancel').onclick = () => { if (state.busy) return; scan.stop(); openCamera('live'); };
$('btn-scan-skip').onclick = () => scan.skipTurn();
$('btn-photos').onclick = () => photos.open();
$('btn-photos-back').onclick = () => openCamera('live');
$('btn-problem-back').onclick = () => { camera.close(); start(); };
$('btn-retry').onclick = () => retry?.();
$('btn-shutter').onclick = () => capture([state.frameId], () => toast('Photo saved'));
$('btn-top4').onclick = () => capture(state.order.slice(0, 4), (ids) => photos.compareIds(ids));
$('btn-adjust').onclick = () => { const open = $('adjust').hidden; $('adjust').hidden = !open; $('tray').classList.toggle('adjusting', open); $('btn-adjust').setAttribute('aria-expanded', open); };
$('size-down').onclick = () => { state.sizeStep--; applyFrame(); };
$('size-up').onclick = () => { state.sizeStep++; applyFrame(); };
$('height').oninput = (e) => { state.dyMm = +e.target.value; stage.setFit({ scale: fitOf(state.frameId).scale, dyMm: state.dyMm }); };
$('adjust-reset').onclick = () => { state.sizeStep = 0; state.dyMm = 0; applyFrame(); };

let down = null;
$('view').addEventListener('pointerdown', (e) => { down = e.target.closest('button') ? null : { x: e.clientX, y: e.clientY }; });
$('view').addEventListener('pointerup', (e) => {
  if (!down || state.mode !== 'live') return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y; down = null;
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) step(dx < 0 ? 1 : -1);
});
$('view').addEventListener('pointercancel', () => { down = null; });
document.addEventListener('keydown', (e) => {
  if (state.screen !== 'camera' || state.mode !== 'live' || e.target.matches('input')) return;
  if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1);
});
document.addEventListener('gesturestart', (e) => e.preventDefault()); // Safari pinch zoom

/* ---------- start ---------- */

function start() {
  const known = !!state.profile;
  $('btn-report').hidden = !known;
  $('btn-report').classList.toggle('primary', known); $('btn-scan').classList.toggle('primary', !known);
  $('btn-scan').textContent = known ? 'Scan again' : 'Scan my face';
  $('btn-live').textContent = known ? 'Try glasses on live' : 'Try glasses without a scan';
  if (known) {
    $('start-text').textContent = `Welcome back. Your best match so far is ${frameById(state.order[0]).name.toLowerCase()}.`;
    $('btn-report').after($('btn-live')); $('btn-live').after($('btn-scan'));
  }
  show('start');
}

(async () => {
  try {
    const [p, sc] = await Promise.all([store.profile.get(), store.scan.get()]);
    if (p && p.version !== PROFILE_VERSION) store.profile.clear().catch(() => {}); // measured by an older version: needs a new scan
    else if (p) { useProfile(p); state.scan = sc || null; state.frameId = state.order[0]; }
  } catch (e) {
    // Saved by an older version, or storage is blocked: carry on as a first visit.
    console.warn(e); state.profile = null; state.recs = []; state.order = FRAMES.map((f) => f.id);
    store.profile.clear().catch(() => {});
  }
  if (state.screen === 'start') start();
  photos.load();
  loadTracker().catch(() => {}); // get a head start; errors are shown when the camera opens
})();

addEventListener('pagehide', (e) => { if (!e.persisted) { camera.close(); clearReport(); } });
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((e) => console.warn(e));
