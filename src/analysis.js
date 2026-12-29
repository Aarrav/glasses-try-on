// Face measurements -> plain-language findings -> scored frame suggestions.
// Pure functions. Only samplePhoto() touches a canvas.
//
// What this is based on: proportions are compared with about 100 computer-generated adult faces (SFHQ, MIT
// licence) measured by this same tracker; sizes come from the iris, which varies little between adults. Fit rules (bridge, width, pupil centring) are
// practical optics. Style rules (contrast face lines, balance proportions) are optician convention.
import { layout, COLOURS } from './frames.js';

export const BASIS = 'Your proportions are compared with about 100 computer-generated faces measured by this same tracker, not with a medical or population study. Fit advice (width, bridge, pupil position) is practical. Style advice follows common optician conventions, and the score shows how much better a frame fits you than it fits most of those faces. Trust your own eye over the score.';

const clamp = (x, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, x));
const mean = (...a) => a.reduce((s, x) => s + x, 0) / a.length;
const r0 = (x) => Math.round(x);
const layouts = new Map();
const layoutOf = (f) => layouts.get(f) || (layouts.set(f, layout(f)), layouts.get(f));

/* ---------- raw geometry ---------- */

const PUPIL = [159, 145, 386, 374];

function geometry(local) {
  const P = (i) => [local[i * 3], local[i * 3 + 1], local[i * 3 + 2]];
  const X = (i) => local[i * 3], Y = (i) => local[i * 3 + 1], Z = (i) => local[i * 3 + 2];
  const d = (a, b) => Math.hypot(...P(a).map((v, k) => v - P(b)[k]));
  // Jaw corner angle in the frontal plane: smaller = more defined corner.
  const corner = (a, b, c) => {
    const u = [X(a) - X(b), Y(a) - Y(b)], v = [X(c) - X(b), Y(c) - Y(b)];
    return (Math.acos(clamp((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)))) * 180) / Math.PI;
  };
  const pupilY = mean(...PUPIL.map(Y));
  const eyeOuter = d(33, 263);
  const eyeZ = mean(Z(33), Z(133), Z(263), Z(362));
  return {
    length: d(10, 152), cheek: d(234, 454), temple: d(127, 356), forehead: d(54, 284), jaw: d(172, 397), chin: d(176, 400),
    jawAngle: mean(corner(132, 172, 176), corner(361, 397, 400)),
    eyeOuter, eyeInner: d(133, 362), pupilY, eyeZ,
    browHeight: mean(Y(105), Y(52), Y(334), Y(282)) - pupilY,
    browTilt: mean((Y(70) - Y(107)) / Math.abs(X(70) - X(107)), (Y(300) - Y(336)) / Math.abs(X(300) - X(336))),
    noseWidth: mean(d(188, 412), d(174, 399)),
    noseHeight: mean(Z(168), Z(6)) - mean(Z(133), Z(362)),
    noseLength: Y(168) - Y(2),
    cheekDepth: mean(Z(50), Z(117), Z(280), Z(346)) - eyeZ,
    earDepth: Math.max(Z(168), eyeZ + 1.2) - mean(Z(127), Z(356)),
  };
}

const ratiosOf = (g) => ({
  length: g.length / g.cheek, forehead: g.forehead / g.cheek, jaw: g.jaw / g.cheek, chin: g.chin / g.cheek, jawAngle: g.jawAngle,
  eyeSpacing: g.eyeInner / g.eyeOuter, noseHeight: g.noseHeight / g.eyeOuter, noseWidth: g.noseWidth / g.eyeOuter,
  noseLength: g.noseLength / g.length, browHeight: g.browHeight / g.eyeOuter, browTilt: g.browTilt, cheekDepth: g.cheekDepth / g.eyeOuter,
});
// Average and spread of each ratio over the comparison faces.
export const REFERENCE = {
  length: [1.2, 0.06], forehead: [0.857, 0.03], jaw: [0.795, 0.03], chin: [0.328, 0.023], jawAngle: [151, 5],
  eyeSpacing: [0.385, 0.019], noseHeight: [0.218, 0.017], noseWidth: [0.216, 0.01], noseLength: [0.295, 0.013],
  browHeight: [0.222, 0.036], browTilt: [-0.163, 0.06], cheekDepth: [0.004, 0.026],
};
const CONTRAST = [0.45, 0.24];
const contrastZ = (c) => (c - CONTRAST[0]) / CONTRAST[1];
const contrastBand = (c) => (contrastZ(c) > 0.7 ? 1 : contrastZ(c) < -0.7 ? -1 : 0);
export const zScores = (ratios) => Object.fromEntries(Object.entries(REFERENCE).map(([k, [avg, sd]]) => [k, clamp((ratios[k] - avg) / sd, -3, 3) || 0]));

/** Mesh surface depth at a face-local x,y: inverse-distance mean of the nearest vertices. */
function surfaceZ(local, x, y) {
  const near = [];
  for (let i = 0; i < 468; i++) near.push([(local[i * 3] - x) ** 2 + (local[i * 3 + 1] - y) ** 2, local[i * 3 + 2]]);
  near.sort((a, b) => a[0] - b[0]);
  let w = 0, z = 0;
  for (const [d2, vz] of near.slice(0, 5)) { const k = 1 / (d2 + 0.01); w += k; z += k * vz; }
  return z / w;
}

export function measure({ local, mmPerUnit, pdMm, contrast }) {
  const k = mmPerUnit > 0 ? mmPerUnit : 10;
  const g = geometry(local), ratios = ratiosOf(g), z = zScores(ratios);
  const mm = {};
  for (const key of ['length', 'cheek', 'temple', 'forehead', 'jaw', 'chin', 'eyeInner', 'browHeight', 'noseWidth', 'noseHeight', 'noseLength', 'earDepth']) mm[key] = +(g[key] * k).toFixed(1);
  mm.pd = +(pdMm > 40 && pdMm < 85 ? pdMm : (g.eyeInner + (g.eyeOuter - g.eyeInner) / 2) * k).toFixed(1);
  mm.faceWidth = +mean(mm.cheek, mm.temple).toFixed(1);
  // Depths in front of the eyelids, in mm, along the nose ridge and the cheeks. Used to seat a frame the way stage.js does.
  const Z = (i) => local[i * 3 + 2], Y = (i) => local[i * 3 + 1];
  const lids = Math.max(...PUPIL.map(Z)), px = mm.pd / 2 / k + 0.25;
  const eyeY = mean(...[33, 133, 159, 145, 263, 362, 386, 374].map(Y));
  const ridge = [9, 8, 168, 6, 197, 195, 5].map((i) => ({ up: +((Y(i) - eyeY) * k).toFixed(1), z: +((Z(i) - lids) * k).toFixed(1) })).reverse();
  const cheek = [30, 26, 22, 18, 14].map((down) => {
    const y = eyeY - down / k;
    return { up: -down, z: +((mean(surfaceZ(local, px, y), surfaceZ(local, -px, y)) - lids) * k).toFixed(1) };
  });
  return { mm, z, ratios, ridge, cheek, contrast: contrast && Number.isFinite(contrast.level) ? contrast : null };
}

/** Contrast between brows/irises and skin, from an evenly lit frontal photo. Robust to colour cast, not to harsh shadow. */
export function samplePhoto(canvas, landmarks) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const W = canvas.width, H = canvas.height;
  const face = Math.abs(landmarks[454].x - landmarks[234].x) * W;
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lightness = (idx, size) => {
    const s = Math.max(2, Math.round(face * size)), all = [];
    for (const i of idx) {
      const p = landmarks[i]; if (!p) continue;
      const x = Math.round(p.x * W - s / 2), y = Math.round(p.y * H - s / 2);
      if (x < 0 || y < 0 || x + s > W || y + s > H) continue;
      const { data } = ctx.getImageData(x, y, s, s);
      for (let j = 0; j < data.length; j += 4) {
        const Yl = 0.2126 * lin(data[j]) + 0.7152 * lin(data[j + 1]) + 0.0722 * lin(data[j + 2]);
        all.push(Yl > 0.008856 ? 116 * Math.cbrt(Yl) - 16 : 903.3 * Yl);
      }
    }
    all.sort((a, b) => a - b);
    return all.length ? all[all.length >> 1] : NaN;
  };
  const skin = lightness([50, 280, 117, 346, 151], 0.04);
  const brows = lightness([105, 334, 52, 282, 63, 293], 0.018);
  const iris = lightness([468, 473], 0.02);
  const dark = Number.isFinite(iris) ? 0.6 * brows + 0.4 * iris : brows;
  const level = clamp((skin - dark - 10) / 42, 0, 1);
  if (!Number.isFinite(level)) return { level: 0.5, label: 'Medium contrast' };
  return { level: +level.toFixed(2), label: ['Low contrast', 'Medium contrast', 'High contrast'][contrastBand(level) + 1] };
}

/* ---------- face shape ---------- */

const SHAPES = { //      length forehead jaw  chin  jawAngle
  Oval: [0.4, 0, -0.2, 0, 0.3],
  Round: [-1.3, 0, 0.3, 0.4, 0.8],
  Square: [-0.5, 0.4, 1.4, 1, -1],
  Oblong: [1.7, 0, 0.3, 0.2, 0],
  Heart: [0, 0.9, -1.3, -1.1, 0],
  Diamond: [0.3, -1.2, -0.9, -0.8, 0],
  Triangle: [0, -1.2, 1.2, 0.7, -0.2],
};
const SHAPE_TEXT = {
  Oval: 'a little longer than wide, with no single part standing out',
  Round: 'close to as wide as it is long, with soft jaw corners',
  Square: 'a jaw nearly as wide as your cheekbones, with defined corners',
  Oblong: 'clearly longer than it is wide, with even widths from forehead to jaw',
  Heart: 'wider at the forehead, narrowing to the chin',
  Diamond: 'widest at the cheekbones, narrower at the forehead and jaw',
  Triangle: 'wider at the jaw than at the forehead',
};

function shapeOf(z) {
  const v = [z.length, z.forehead, z.jaw, z.chin, z.jawAngle], w = [1.3, 1, 1.2, 0.8, 0.6];
  const raw = Object.entries(SHAPES).map(([name, p]) => [name, Math.exp(-p.reduce((s, q, i) => s + w[i] * (q - v[i]) ** 2, 0) / 3)]);
  const sum = raw.reduce((s, r) => s + r[1], 0) || 1;
  const blend = raw.map(([name, e]) => ({ name, pct: Math.round((e / sum) * 100) })).sort((a, b) => b.pct - a.pct);
  blend[0].pct += 100 - blend.reduce((s, b) => s + b.pct, 0);
  const [a, b] = blend;
  const secondary = b.pct >= 20 ? b.name : null;
  return { primary: a.name, secondary, blend, summary: `Your face reads as ${a.name.toLowerCase()}: ${SHAPE_TEXT[a.name]}.${secondary ? ` It also has some ${secondary.toLowerCase()} features.` : ''}` };
}

/* ---------- shared preferences, used by both the shopping brief and the scorer ---------- */

const armLength = (mm) => clamp(5 * r0((mm.earDepth + 72) / 5), 135, 150); // front to ear, plus the part behind it
const targetWidth = (m) => clamp(m.mm.faceWidth * 1.01, 120, 146); // a front as wide as the face, so the arms run straight back; kept to widths shops sell
const bridgeTarget = (m) => clamp(19 + 0.8 * (m.mm.noseWidth - 18.5), 15, 24);
/** -1 = angular lines, +1 = soft lines. */
const softness = (z) => clamp((-(0.35 * z.jaw + 0.25 * z.chin) + 0.4 * z.jawAngle + 0.3 * Math.max(0, -z.length)) / 1.1);
const wantedDepth = (z) => clamp(0.79 + 0.075 * z.length, 0.62, 0.97); // lens height / lens width

const word = (z, more, less, base = 'close to average') => (Math.abs(z) < 0.6 ? base : `${Math.abs(z) > 1.7 ? 'much ' : ''}${z > 0 ? more : less} than average`);

/* ---------- analysis ---------- */

/** Raise when Measurements change shape: older stored profiles must then be rescanned, not reused. */
export const PROFILE_VERSION = 2;

export function analyse(m) {
  const { mm, z } = m, shape = shapeOf(z), T = targetWidth(m), soft = softness(z), pct = (a) => `${r0((a / mm.cheek) * 100)}% of your face width`;
  const size = T < 127 ? 'small' : T > 138 ? 'large' : 'medium';
  const pick = (v, t, hi, mid, lo) => (v > t ? hi : v < -t ? lo : mid);
  const f = [];
  const add = (id, title, value, compared, level, meaning, a, b) => f.push({ id, title, value, compared, level: +clamp(level).toFixed(2), meaning, line: a == null ? null : { a, b } });

  add('face-width', 'Face width', `${r0(mm.faceWidth)} mm`, `suits ${size} frames`, (T - 133) / 14,
    `Measured ear to ear. Look for frames about ${r0(T)} mm wide in total, so the arms run straight back without pressing or flaring out.`, 234, 454);
  add('face-length', 'Length to width', `${(mm.length / mm.cheek).toFixed(2)} to 1`, word(z.length, 'longer', 'shorter'), z.length / 2,
    pick(z.length, 0.6, 'Taller lenses fill more of the length. Very low, narrow lenses would make it look longer.', 'Most lens heights stay in proportion.', 'Lenses that are wider than they are tall add length. Very tall lenses take up a lot of the face.'), 10, 152);
  add('forehead', 'Forehead', `${r0(mm.forehead)} mm`, word(z.forehead, 'wider', 'narrower'), z.forehead / 2,
    `${pct(mm.forehead)}. ${pick(z.forehead, 0.6, 'Lighter upper rims avoid adding width here.', 'It leaves both light and heavy upper rims open.', 'A stronger upper rim adds width here.')}`, 54, 284);
  add('jaw', 'Jaw', `${r0(mm.jaw)} mm`, word(z.jaw, 'wider', 'narrower'), z.jaw / 2,
    `${pct(mm.jaw)}. ${pick(z.jaw, 0.6, 'Frames with more weight along the top balance it.', 'It does not pull the choice in either direction.', 'Frames that are light or rounded at the bottom follow this narrowing.')}`, 172, 397);
  add('jaw-lines', 'Jaw and chin lines', soft > 0.3 ? 'Soft' : soft < -0.3 ? 'Angular' : 'In between', soft > 0.3 ? 'softer than average' : soft < -0.3 ? 'more angular than average' : 'close to average', -soft,
    pick(soft, 0.3, 'By convention, frames with corners add definition.', 'Both curved and angular frames can work.', 'By convention, curved frames offset the corners.'));
  add('brow-height', 'Brow height', `${r0(mm.browHeight)} mm`, word(z.browHeight, 'higher', 'lower'), z.browHeight / 2,
    `Height of your brows above your pupils. The frame's top edge looks tidiest at or just under the brow, ${pick(z.browHeight, 0.6, 'so you have room for taller lenses.', 'which suits lenses of medium height.', 'so tall lenses would cover your brows.')}`, 159, 52);
  add('brow-tilt', 'Brow line', z.browTilt > 0.6 ? 'Rises outward' : z.browTilt < -0.6 ? 'Slopes down outward' : 'Fairly level', word(z.browTilt, 'more lifted', 'more sloped'), z.browTilt / 2,
    pick(z.browTilt, 0.6, 'Frames with raised outer corners follow this line.', 'Straight or gently curved top edges follow this line.', 'Rounded top edges follow this line. A dead-straight top edge would cut across it.'), 107, 70);
  add('eye-spacing', 'Eye spacing', `${r0(mm.eyeInner)} mm`, word(z.eyeSpacing, 'wider set', 'closer set'), z.eyeSpacing / 2,
    pick(z.eyeSpacing, 0.6, 'A darker, more visible bridge (the part over the nose) draws the eyes together.', 'Any bridge style (the part over the nose) works.', 'A thin or clear bridge (the part over the nose) leaves more open space between the eyes.'), 133, 362);
  add('pupil-distance', 'Pupil distance', `${r0(mm.pd)} mm`, mm.pd > 67 ? 'wider than average' : mm.pd < 59 ? 'narrower than average' : 'close to average', (mm.pd - 63) / 8,
    'Your eyes should sit near the middle of each lens. This keeps prescription lenses thinner. An estimate within about 3 mm: your optician will measure it properly.', 159, 386);
  add('nose-width', 'Nose bridge width', `${r0(mm.noseWidth)} mm`, word(z.noseWidth, 'wider', 'narrower'), z.noseWidth / 2,
    `Look for a bridge size of about ${r0(bridgeTarget(m))} mm. It is the second number printed inside the arm.`, 188, 412);
  add('nose-height', 'Nose bridge height', `${r0(mm.noseHeight)} mm`, word(z.noseHeight, 'higher', 'lower'), z.noseHeight / 2,
    pick(z.noseHeight, 0.6, 'Plastic frames can rest directly on your nose without sliding.', 'Both fixed plastic bridges and adjustable nose pads should hold.', 'Fixed plastic bridges may slide or rest on your cheeks. Adjustable nose pads, or a "low bridge fit" version, hold better.'), 168, 6);
  add('nose-length', 'Nose length', `${r0(mm.noseLength)} mm`, word(z.noseLength, 'longer', 'shorter'), z.noseLength / 2,
    pick(z.noseLength, 0.6, 'A solid bridge breaks up the length. A high double bridge adds to it.', 'It does not affect the choice much.', 'A high, thin bridge shows more of the nose and makes it look longer.'), 168, 2);
  add('cheeks', 'Cheek fullness', z.cheekDepth > 0.6 ? 'Forward' : z.cheekDepth < -0.6 ? 'Flatter' : 'Medium', word(z.cheekDepth, 'more forward', 'flatter'), z.cheekDepth / 2,
    pick(z.cheekDepth, 0.6, 'Tall lenses may touch your cheeks when you smile. Check this in the shop.', 'Most lens heights clear your cheeks.', 'You have room for tall lenses.'), 50, 280);
  if (m.contrast) {
    const c = m.contrast.level;
    add('contrast', 'Brow and eye contrast', m.contrast.label.replace(/ contrast$/i, ''), word(contrastZ(c), 'higher', 'lower'), contrastZ(c) / 2,
      `How dark your brows and eyes are next to your skin, in this light. ${contrastBand(c) > 0 ? 'Dark, solid frames match that contrast.' : contrastBand(c) < 0 ? 'Light metals, clear and warm tones blend in. Black will stand out more.' : 'Mid tones such as tortoise are a safe start.'}`);
  }

  return { version: PROFILE_VERSION, createdAt: new Date().toISOString(), measurements: m, shape, findings: f, brief: briefOf(m, T, soft) };
}

function briefOf(m, T, soft) {
  const { mm, z } = m, bridge = r0(bridgeTarget(m)), lens = r0((T - bridge - 14) / 2);
  const arm = armLength(mm);
  const look = [], avoid = [];
  look.push(soft > 0.3 ? 'Frames with defined corners: soft square, rectangle, hexagon' : soft < -0.3 ? 'Curved frames: panto, round, oval' : 'In-between shapes, such as panto and soft square');
  if (soft > 0.3) avoid.push('Perfect circles, which repeat your softer lines'); if (soft < -0.3) avoid.push('Boxy frames with sharp corners');
  const wd = wantedDepth(z);
  if (z.length > 0.6) { look.push(`Taller lenses, at least ${r0(lens * (wd - 0.08))} mm high`); avoid.push('Low, narrow lenses'); }
  if (z.length < -0.6) { look.push(`Lenses clearly wider than tall, up to ${r0(lens * (wd + 0.06))} mm high`); avoid.push('Very tall or oversized lenses'); }
  const top = z.forehead - z.jaw;
  if (top > 0.9) { look.push('Light upper rims, or thin metal and rimless'); avoid.push('Heavy browline frames'); }
  if (top < -0.9) { look.push('More weight along the top: browline, cat-eye, half-rim'); avoid.push('Frames that are heaviest at the bottom'); }
  if (z.noseHeight < -0.6) avoid.push('Fixed plastic bridges, unless marked "low bridge fit"');
  if (z.browHeight < -0.8) avoid.push('Lenses tall enough to cover your brows');
  if (z.cheekDepth > 1.5) avoid.push('Very tall lenses, which may touch your cheeks when you smile');
  if (z.eyeSpacing < -0.8) look.push('A thin or clear bridge'); if (z.eyeSpacing > 0.8) look.push('A darker, visible bridge');
  if (!avoid.length) avoid.push('Nothing in particular. Get the size right first, then follow your taste');
  const c = m.contrast?.level;
  return {
    lensWidth: [lens - 2, lens + 1], bridge: [bridge - 1, bridge + 1], temple: [arm - 5, arm].map((x) => clamp(x, 135, 150)), totalWidth: r0(T),
    lookFor: look, avoid,
    bridgeType: z.noseHeight < -0.6 ? 'Adjustable nose pads, or plastic frames marked "low bridge fit"' : z.noseHeight > 0.6 ? 'Either type: plastic bridges and nose pads should both hold' : 'Either type. Nose pads are easier to fine-tune',
    colours: c == null ? 'Tortoise or dark metal is a safe start' : contrastBand(c) > 0 ? 'Black, navy and other dark, solid colours' : contrastBand(c) < 0 ? 'Gold, silver, clear and honey tones' : 'Tortoise, gunmetal and other mid tones',
  };
}

/* ---------- sizing ---------- */

function sized(m, f, step = 0) {
  const L = layoutOf(f);
  const need = m ? (targetWidth(m) * f.width) / L.total : 1;
  const A = clamp(r0(f.A * clamp(need, 0.88, 1.12)), Math.ceil(f.A * 0.88), Math.floor(f.A * 1.12));
  const lens = clamp(A + 2 * r0(step), Math.ceil(f.A * 0.82), Math.floor(f.A * 1.18));
  const scale = lens / f.A, dbl = r0(f.dbl * scale), temple = m ? armLength(m.mm) : f.temple;
  return { need, scale, lens, dbl, B: f.B * scale, sizeLabel: `${lens}□${dbl}–${temple}`, totalMm: r0(L.total * scale) };
}

export function fitFor(profile, frame, sizeStep = 0) {
  const m = profile?.measurements, s = sized(m, frame, sizeStep);
  let note = 'Standard size. Scan your face to get your own size.';
  if (m) {
    const d = s.totalMm - r0(targetWidth(m) * frame.width);
    note = Math.abs(d) <= 3 ? 'Right width for your face' : `${Math.abs(d)} mm ${d > 0 ? 'wider' : 'narrower'} than your ideal for this style`;
  } else if (sizeStep) note = `${Math.abs(s.lens - frame.A)} mm ${sizeStep > 0 ? 'wider' : 'narrower'} per lens than standard`;
  return { scale: s.scale, sizeLabel: s.sizeLabel, totalMm: s.totalMm, note };
}

/* ---------- recommendations ---------- */

const LOOK = {
  panto: 'The rounded lower half', 'soft-square': 'The straight sides', 'round-wire': 'The full circle', 'slim-rectangle': 'The crisp, low rectangle', browline: 'The squared upper rim',
  aviator: 'The teardrop curve', 'half-rim': 'The straight top edge', rimless: 'The soft-cornered shape', rectangle: 'The defined corners', trapezoid: 'The angled sides', 'chunky-square': 'The boxy outline',
  'cat-eye': 'The upswept corners', hexagon: 'The six flat sides', 'slim-oval': 'The smooth oval', 'oversized-square': 'The big square outline', 'oversized-round': 'The large circle',
};
const lookOf = (f) => LOOK[f.id] || (f.angular > 0.5 ? 'The angular outline' : 'The curved outline');
const TONE = { dark: 1, mid: 0.5, soft: 0 };

function bestColour(f, level) {
  const want = level == null ? 0.5 : (contrastBand(level) + 1) / 2;
  return f.colours.map((c, i) => [Math.abs(TONE[COLOURS[c]?.tone ?? 'mid'] - want) + i * 0.01, c]).sort((a, b) => a[0] - b[0])[0][1];
}

const interp = (pts, up) => {
  if (up <= pts[0].up) return pts[0].z;
  for (let i = 1; i < pts.length; i++) if (up <= pts[i].up) { const a = pts[i - 1], b = pts[i]; return a.z + ((b.z - a.z) * (up - a.up)) / (b.up - a.up || 1); }
  return pts[pts.length - 1].z;
};

/** Where the frame ends up on this face. Mirrors seat() in stage.js so the sentences match the picture. */
function seatOf(m, f, s) {
  const L = layoutOf(f), solid = f.build === 'acetate', k = s.scale;
  const below = Math.max(1.5, (f.B - 26) * 0.2) * k; // pupil height above the lens centre
  const front = Math.max(interp(m.ridge, (L.bridgeY - (solid ? 1 : -1)) * k - below) + (solid ? 3 : 2.4), 11);
  const lower = (f.B / 2 + (f.rim ? f.rim[2] : 1)) * k;
  const clear = front - lower * Math.sin(0.105) - (solid ? 3.9 : 2) * k - interp(m.cheek, -(below + lower));
  return { rise: s.B / 2 - below + L.topRim * k, clear };
}

export function terms(m, f, s = sized(m, f)) {
  const { mm, z } = m, { rise, clear } = seatOf(m, f, s), out = [];
  // v: -1 (works against) .. +1 (works for). `say` is only used when the effect is big enough to matter.
  const add = (key, w, v, pro, con) => { if (Number.isFinite(v)) out.push({ key, pts: w * clamp(v), text: v > 0 ? pro : con }); };
  const pads = f.bridge === 'pads', H = r0(s.B), jawPct = r0((mm.jaw / mm.cheek) * 100), ratio = (mm.length / mm.cheek).toFixed(2);
  const Look = lookOf(f), it = Look.replace(/^The/, 'the');

  // 1. Lines: contrast between face and frame.
  const soft = softness(z), edge = (f.angular - 0.5) * 2;
  if (Math.abs(soft) > 0.3) add('lines', 12, soft * edge * 1.2,
    soft > 0 ? `${Look} add${/s$/.test(Look) ? '' : 's'} definition to your softer jaw line.` : `${Look} offset${/s$/.test(Look) ? '' : 's'} your angular jaw, which is ${jawPct}% of your face width.`,
    soft > 0 ? `${Look} repeat${/s$/.test(Look) ? '' : 's'} your soft jaw line instead of adding definition.` : `${Look} repeat${/s$/.test(Look) ? '' : 's'} the corners of your jaw.`);
  else add('lines', 6, 1 - Math.abs(edge) * 1.6, `Your jaw line is neither sharp nor soft, and ${it} sit${/s$/.test(Look) ? '' : 's'} in between too.`, `${Look} will be a strong statement next to your fairly neutral jaw line.`);

  // 2. Lens height against face length.
  const gap = f.B / f.A - wantedDepth(z), long = z.length > 0.6, short = z.length < -0.6;
  const vD = 1 - Math.abs(gap) / 0.13;
  add('depth', long || short ? 10 : 6, vD,
    long ? `Lenses ${H} mm high fill more of your longer face (${ratio} times as long as wide).` : short ? `At ${H} mm high, the lenses keep your shorter face (${ratio} times as long as wide) from looking crowded.` : `Lenses ${H} mm high suit your average face length.`,
    gap > 0 ? `Lenses ${H} mm high take up a lot of your face, which is ${ratio} times as long as wide.` : `Lenses only ${H} mm high look small on your face, which is ${ratio} times as long as wide.`);

  // 3. Forehead against jaw.
  const top = z.forehead - z.jaw, heavy = f.topHeavy - 0.4;
  if (Math.abs(top) > 0.5) add('balance', 10, -(top / 1.5) * heavy * 2.4,
    top > 0 ? `Little weight along the top, so it adds no width to your forehead (${r0(mm.forehead)} mm, jaw ${r0(mm.jaw)} mm).` : `The stronger top edge balances a jaw that is wide for your forehead (${r0(mm.jaw)} mm against ${r0(mm.forehead)} mm).`,
    top > 0 ? `The ${f.weight > 0.4 ? 'heavy' : 'strong'} top edge adds width where you are already widest: forehead ${r0(mm.forehead)} mm, jaw ${r0(mm.jaw)} mm.` : `With little weight on top, it does nothing to balance a jaw that is wide for your forehead (${r0(mm.jaw)} mm against ${r0(mm.forehead)} mm).`);

  // 4. Nose: does it hold?
  const nh = z.noseHeight;
  add('hold', nh < -0.6 ? 14 : 6, pads ? (nh < -0.6 ? 0.8 : 0.45) : nh < -0.6 ? nh * 0.55 : 0.25 + nh * 0.4,
    pads ? (nh < -0.6 ? `Adjustable nose pads can hold it up on your low nose bridge (${r0(mm.noseHeight)} mm).` : 'Adjustable nose pads let an optician fine-tune how it sits.') : `Your nose bridge is high enough (${r0(mm.noseHeight)} mm) for the plastic to rest on it directly.`,
    `The fixed plastic bridge may slide down your low nose bridge (${r0(mm.noseHeight)} mm). Ask for a "low bridge fit" version.`);
  const bt = bridgeTarget(m), db = s.dbl - bt;
  add('bridge', 6, 1 - Math.abs(db) / (pads ? 3.2 : 2), `The ${s.dbl} mm bridge, the gap between the lenses, matches your nose width.`,
    db > 0 ? `The bridge is ${s.dbl} mm wide and your nose suits about ${r0(bt)} mm, so it may sit low.` : `The bridge is ${s.dbl} mm wide and your nose suits about ${r0(bt)} mm, so it may pinch.`);

  // 5. Pupils in the lenses.
  const dec = ((f.A + f.dbl) * s.scale - mm.pd) / 2;
  add('pupils', 7, 1 - Math.abs(dec - 2.5) / 3, `Your eyes sit close to the centre of each lens (${Math.abs(dec).toFixed(0)} mm off), which keeps prescription lenses thinner.`,
    dec > 0 ? `Your eyes sit ${r0(dec)} mm closer to the nose than the lens centres, so a strong prescription would be thicker at the outer edge.` : `Your eyes sit ${r0(-dec)} mm outside the lens centres, so the lenses look small between your eyes.`);

  // 6. Can you buy it in your width?
  const off = Math.abs(s.need - 1);
  add('width', 6, 1 - off / 0.055, `It comes close to your width in a standard size (lens width ${s.lens} mm).`,
    s.need > 1 ? `You need a large version (lens width ${s.lens} mm). The usual ${f.A} mm would be narrow on you.` : `You need a small version (lens width ${s.lens} mm). The usual ${f.A} mm would be wide on you.`);

  // 7. Top edge against brows.
  const over = rise - mm.browHeight;
  add('brow', over > 4.5 ? 12 : 8, over > 1.5 ? 1 - (over - 1.5) / 3 : over < -5 ? 1 - (-5 - over) / 4 : 1,
    Math.abs(over) < 1.5 ? `The top edge lines up with your brows, ${r0(mm.browHeight)} mm above your pupils.` : over > 0 ? 'The top edge sits just over your brows and leaves their upper line visible.' : `The top edge sits about ${r0(-over)} mm below your brows, so they stay visible.`,
    over > 0 ? `The top edge reaches about ${r0(over)} mm above your brows and hides them.` : `The top edge sits ${r0(-over)} mm below your brows, which leaves a wide gap.`);
  if (Math.abs(z.browTilt) > 0.6) add('tilt', 4, z.browTilt > 0 ? (f.outline === 'catEye' ? 1 : f.topHeavy - 0.45) : (0.5 - f.angular) * 1.6,
    z.browTilt > 0 ? 'The top edge follows your brows as they rise outward.' : 'The curved top edge follows your brows as they slope down outward.',
    z.browTilt > 0 ? 'The flat, light top edge does not follow your rising brows.' : 'The straight top edge cuts across your sloping brows.');

  // 8. Lower rim against cheeks.
  add('cheeks', 7, clear < 5 ? (clear - 5) / 3 : (clear - 5) / 25, `The lower rim clears your cheeks by about ${r0(clear)} mm.`, `The lower rim sits only about ${Math.max(0, r0(clear))} mm from your cheeks, so it may lift when you smile.`);

  // 9. Presence against natural contrast.
  const c = m.contrast?.level, presence = clamp(0.44 + 0.2 * contrastZ(c ?? CONTRAST[0]), 0.1, 0.95);
  if (c != null) add('contrast', 7, 1 - Math.abs(f.weight - presence) / 0.3,
    contrastBand(c) > 0 ? 'Its solid look matches the strong contrast of your brows and eyes.' : contrastBand(c) < 0 ? 'Its light look matches the gentle contrast of your brows and eyes.' : 'Its visual weight matches your medium brow and eye contrast.',
    f.weight > presence ? 'It is bold next to the contrast of your brows and eyes, so people notice the glasses first.' : 'It is faint next to the contrast of your brows and eyes, so it nearly disappears.');

  // 10. Eye spacing and nose length: small nudges.
  if (Math.abs(z.eyeSpacing) > 0.6) add('eyes', 5, z.eyeSpacing * (f.weight - 0.42) * 1.6,
    z.eyeSpacing < 0 ? `The light bridge leaves space between your closer-set eyes (${r0(mm.eyeInner)} mm apart).` : `The visible bridge draws your wider-set eyes (${r0(mm.eyeInner)} mm apart) together.`,
    z.eyeSpacing < 0 ? `The heavy bridge fills the space between your closer-set eyes (${r0(mm.eyeInner)} mm apart).` : `The faint bridge does little to connect your wider-set eyes (${r0(mm.eyeInner)} mm apart).`);
  if (Math.abs(z.noseLength) > 0.8) add('nose', 4, z.noseLength * (f.doubleBridge ? -0.7 : pads ? -0.15 : 0.4),
    z.noseLength > 0 ? `The solid bridge breaks up the length of your nose (${r0(mm.noseLength)} mm).` : `The high, thin bridge adds length to your shorter nose (${r0(mm.noseLength)} mm).`,
    z.noseLength > 0 ? `The high bridge draws attention to the length of your nose (${r0(mm.noseLength)} mm).` : `The solid bridge covers part of your shorter nose (${r0(mm.noseLength)} mm).`);
  return out;
}

// Points each frame gets on an average comparison face. Taking most of it off makes the score answer "does this suit
// you more than it suits most people?", so safe all-rounders do not win every time. Unknown frames use the middle value.
export const TYPICAL = { panto: 7.3, 'soft-square': 16.9, 'round-wire': 9.3, 'slim-rectangle': 16.2, browline: 17.4, aviator: 15.9, 'half-rim': 20.4, rimless: 20.8, rectangle: 13, trapezoid: 8.3, 'chunky-square': -1.6, 'cat-eye': 14.7, hexagon: 16.8, 'slim-oval': 18.1, 'oversized-square': 2.6, 'oversized-round': -6.3 };
const TYPICAL_MID = 11.9;
const points = (t) => t.reduce((a, x) => a + x.pts, 0);

export function recommend(profile, frames) {
  const m = profile.measurements;
  const rows = frames.map((f) => { const s = sized(m, f); return { f, s, t: terms(m, f, s) }; });
  // A reason that is true of nearly every frame says little, so lead with what sets this one apart.
  const usual = {};
  for (const { t } of rows) for (const x of t) usual[x.key] = (usual[x.key] || 0) + x.pts / rows.length;
  const telling = (x) => Math.abs(x.pts) + 0.8 * Math.sign(x.pts) * (x.pts - usual[x.key]);
  const top = (t, sign, n) => t.filter((x) => x.pts * sign > 1.2).sort((a, b) => telling(b) - telling(a)).slice(0, n).map((x) => x.text);
  const list = rows.map(({ f, s, t }) => ({
    id: f.id, score: r0(clamp(62 + 0.95 * (points(t) - TYPICAL_MID - 0.65 * ((TYPICAL[f.id] ?? TYPICAL_MID) - TYPICAL_MID)), 10, 97)), scale: s.scale, sizeLabel: s.sizeLabel, totalMm: s.totalMm,
    bestColour: bestColour(f, m.contrast?.level), pros: top(t, 1, 3), cons: top(t, -1, 2), verdict: '',
  })).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  list.forEach((r, i) => { r.verdict = i < 3 && r.score >= 60 ? (i ? 'Strong match' : 'Best match') : r.score >= 65 ? 'Good match' : r.score >= 50 ? 'Possible' : 'Less suited'; });
  return list;
}
