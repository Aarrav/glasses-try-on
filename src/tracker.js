// Face tracking: MediaPipe landmarks -> a metric 3D face, filtered pose, and real-world scale from the iris.
import * as THREE from 'three';
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import canonical from './data/canonical-face.json';

export const FOV = 63; // vertical field of view assumed by MediaPipe's face geometry
const TAN = Math.tan((FOV * Math.PI) / 360);
// The adult iris is about 11.7 mm across, but this model's iris ring sits slightly outside the visible edge: on 107
// synthetic faces it gave an average pupil distance of 59.5 mm, where adults average about 63. 12.2 corrects for that.
const IRIS_MM = 12.2;
const CANON = canonical.v;
const NV = CANON.length / 3;
const DEG = 180 / Math.PI;

const base = () => new URL(import.meta.env.BASE_URL, document.baseURI).href;

/** Landmarks -> camera-space points (cm of the face model), using the pose only for absolute depth. */
function unproject(landmarks, matrix, w, h) {
  const e = matrix.elements;
  let depth = 0, zMean = 0;
  for (let i = 0; i < NV; i++) {
    depth -= e[2] * CANON[i * 3] + e[6] * CANON[i * 3 + 1] + e[10] * CANON[i * 3 + 2] + e[14];
    zMean += landmarks[i].z;
  }
  depth /= NV; zMean /= NV;
  const tanH = (TAN * w) / h, span = 2 * tanH * depth;
  return landmarks.map((l) => {
    const d = depth + (l.z - zMean) * span;
    return new THREE.Vector3((l.x * 2 - 1) * tanH * d, (1 - l.y * 2) * TAN * d, -d);
  });
}

/** Project face-local points back to pixel coordinates of an unmirrored w*h image. */
export function projectLocal(matrix, local, w, h, indices) {
  const v = new THREE.Vector3(), tanH = (TAN * w) / h;
  const one = (i) => {
    v.fromArray(local, i * 3).applyMatrix4(matrix);
    return { x: (v.x / (-v.z * tanH) * 0.5 + 0.5) * w, y: (0.5 - (v.y / (-v.z * TAN)) * 0.5) * h };
  };
  return indices ? indices.map(one) : Array.from({ length: local.length / 3 }, (_, i) => one(i));
}

const smoothing = (cutoff, dt) => 1 - Math.exp(-2 * Math.PI * cutoff * dt);

/** Speed-adaptive filter: steady when still, no visible lag when moving. */
class PoseFilter {
  reset() { this.t = null; }
  step(m, t) {
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(p, q, s);
    // Filter screen position and depth separately, because depth noise is much larger.
    const cur = [p.x / -p.z, p.y / -p.z, p.z];
    const dt = (t - this.t) / 1000;
    if (this.t == null || dt > 0.4 || dt <= 0) {
      Object.assign(this, { t, v: cur, q: q.clone(), s: s.x, sp: [0, 0, 0], w: 0 });
    } else {
      this.t = t;
      const tune = [[2, 70], [2, 70], [0.8, 0.9]];
      this.v = this.v.map((prev, i) => {
        this.sp[i] += smoothing(3, dt) * ((cur[i] - prev) / dt - this.sp[i]);
        return prev + smoothing(tune[i][0] + tune[i][1] * Math.abs(this.sp[i]), dt) * (cur[i] - prev);
      });
      this.w += smoothing(3, dt) * (this.q.angleTo(q) / dt - this.w);
      this.q.slerp(q, smoothing(1.8 + 11 * this.w, dt));
      this.s += smoothing(1, dt) * (s.x - this.s);
    }
    const z = this.v[2];
    return new THREE.Matrix4().compose(new THREE.Vector3(this.v[0] * -z, this.v[1] * -z, z), this.q, new THREE.Vector3(this.s, this.s, this.s));
  }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

function irisScale(pts) {
  const r = pts[469].distanceTo(pts[471]), l = pts[474].distanceTo(pts[476]);
  return IRIS_MM / ((r + l) / 2);
}
/** Pupils turn inwards when looking at a nearby phone; correct to distance vision. */
function pupilDistance(pts, mm) {
  const near = pts[468].distanceTo(pts[473]) * mm;
  const away = -(pts[468].z + pts[473].z) / 2 * mm;
  return near * (1 + 10 / Math.max(150, away));
}

export async function createTracker(onProgress = () => {}) {
  onProgress(0.05);
  const res = await fetch(base() + 'models/face_landmarker.task');
  if (!res.ok) throw new Error(`Face model failed to load (${res.status})`);
  const model = new Uint8Array(await res.arrayBuffer());
  onProgress(0.4);
  const fileset = { wasmLoaderPath: base() + 'wasm/vision_wasm_internal.js', wasmBinaryPath: base() + 'wasm/vision_wasm_internal.wasm' };
  const delegate = new URLSearchParams(location.search).get('delegate') === 'gpu' ? 'GPU' : 'CPU';
  const marker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: model, delegate },
    runningMode: 'VIDEO', numFaces: 1, outputFacialTransformationMatrixes: true,
  });
  onProgress(1);

  const filter = new PoseFilter(); filter.reset();
  const small = document.createElement('canvas');
  const ctx = small.getContext('2d', { alpha: false });
  let local = null, seen = 0, scales = [], pds = [], lastT = 0;

  const reset = () => { filter.reset(); local = null; seen = 0; scales = []; pds = []; };

  function process(canvas, timestamp) {
    // The model works on a 256 px face crop, so a reduced frame loses nothing and saves time.
    const k = Math.min(1, 640 / Math.max(canvas.width, canvas.height));
    const w = Math.round(canvas.width * k), h = Math.round(canvas.height * k);
    if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
    ctx.drawImage(canvas, 0, 0, w, h);
    lastT = Math.max(lastT + 1, timestamp); // MediaPipe requires increasing timestamps
    const r = marker.detectForVideo(small, lastT);
    const landmarks = r.faceLandmarks?.[0], data = r.facialTransformationMatrixes?.[0]?.data;
    if (!landmarks || !data) { filter.reset(); return null; }

    const raw = new THREE.Matrix4().fromArray(data);
    const cam = unproject(landmarks, raw, w, h);
    const matrix = filter.step(raw, lastT);

    const f = new THREE.Vector3(0, 0, 1).transformDirection(raw), x = new THREE.Vector3(1, 0, 0).transformDirection(raw);
    const yaw = Math.atan2(f.x, f.z) * DEG, pitch = Math.asin(f.y) * DEG, roll = Math.atan2(x.y, x.x) * DEG;

    const inv = raw.clone().invert(), v = new THREE.Vector3();
    seen++;
    const a = Math.max(0.12, 1 / seen);
    local ||= new Float32Array(NV * 3);
    for (let i = 0; i < NV; i++) {
      v.copy(cam[i]).applyMatrix4(inv);
      local[i * 3] += a * (v.x - local[i * 3]);
      local[i * 3 + 1] += a * (v.y - local[i * 3 + 1]);
      local[i * 3 + 2] += a * (v.z - local[i * 3 + 2]);
    }

    // Millimetres per model unit. The pose carries its own scale, so measure in face-local units.
    const s = v.setFromMatrixScale(raw).x;
    if (Math.abs(yaw) < 14 && Math.abs(pitch) < 18) {
      const mm = irisScale(cam);
      if (mm > 6 && mm < 16) {
        scales.push(mm * s); pds.push(pupilDistance(cam, mm));
        if (scales.length > 90) { scales.shift(); pds.shift(); }
      }
    }
    const px = (i, j) => Math.hypot((landmarks[i].x - landmarks[j].x) * canvas.width, (landmarks[i].y - landmarks[j].y) * canvas.height);
    return {
      matrix, raw, local, landmarks, yaw, pitch, roll, cam,
      faceFill: Math.abs(landmarks[454].x - landmarks[234].x),
      irisPx: (px(469, 471) + px(474, 476)) / 2,
      mmPerUnit: scales.length ? median(scales) : 10,
      pd: pds.length > 5 ? median(pds) : null,
    };
  }
  return { process, reset, close: () => marker.close() };
}

/**
 * Collects views of the face from several angles and solves each landmark's 3D position from all of them,
 * so nose and brow depth are measured from the turned views and not just guessed from the front.
 */
export function createScanAccumulator() {
  const A = new Float64Array(NV * 6), b = new Float64Array(NV * 3), prior = new Float64Array(NV * 3);
  const scales = [], pds = [];
  let priorW = 0;
  return {
    get frames() { return priorW; },
    add(track) {
      const { cam, raw, yaw } = track, e = raw.elements;
      const inv = raw.clone().invert(), v = new THREE.Vector3();
      const frontal = Math.abs(yaw) < 12;
      if (frontal || !priorW) {
        priorW++;
        for (let i = 0; i < NV; i++) {
          v.copy(cam[i]).applyMatrix4(inv);
          prior[i * 3] += v.x; prior[i * 3 + 1] += v.y; prior[i * 3 + 2] += v.z;
        }
      }
      const s = v.setFromMatrixScale(raw).x;
      if (frontal) { const mm = irisScale(cam); if (mm > 6 && mm < 16) { scales.push(mm * s); pds.push(pupilDistance(cam, mm)); } }
      if (Math.abs(yaw) > 38) return;
      for (let i = 0; i < NV; i++) {
        // Skip points turned away from the camera in this view.
        const side = CANON[i * 3];
        if (Math.abs(yaw) > 10 && Math.abs(side) > 2.5 && Math.sign(side) === Math.sign(yaw)) continue;
        const c = cam[i], tx = c.x / -c.z, ty = c.y / -c.z;
        for (const [r, t] of [[0, tx], [1, ty]]) {
          const n0 = e[r] + t * e[2], n1 = e[r + 4] + t * e[6], n2 = e[r + 8] + t * e[10], d = -(e[r + 12] + t * e[14]);
          const o = i * 6, k = i * 3;
          A[o] += n0 * n0; A[o + 1] += n0 * n1; A[o + 2] += n0 * n2; A[o + 3] += n1 * n1; A[o + 4] += n1 * n2; A[o + 5] += n2 * n2;
          b[k] += n0 * d; b[k + 1] += n1 * d; b[k + 2] += n2 * d;
        }
      }
    },
    solve() {
      if (!priorW || !scales.length) return null;
      const local = new Float32Array(NV * 3), m = new THREE.Matrix3(), v = new THREE.Vector3();
      const w = 0.12 * priorW; // pull towards the network's own depth estimate where views disagree
      for (let i = 0; i < NV; i++) {
        const o = i * 6, k = i * 3, p = [0, 1, 2].map((j) => prior[k + j] / priorW);
        m.set(A[o] + w, A[o + 1], A[o + 2], A[o + 1], A[o + 3] + w, A[o + 4], A[o + 2], A[o + 4], A[o + 5] + w).invert();
        v.set(b[k] + w * p[0], b[k + 1] + w * p[1], b[k + 2] + w * p[2]).applyMatrix3(m);
        // A landmark moved more than 1 cm by the solve is a tracking error, not anatomy.
        const ok = Number.isFinite(v.x) && Math.hypot(v.x - p[0], v.y - p[1], v.z - p[2]) < 1;
        local.set(ok ? [v.x, v.y, v.z] : p, k);
      }
      return { local, mmPerUnit: median(scales), pdMm: median(pds) };
    },
  };
}
