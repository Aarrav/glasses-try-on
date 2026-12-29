import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { REFERENCE, TYPICAL, BASIS, zScores, measure, analyse, recommend, fitFor, terms, samplePhoto } from '../src/analysis.js';
import { FRAMES } from '../src/frames.js';

const KEYS = Object.keys(REFERENCE);
const { v } = JSON.parse(fs.readFileSync(new URL('../src/data/canonical-face.json', import.meta.url)));
const warp = (fn) => { const o = new Float32Array(v.length); for (let i = 0; i < 468; i++) o.set(fn(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]), i * 3); return o; };
const ramp = (x) => Math.min(1, Math.max(0, x));
const mesh = (fn = (x, y, z) => [x, y, z]) => measure({ local: warp(fn), mmPerUnit: 9.2, pdMm: 62 });
const TEMPLATE = mesh();

/** Measurements from ratios plus face width, pupil distance and nose height in mm. */
function face(ratios, { width = 131, pd = 62, noseHeight, level = 0.45 } = {}) {
  const eyeOuter = noseHeight ? noseHeight / ratios.noseHeight : width * 0.625, nh = ratios.noseHeight * eyeOuter, length = ratios.length * width;
  const mm = {
    length, cheek: width, temple: width, faceWidth: width, forehead: ratios.forehead * width, jaw: ratios.jaw * width, chin: ratios.chin * width,
    eyeInner: ratios.eyeSpacing * eyeOuter, browHeight: ratios.browHeight * eyeOuter, noseWidth: ratios.noseWidth * eyeOuter, noseHeight: nh,
    noseLength: ratios.noseLength * length, earDepth: 67, pd,
  };
  const up = nh - TEMPLATE.mm.noseHeight;
  return { mm, ratios, z: zScores(ratios), cheek: TEMPLATE.cheek, ridge: TEMPLATE.ridge.map((p) => ({ up: p.up, z: p.z + up })), contrast: { level, label: 'x contrast' } };
}
/** The average comparison face, moved by a number of spreads per trait. */
const shifted = (dz = {}, opts) => face(Object.fromEntries(KEYS.map((k) => [k, REFERENCE[k][0] + (dz[k] || 0) * REFERENCE[k][1]])), opts);
const run = (m) => { const profile = analyse(m), list = recommend(profile, FRAMES); return { profile, list, score: (id) => list.find((r) => r.id === id).score }; };
const mean = (r, ids) => ids.reduce((s, id) => s + r.score(id), 0) / ids.length;
const avg = run(shifted());

// Ratios (in REFERENCE order), then face width mm, pupil distance mm, nose height mm, contrast. Every third face of
// the 107 computer-generated comparison faces; numbers only.
const FACES = [
  [1.244, 0.83, 0.785, 0.315, 154.1, 0.435, 0.199, 0.224, 0.325, 0.294, -0.259, 0.007, 135, 61, 16.7, 0.19],
  [1.227, 0.894, 0.754, 0.304, 153.4, 0.381, 0.204, 0.217, 0.312, 0.23, -0.245, 0.005, 118, 56, 16.4, 0.36],
  [1.176, 0.892, 0.773, 0.317, 145.2, 0.365, 0.217, 0.214, 0.306, 0.201, -0.212, 0.023, 125, 59, 17.8, 0.43],
  [1.181, 0.849, 0.817, 0.332, 148.5, 0.423, 0.241, 0.223, 0.279, 0.202, -0.149, 0.012, 149, 66, 21.1, 0.23],
  [1.129, 0.842, 0.837, 0.331, 143.4, 0.395, 0.214, 0.212, 0.309, 0.25, -0.157, 0.006, 148, 64, 19.5, 0.68],
  [1.108, 0.899, 0.797, 0.321, 145.7, 0.394, 0.192, 0.204, 0.299, 0.221, -0.075, 0.009, 128, 65, 17, 0.55],
  [1.285, 0.88, 0.791, 0.352, 156.6, 0.404, 0.228, 0.223, 0.291, 0.177, -0.161, -0.021, 134, 64, 19.4, 0.14],
  [1.205, 0.829, 0.784, 0.325, 149.8, 0.402, 0.208, 0.222, 0.297, 0.252, -0.235, 0.038, 132, 61, 17.7, 0.54],
  [1.208, 0.847, 0.786, 0.324, 148.9, 0.399, 0.22, 0.211, 0.291, 0.232, -0.186, 0.03, 140, 65, 19.8, 0.19],
  [1.059, 0.905, 0.768, 0.291, 145.1, 0.415, 0.197, 0.217, 0.292, 0.239, -0.125, -0.011, 102, 44, 12.9, 0.43],
  [1.15, 0.861, 0.761, 0.32, 154.6, 0.431, 0.224, 0.219, 0.3, 0.223, -0.14, -0.016, 147, 67, 20.4, 0.75],
  [1.211, 0.894, 0.788, 0.325, 154, 0.42, 0.222, 0.22, 0.3, 0.238, -0.143, -0.025, 142, 70, 21.2, 0.4],
  [1.262, 0.876, 0.752, 0.297, 154.4, 0.386, 0.2, 0.2, 0.288, 0.241, -0.066, -0.013, 123, 60, 16.9, 0.7],
  [1.149, 0.854, 0.802, 0.331, 147, 0.403, 0.237, 0.224, 0.282, 0.204, -0.214, 0.033, 145, 63, 20.1, 0.24],
  [1.16, 0.811, 0.805, 0.327, 150.6, 0.374, 0.227, 0.202, 0.294, 0.181, -0.118, -0.005, 128, 61, 18.6, 0.44],
  [1.263, 0.847, 0.783, 0.313, 150.8, 0.425, 0.197, 0.223, 0.32, 0.301, -0.327, 0.041, 134, 61, 16.5, 0.1],
  [1.154, 0.846, 0.842, 0.374, 155, 0.369, 0.206, 0.22, 0.313, 0.177, -0.114, 0.015, 128, 61, 17.4, 0.24],
  [1.238, 0.844, 0.848, 0.356, 151.4, 0.411, 0.239, 0.222, 0.292, 0.188, -0.196, -0.006, 145, 67, 21.4, 0.5],
  [1.217, 0.856, 0.765, 0.289, 144.9, 0.396, 0.2, 0.202, 0.282, 0.284, -0.201, 0.026, 129, 58, 16.7, 0.5],
  [1.193, 0.845, 0.766, 0.323, 158.8, 0.409, 0.226, 0.225, 0.286, 0.259, -0.245, 0.039, 172, 69, 23.4, 0.49],
  [1.183, 0.832, 0.806, 0.336, 152.7, 0.343, 0.226, 0.211, 0.29, 0.19, -0.153, -0.003, 126, 57, 18.1, 0.65],
  [1.194, 0.842, 0.822, 0.335, 152.8, 0.401, 0.236, 0.223, 0.288, 0.19, -0.168, -0.006, 141, 63, 20.3, 0.22],
  [1.175, 0.855, 0.802, 0.35, 155.8, 0.374, 0.245, 0.221, 0.281, 0.179, -0.129, -0.014, 131, 61, 20.3, 1],
  [1.094, 0.902, 0.779, 0.321, 149.9, 0.392, 0.211, 0.219, 0.27, 0.199, -0.186, 0.022, 127, 63, 18.2, 0.34],
  [1.094, 0.845, 0.788, 0.34, 149.8, 0.371, 0.216, 0.206, 0.27, 0.197, -0.223, 0.021, 134, 64, 18.8, 0.04],
  [1.242, 0.904, 0.814, 0.347, 147.4, 0.39, 0.21, 0.223, 0.282, 0.213, -0.228, 0.015, 128, 67, 19, 0.36],
  [1.127, 0.843, 0.853, 0.368, 150.2, 0.394, 0.215, 0.214, 0.307, 0.217, -0.117, -0.004, 143, 66, 19.5, 0.45],
  [1.219, 0.876, 0.788, 0.354, 157.5, 0.377, 0.2, 0.219, 0.306, 0.243, -0.265, 0.026, 134, 64, 17.6, 0.03],
  [1.257, 0.872, 0.768, 0.353, 160.4, 0.378, 0.199, 0.217, 0.293, 0.249, -0.287, 0.029, 123, 59, 16.2, 0.08],
  [1.223, 0.827, 0.812, 0.333, 150, 0.343, 0.221, 0.212, 0.312, 0.231, -0.173, 0.017, 130, 58, 18.2, 1],
  [1.176, 0.838, 0.793, 0.33, 151.7, 0.376, 0.228, 0.216, 0.301, 0.176, -0.205, 0.011, 135, 62, 19.2, 0.3],
  [1.175, 0.826, 0.804, 0.324, 150.5, 0.351, 0.217, 0.205, 0.286, 0.194, -0.044, -0.02, 128, 57, 17.5, 0.78],
  [1.199, 0.812, 0.827, 0.364, 153.2, 0.368, 0.204, 0.21, 0.301, 0.217, -0.202, 0.004, 134, 61, 18.4, 0.33],
  [1.159, 0.827, 0.8, 0.338, 153, 0.39, 0.235, 0.225, 0.291, 0.17, -0.18, 0.013, 146, 62, 20.2, 0.31],
  [1.21, 0.889, 0.768, 0.315, 157.6, 0.413, 0.232, 0.217, 0.308, 0.216, -0.217, 0, 128, 60, 18.8, 0.31],
  [1.226, 0.911, 0.748, 0.311, 155.4, 0.353, 0.214, 0.21, 0.31, 0.208, -0.184, -0.021, 119, 54, 16.7, 0.58],
].map((r) => face(Object.fromEntries(KEYS.map((k, i) => [k, r[i]])), { width: r[12], pd: r[13], noseHeight: r[14], level: r[15] }));

test('average face: neutral traits and believable sizes', () => {
  const { shape, brief, measurements: { mm, z } } = avg.profile;
  for (const k in z) assert.ok(Math.abs(z[k]) < 0.01, k);
  assert.ok(['Oval', 'Round'].includes(shape.primary), shape.primary);
  assert.ok(Math.abs(brief.totalWidth - mm.faceWidth) <= 3);
  assert.ok(brief.lensWidth[0] >= 45 && brief.lensWidth[1] <= 54);
  assert.ok(brief.bridge[0] >= 16 && brief.bridge[1] <= 22);
  assert.ok(brief.temple[0] < brief.temple[1]);
  assert.match(avg.profile.findings.find((f) => f.id === 'face-width').compared, /medium/);
  assert.match(BASIS, /computer-generated/);
});

test('measure() reads deformations of a real mesh in the right direction', () => {
  for (const k in TEMPLATE.z) assert.ok(Number.isFinite(TEMPLATE.z[k]), k);
  assert.ok(TEMPLATE.mm.faceWidth > 120 && TEMPLATE.mm.faceWidth < 155);
  assert.ok(mesh((x, y, z) => [x, y * 1.1, z]).z.length > TEMPLATE.z.length + 1);
  assert.ok(mesh((x, y, z) => [x * (1 + 0.1 * ramp((-y - 1.5) / 4)), y, z]).z.jaw > TEMPLATE.z.jaw + 1);
  assert.ok(mesh((x, y, z) => [x, y, Math.abs(x) < 1.4 && y > 0 ? z - 0.4 * (1 - Math.abs(x) / 1.6) : z]).z.noseHeight < TEMPLATE.z.noseHeight - 1);
  assert.ok(mesh((x, y, z) => [Math.abs(x) > 1.6 && Math.abs(x) < 3 && y > 1.8 && y < 3.4 ? x * 0.88 : x, y, z]).z.eyeSpacing < TEMPLATE.z.eyeSpacing - 1);
  assert.doesNotMatch(JSON.stringify(run(TEMPLATE)), /NaN|undefined|Infinity/);
});

const TRAITS = {
  long: { length: 2 }, short: { length: -1.6, jawAngle: 1 }, square: { jaw: 1.6, chin: 1.2, jawAngle: -1.4 }, heart: { forehead: 1, jaw: -1.4, chin: -1.2, jawAngle: 0.5 },
  jawHeavy: { forehead: -1.3, jaw: 1.3, chin: 0.7 }, lowNose: { noseHeight: -2 }, closeEyes: { eyeSpacing: -1.8 }, lowBrow: { browHeight: -1.5 },
};
test('shape labels follow the traits', () => {
  const label = (k) => run(shifted(TRAITS[k])).profile.shape.primary;
  assert.deepEqual(['long', 'short', 'square', 'heart', 'jawHeavy'].map(label), ['Oblong', 'Round', 'Square', 'Heart', 'Triangle']);
});

test('rankings move in the expected direction', () => {
  const shift = (k, up, down) => { const r = run(shifted(TRAITS[k])); return mean(r, up) - mean(r, down) - (mean(avg, up) - mean(avg, down)); };
  assert.ok(shift('square', ['panto', 'round-wire', 'aviator'], ['rectangle', 'chunky-square', 'slim-rectangle']) > 5, 'angular jaw: curves');
  assert.ok(shift('long', ['round-wire', 'hexagon', 'panto'], ['slim-rectangle', 'slim-oval']) > 5, 'long face: taller lenses');
  assert.ok(shift('short', ['slim-rectangle', 'rectangle'], ['oversized-round', 'round-wire']) > 5, 'short face: lower lenses');
  assert.ok(shift('heart', ['hexagon', 'rimless', 'slim-rectangle'], ['browline', 'trapezoid', 'aviator']) > 5, 'heart: light tops');
  assert.ok(shift('jawHeavy', ['browline', 'cat-eye', 'half-rim'], ['round-wire', 'rimless', 'slim-oval']) > 5, 'wide jaw: weight on top');
  assert.ok(shift('lowNose', ['hexagon', 'half-rim', 'aviator'], ['panto', 'soft-square', 'rectangle']) > 8, 'low bridge: nose pads');
  assert.ok(shift('closeEyes', ['rimless', 'hexagon'], ['chunky-square', 'trapezoid']) > 2, 'close-set eyes: light bridges');
  assert.ok(shift('lowBrow', ['slim-rectangle', 'half-rim'], ['oversized-round', 'browline']) > 4, 'low brows: lower lenses');
  assert.match(run(shifted(TRAITS.lowNose)).profile.brief.bridgeType, /nose pads/i);
});

test('contrast changes presence and colour', () => {
  const hi = run(shifted({}, { level: 0.9 })), lo = run(shifted({}, { level: 0.1 }));
  assert.ok(hi.score('trapezoid') - lo.score('trapezoid') > 5);
  assert.ok(lo.score('rimless') > hi.score('rimless'));
  assert.equal(hi.list.find((r) => r.id === 'soft-square').bestColour, 'black');
  assert.equal(lo.list.find((r) => r.id === 'soft-square').bestColour, 'smoke');
});

test('results are well spread over the comparison faces', () => {
  const n = FACES.length, runs = FACES.map(run), top3 = {}, top5 = {}, shapes = {}, scores = [];
  for (const { profile, list } of runs) {
    shapes[profile.shape.primary] = (shapes[profile.shape.primary] || 0) + 1;
    list.forEach((r, i) => { scores.push(r.score); if (i < 3) top3[r.id] = (top3[r.id] || 0) + 1; if (i < 5) top5[r.id] = (top5[r.id] || 0) + 1; });
  }
  assert.ok(Object.keys(shapes).length >= 5, JSON.stringify(shapes));
  assert.ok(Math.max(...Object.values(shapes)) < n * 0.45, JSON.stringify(shapes));
  assert.ok(runs.filter((r) => r.profile.shape.blend[0].pct > 75).length <= n * 0.1);
  for (const f of FRAMES) {
    assert.ok(top5[f.id] >= 1, `${f.id} never reaches the top 5`);
    assert.ok((top3[f.id] || 0) <= n * 0.5, `${f.id} is top 3 for ${top3[f.id]} of ${n}`);
  }
  scores.sort((a, b) => a - b);
  assert.ok(scores[Math.floor(scores.length * 0.05)] >= 32 && scores[Math.floor(scores.length * 0.95)] <= 92);
  // No single trait decides the order: compare how much each one moves scores within a face.
  const sway = {};
  for (const m of FACES) for (const k of ['lines', 'depth', 'balance', 'brow', 'contrast', 'hold']) {
    const p = FRAMES.map((f) => terms(m, f).find((t) => t.key === k)?.pts || 0), mu = p.reduce((a, b) => a + b) / p.length;
    sway[k] = (sway[k] || 0) + Math.sqrt(p.reduce((a, b) => a + (b - mu) ** 2, 0) / p.length) / n;
  }
  const total = Object.values(sway).reduce((a, b) => a + b);
  for (const k in sway) assert.ok(sway[k] < total * 0.3, `${k} dominates: ${JSON.stringify(sway)}`);
});

test('TYPICAL is in step with the catalogue and weights', () => {
  for (const f of FRAMES) {
    assert.ok(f.id in TYPICAL, `${f.id} has no TYPICAL value`);
    const now = FACES.reduce((s, m) => s + terms(m, f).reduce((a, t) => a + t.pts, 0), 0) / FACES.length;
    assert.ok(Math.abs(now - TYPICAL[f.id]) < 5, `${f.id}: ${now.toFixed(1)} against ${TYPICAL[f.id]}. Recompute TYPICAL after changing weights or frame sizes.`);
  }
});

test('output is complete and never NaN', () => {
  for (const m of [...FACES, ...Object.values(TRAITS).map((t) => shifted(t)), shifted({ length: 9, jaw: -9, noseHeight: -9 }, { width: 100, pd: 50 })]) {
    const { list, profile } = run(m);
    assert.equal(list.length, FRAMES.length);
    assert.ok(list[0].score - list.at(-1).score >= 10);
    assert.doesNotMatch(JSON.stringify([list, profile]), /NaN|null mm|undefined|Infinity/);
    assert.equal(profile.shape.blend.reduce((s, b) => s + b.pct, 0), 100);
    assert.ok(new Set(list.map((r) => r.pros.join())).size >= 13, 'reasons vary');
    for (const r of list) {
      const f = FRAMES.find((q) => q.id === r.id), lens = r.scale * f.A;
      assert.ok(Math.abs(lens - Math.round(lens)) < 1e-6 && r.scale >= 0.88 && r.scale <= 1.12);
      assert.match(r.sizeLabel, /^\d+□\d+–\d+$/);
      assert.ok(f.colours.includes(r.bestColour));
      assert.ok(r.pros.length + r.cons.length > 0);
    }
    for (const f of profile.findings) if (f.line) assert.ok(f.line.a < 468 && f.line.b < 468);
  }
});

test('works without contrast, pupil distance or a profile', () => {
  const p = analyse(measure({ local: Float32Array.from(v), mmPerUnit: 9.2 }));
  assert.ok(p.measurements.mm.pd > 50 && p.measurements.mm.pd < 70);
  assert.doesNotMatch(JSON.stringify(recommend(p, FRAMES)), /NaN|undefined/);
  const f = FRAMES[0];
  assert.equal(fitFor(null, f).scale, 1);
  assert.equal(Math.round(fitFor(null, f, 1).scale * f.A), f.A + 2);
  assert.equal(fitFor(avg.profile, f).scale, avg.list.find((r) => r.id === f.id).scale);
  const again = run(TEMPLATE); // survives storage
  assert.deepEqual(recommend(JSON.parse(JSON.stringify(again.profile)), FRAMES), again.list);
});

test('samplePhoto reads contrast from pixels', () => {
  const photo = (skin, dark) => {
    const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
    [[50, .3, .6], [280, .7, .6], [117, .3, .55], [346, .7, .55], [151, .5, .2], [234, .1, .5], [454, .9, .5]].forEach(([i, x, y]) => (landmarks[i] = { x, y }));
    [105, 334, 52, 282, 63, 293, 468, 473].forEach((i) => (landmarks[i] = { x: 0.5, y: 0.4 }));
    const getImageData = (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(y > 190 && y < 210 && x > 230 && x < 270 ? dark : skin) });
    return samplePhoto({ width: 500, height: 500, getContext: () => ({ getImageData }) }, landmarks);
  };
  assert.equal(photo(210, 40).label, 'High contrast');
  assert.equal(photo(150, 120).label, 'Low contrast');
  assert.equal(photo(80, 80).level, 0);
});
