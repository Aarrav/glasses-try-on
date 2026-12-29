// The frame collection. Every frame is generated from real optical dimensions in
// millimetres: A = lens width, B = lens height, dbl = bridge (distance between lenses).
import * as THREE from 'three';
import { mergeVertices, toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import ClipperLib from 'clipper-lib';

const N = 120; // points per lens outline
const BEND = 1 / (2 * 330); // face-form curve of the front

/* ---------- lens outlines: +x points to the temple, -x to the nose ---------- */

function superellipse(n, { taper = 0, nasalCut = 0, sweep = 0 } = {}) {
  const pts = [];
  for (let i = 0; i < 360; i++) {
    const t = (i / 360) * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    let x = Math.sign(c) * Math.abs(c) ** (2 / n);
    let y = Math.sign(s) * Math.abs(s) ** (2 / n);
    x *= 1 + taper * y;
    if (x < 0 && y < 0) x *= 1 - nasalCut * y * y;
    if (y > 0) y += sweep * Math.max(0, x) ** 2 * y;
    pts.push([x, y]);
  }
  return pts;
}

function spline(points) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal');
  return curve.getSpacedPoints(360).slice(0, -1).map((p) => [p.x, p.y]);
}

function polygon(points, r) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i], a = points[(i + n - 1) % n], b = points[(i + 1) % n];
    const toward = (q) => {
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return [p[0] + ((q[0] - p[0]) * r) / d, p[1] + ((q[1] - p[1]) * r) / d];
    };
    const s = toward(a), e = toward(b);
    for (let k = 0; k <= 12; k++) {
      const t = k / 12, u = 1 - t;
      out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]]);
    }
  }
  return out;
}

const OUTLINES = {
  round: superellipse(2.02),
  panto: superellipse(2.35, { taper: 0.09, nasalCut: 0.06 }),
  oval: superellipse(2.15),
  softSquare: superellipse(3.5, { taper: 0.05, nasalCut: 0.08 }),
  square: superellipse(5, { taper: 0.04, nasalCut: 0.09 }),
  rectangle: superellipse(5, { taper: 0.03, nasalCut: 0.06 }),
  trapezoid: superellipse(4, { taper: 0.11, nasalCut: 0.06, sweep: 0.08 }),
  browline: superellipse(2.9, { taper: 0.1, nasalCut: 0.08 }),
  bigSquare: superellipse(3.8, { taper: 0.03, nasalCut: 0.12 }),
  aviator: spline([[-0.86, 0.72], [-0.38, 0.95], [0.34, 1], [0.85, 0.79], [1, 0.26], [0.94, -0.3], [0.66, -0.78], [0.2, -1], [-0.3, -0.93], [-0.68, -0.55], [-0.91, 0.04], [-0.98, 0.42]]),
  catEye: spline([[-0.9, 0.46], [-0.5, 0.74], [0.1, 0.86], [0.62, 0.96], [0.93, 1.0], [1.0, 0.72], [0.95, 0.2], [0.8, -0.36], [0.44, -0.84], [-0.06, -1], [-0.54, -0.88], [-0.86, -0.46], [-0.98, 0.02]]),
  hexagon: polygon([[-0.52, 1], [0.52, 1], [1, 0.08], [0.55, -1], [-0.55, -1], [-1, 0.08]], 0.2),
};

/* ---------- palette ---------- */

export const COLOURS = {
  black: { label: 'Black', hex: '#0b0c0f', tone: 'dark' },
  tortoise: { label: 'Tortoise', hex: '#6b3a1c', map: 'tortoise', tone: 'mid' },
  honey: { label: 'Honey tortoise', hex: '#b8742f', map: 'honey', tone: 'soft' },
  crystal: { label: 'Crystal', hex: '#d6dfe3', clear: true, tone: 'soft' },
  smoke: { label: 'Clear grey', hex: '#8b949b', clear: true, tone: 'soft' },
  navy: { label: 'Navy', hex: '#1c2b4a', tone: 'dark' },
  olive: { label: 'Olive', hex: '#4b4f33', tone: 'mid' },
  gold: { label: 'Gold', hex: '#c4a672', metal: true, tone: 'soft' },
  silver: { label: 'Silver', hex: '#aeb3b8', metal: true, tone: 'soft' },
  gunmetal: { label: 'Gunmetal', hex: '#5b6067', metal: true, tone: 'mid' },
  blackMetal: { label: 'Matte black', hex: '#1b1c1f', metal: true, matte: true, tone: 'dark' },
};

/* ---------- catalogue ----------
   angular/weight/topHeavy: 0..1 visual properties used by the recommender.
   width: how wide this style is meant to sit compared with the face. */

const acetate = (rim, extra) => ({ build: 'acetate', rim, bridge: 'saddle', ...extra });
const metal = (extra) => ({ build: 'metal', r: 0.75, bridge: 'pads', ...extra });

export const FRAMES = [
  { id: 'panto', name: 'Panto', family: 'classic', outline: 'panto', A: 48, B: 42, dbl: 21, temple: 145, ...acetate([3, 2.4, 2.1]), colours: ['tortoise', 'black', 'crystal', 'honey'], angular: 0.2, weight: 0.5, topHeavy: 0.35, width: 0.97, about: 'Round, with a flatter top. The usual middle ground between round and square.' },
  { id: 'soft-square', name: 'Soft square', family: 'classic', outline: 'softSquare', A: 51, B: 40, dbl: 19, temple: 145, ...acetate([3.1, 2.8, 2.2]), colours: ['black', 'tortoise', 'smoke', 'navy'], angular: 0.62, weight: 0.55, topHeavy: 0.4, width: 1.0, about: 'Straight sides with rounded corners.' },
  { id: 'round-wire', name: 'Round wire', family: 'classic', outline: 'round', A: 47, B: 45, dbl: 21, temple: 145, ...metal(), colours: ['gold', 'silver', 'blackMetal'], angular: 0, weight: 0.18, topHeavy: 0.1, width: 0.94, about: 'Thin circular metal rims.' },
  { id: 'slim-rectangle', name: 'Slim rectangle', family: 'classic', outline: 'rectangle', A: 53, B: 32, dbl: 17, temple: 145, ...metal({ r: 0.8 }), colours: ['gunmetal', 'blackMetal', 'silver'], angular: 0.9, weight: 0.25, topHeavy: 0.25, width: 0.99, about: 'Low, wide metal rims with crisp corners.' },
  { id: 'browline', name: 'Browline', family: 'classic', outline: 'browline', A: 50, B: 40, dbl: 20, temple: 145, build: 'browline', r: 0.7, bridge: 'pads', colours: ['black', 'tortoise', 'navy'], angular: 0.5, weight: 0.6, topHeavy: 1, width: 1.0, about: 'Heavy upper rim over a thin metal lower rim.' },
  { id: 'aviator', name: 'Aviator', family: 'classic', outline: 'aviator', A: 55, B: 46, dbl: 16, temple: 145, ...metal({ doubleBridge: true }), colours: ['gold', 'silver', 'blackMetal'], angular: 0.3, weight: 0.28, topHeavy: 0.55, width: 1.03, about: 'Teardrop lenses with a double bridge.' },
  { id: 'half-rim', name: 'Half-rim', family: 'classic', outline: 'rectangle', A: 53, B: 34, dbl: 18, temple: 145, build: 'halfrim', r: 0.95, bridge: 'pads', colours: ['gunmetal', 'blackMetal', 'gold'], angular: 0.75, weight: 0.22, topHeavy: 0.7, width: 1.0, about: 'Metal along the top, bare lens edge below.' },
  { id: 'rimless', name: 'Rimless', family: 'classic', outline: 'softSquare', A: 52, B: 36, dbl: 18, temple: 145, build: 'rimless', r: 0.7, bridge: 'pads', colours: ['silver', 'gold', 'gunmetal'], angular: 0.55, weight: 0.05, topHeavy: 0.1, width: 0.98, about: 'Lenses only, joined by a metal bridge and arms.' },
  { id: 'rectangle', name: 'Rectangle', family: 'classic', outline: 'rectangle', A: 53, B: 35, dbl: 18, temple: 145, ...acetate([3.2, 3, 2.2]), colours: ['black', 'tortoise', 'olive'], angular: 0.95, weight: 0.6, topHeavy: 0.4, width: 1.01, about: 'Wider than tall, with defined corners.' },
  { id: 'trapezoid', name: 'Trapezoid', family: 'bold', outline: 'trapezoid', A: 51, B: 40, dbl: 20, temple: 145, ...acetate([4.6, 4.2, 2.8]), colours: ['black', 'tortoise', 'crystal'], angular: 0.72, weight: 0.82, topHeavy: 0.7, width: 1.02, about: 'Wider at the top than the bottom, in thick acetate.' },
  { id: 'chunky-square', name: 'Chunky square', family: 'bold', outline: 'square', A: 49, B: 38, dbl: 21, temple: 145, ...acetate([5.6, 5, 4.4]), colours: ['black', 'tortoise', 'olive'], angular: 0.88, weight: 1, topHeavy: 0.5, width: 1.03, about: 'Very thick, boxy rims. The glasses are the first thing people see.' },
  { id: 'cat-eye', name: 'Cat-eye', family: 'trend', outline: 'catEye', A: 52, B: 41, dbl: 17, temple: 140, ...acetate([3.4, 3, 2.2]), colours: ['black', 'tortoise', 'crystal'], angular: 0.55, weight: 0.6, topHeavy: 0.85, width: 1.02, about: 'Outer corners sweep upwards.' },
  { id: 'hexagon', name: 'Hexagon', family: 'trend', outline: 'hexagon', A: 50, B: 44, dbl: 20, temple: 145, ...metal(), colours: ['gold', 'silver', 'blackMetal'], angular: 0.7, weight: 0.2, topHeavy: 0.2, width: 0.98, about: 'Six-sided metal rims. Reads as round, with some edge.' },
  { id: 'slim-oval', name: 'Slim oval', family: 'trend', outline: 'oval', A: 50, B: 31, dbl: 20, temple: 145, ...metal({ r: 0.95 }), colours: ['silver', 'blackMetal', 'gold'], angular: 0.05, weight: 0.24, topHeavy: 0.15, width: 0.95, about: 'Low metal ovals with a 1990s look.' },
  { id: 'oversized-square', name: 'Oversized square', family: 'trend', outline: 'bigSquare', A: 56, B: 48, dbl: 17, temple: 145, ...acetate([2.9, 2.6, 2.2]), colours: ['smoke', 'black', 'honey'], angular: 0.65, weight: 0.68, topHeavy: 0.35, width: 1.07, about: 'Large, tall lenses in a slim rim.' },
  { id: 'oversized-round', name: 'Oversized round', family: 'trend', outline: 'round', A: 52, B: 49, dbl: 20, temple: 145, ...acetate([3, 2.8, 2.6]), colours: ['crystal', 'tortoise', 'black'], angular: 0.05, weight: 0.52, topHeavy: 0.2, width: 1.05, about: 'Large circular lenses in acetate.' },
];
export const frameById = (id) => FRAMES.find((f) => f.id === id);

/* ---------- 2D construction ---------- */

function lensOutline(f) {
  const raw = OUTLINES[f.outline];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of raw) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const pts = raw.map(([x, y]) => [((x - x0) / (x1 - x0) - 0.5) * f.A, ((y - y0) / (y1 - y0) - 0.5) * f.B]);
  // Always counter-clockwise, so growing the outline always means outwards.
  let area = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; });
  if (area < 0) pts.reverse();
  return resample(pts, N);
}

function resample(pts, n) {
  const len = [0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    len.push(len[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const out = [];
  for (let k = 0, i = 0; k < n; k++) {
    const d = (k / n) * len[pts.length];
    while (len[i + 1] < d) i++;
    const t = (d - len[i]) / (len[i + 1] - len[i] || 1);
    const a = pts[i], b = pts[(i + 1) % pts.length];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/** Grow an outline outwards by a thickness that depends on direction [top, side, bottom]. */
function grow(pts, [top, side, bottom]) {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i + n - 2) % n], b = pts[(i + 2) % n];
    let nx = b[1] - a[1], ny = -(b[0] - a[0]);
    const l = Math.hypot(nx, ny); nx /= l; ny /= l;
    const v = ny > 0 ? top : bottom;
    const t = side * nx * nx + v * ny * ny;
    return [p[0] + nx * t, p[1] + ny * t];
  });
}

const S = 1000;
const toClip = (pts) => {
  const path = pts.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) }));
  if (!ClipperLib.Clipper.Orientation(path)) path.reverse();
  return path;
};
const fromClip = (path) => path.map((p) => [p.X / S, p.Y / S]);
function clip(op, subj, clp) {
  const c = new ClipperLib.Clipper();
  c.AddPaths(subj, ClipperLib.PolyType.ptSubject, true);
  if (clp) c.AddPaths(clp, ClipperLib.PolyType.ptClip, true);
  const out = [];
  c.Execute(op, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}
function offset(paths, d) {
  const co = new ClipperLib.ClipperOffset(2, 0.01 * S);
  co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out = [];
  co.Execute(out, d * S);
  return out;
}
const UNION = ClipperLib.ClipType.ctUnion, MINUS = ClipperLib.ClipType.ctDifference, AND = ClipperLib.ClipType.ctIntersection;

const mirror = (pts) => pts.map(([x, y]) => [-x, y]);
const shift = (pts, dx, dy = 0) => pts.map(([x, y]) => [x + dx, y + dy]);

/** Everything the 3D builder and the fitting logic need to know about a frame's layout. */
export function layout(f) {
  const lens = lensOutline(f);
  const cx = (f.A + f.dbl) / 2;
  const right = shift(lens, cx);
  const left = mirror(right);
  const side = f.rim ? f.rim[1] : f.build === 'browline' ? 2.2 : f.r * 2;
  const edge = cx + f.A / 2 + side;
  const hingeY = f.B * (f.outline === 'catEye' ? 0.36 : 0.27);
  const total = (edge + (f.rim || f.build === 'browline' ? 2.4 : 3)) * 2;
  const topRim = f.rim ? f.rim[0] : f.build === 'browline' ? 4.6 : f.r * 2;
  // Height at which the bridge crosses the nose.
  const bridgeY = f.B * (f.outline === 'aviator' ? 0.22 : 0.17);
  return { lens, cx, right, left, edge, hingeY, total, topRim, bridgeY };
}

/* ---------- 3D construction (output in centimetres, matching the face model) ---------- */

const bendZ = (x) => -x * x * BEND;

function toShape(outer, holes = []) {
  const mk = (C, pts) => { const s = new C(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; };
  const shape = mk(THREE.Shape, outer);
  shape.holes = holes.map((h) => mk(THREE.Path, h));
  return shape;
}

function finish(geo, crease = 0.6) {
  geo.deleteAttribute('normal'); geo.deleteAttribute('uv');
  let g = mergeVertices(geo, 1e-3);
  g = toCreasedNormals(g, crease);
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / 58 + p.getZ(i) / 58; uv[i * 2 + 1] = p.getY(i) / 58;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

function slab(paths, depth, bevel) {
  const outers = [], holes = [];
  for (const p of paths) (ClipperLib.Clipper.Orientation(p) ? outers : holes).push(fromClip(p));
  // Resample long straight runs so the front can bend smoothly.
  const dense = (pts) => {
    let per = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; per += Math.hypot(p[0] - q[0], p[1] - q[1]); });
    return resample(pts, Math.max(60, Math.round(per / 1.1)));
  };
  const inside = (pt, poly) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const shapes = outers.map((o) => toShape(dense(o), holes.filter((h) => inside(h[0], o)).map(dense)));
  const g = new THREE.ExtrudeGeometry(shapes, { depth: depth - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, steps: 1, curveSegments: 1 });
  g.translate(0, 0, -depth + bevel);
  // Shade the flat slab first and bend afterwards, tilting normals exactly; recomputing them on
  // the long cap triangles would leave streaks.
  const out = finish(g), p = out.attributes.position, nrm = out.attributes.normal, v = new THREE.Vector3();
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) { // keep the flat faces truly flat
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1).sub(A); C.fromBufferAttribute(p, i + 2).sub(A);
    v.crossVectors(B, C).normalize();
    if (Math.abs(v.z) > 0.998) for (let k = 0; k < 3; k++) nrm.setXYZ(i + k, 0, 0, Math.sign(v.z));
  }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    v.fromBufferAttribute(nrm, i); v.x += 2 * x * BEND * v.z; v.normalize();
    nrm.setXYZ(i, v.x, v.y, v.z);
    p.setZ(i, p.getZ(i) + bendZ(x));
  }
  return out;
}

function wire(points, r, closed = false, segs) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z = 0]) => new THREE.Vector3(x, y, z + bendZ(x))), closed, 'centripetal');
  const g = new THREE.TubeGeometry(curve, segs || (closed ? 140 : 28), r, 10, closed);
  return g;
}

function capsule(x, y, z, rx, ry, rz, rotZ = 0, rotY = 0) {
  const g = new THREE.SphereGeometry(1, 16, 12);
  g.scale(rx, ry, rz);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, rotY, rotZ, 'ZYX')));
  g.translate(x, y, z);
  return g;
}

/** Lens surface built as rings so it can carry a curved normal for believable reflections. */
function lensSurface(outline, cx) {
  const rings = 8, n = outline.length, pos = [], nor = [], idx = [];
  const add = (x, y) => {
    pos.push(x, y, -1.6 + bendZ(x));
    const v = new THREE.Vector3((x - cx) / 105 + (x * BEND) * 2, y / 105, 1).normalize();
    nor.push(v.x, v.y, v.z);
  };
  add(cx, 0);
  for (let r = 1; r <= rings; r++) for (const [x, y] of outline) add(cx + ((x - cx) * r) / rings, (y * r) / rings);
  const at = (r, i) => 1 + (r - 1) * n + (i % n);
  for (let i = 0; i < n; i++) {
    idx.push(0, at(1, i), at(1, i + 1));
    for (let r = 1; r < rings; r++) idx.push(at(r, i), at(r + 1, i), at(r + 1, i + 1), at(r, i), at(r + 1, i + 1), at(r, i + 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Arm along -z with unit length; the last part fades out where it goes behind the ear. */
function templeArm(h0, h1, thick) {
  const seg = 30, ring = 20, pos = [], uv = [], col = [], idx = [];
  for (let k = 0; k <= seg; k++) {
    const t = k / seg;
    const h = h0 + (h1 - h0) * Math.min(1, t * 1.6);
    const drop = t > 0.86 ? ((t - 0.86) / 0.14) ** 2 * 5 : 0;
    const a = 1 - THREE.MathUtils.smoothstep(t, 0.86, 0.985);
    for (let i = 0; i < ring; i++) {
      const th = (i / ring) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const x = Math.sign(c) * Math.abs(c) ** 0.55 * (thick / 2), y = Math.sign(s) * Math.abs(s) ** 0.55 * (h / 2);
      pos.push(x, y - drop, -t);
      uv.push((t * 100) / 58, (y + x) / 58);
      col.push(1, 1, 1, a);
    }
  }
  for (let k = 0; k < seg; k++) for (let i = 0; i < ring; i++) {
    const a = k * ring + i, b = k * ring + ((i + 1) % ring), c = a + ring, d = b + ring;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  // Normals must be computed at real length, not unit length.
  const real = g.clone(); real.scale(1, 1, 100); real.computeVertexNormals();
  g.setAttribute('normal', real.attributes.normal);
  return g;
}

/* ---------- materials ---------- */

const textures = {};
function shellTexture(kind) {
  if (textures[kind]) return textures[kind];
  const [base, mid, dark] = kind === 'honey' ? ['#cf8f45', '#a9652a', '#5f3315'] : ['#8a4c22', '#4d2710', '#1d0f08'];
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, 512, 512);
  let seed = kind === 'honey' ? 7 : 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const blot = (col, count, size, alpha) => {
    for (let i = 0; i < count; i++) {
      const px = rnd() * 512, py = rnd() * 512, r = size * (0.4 + rnd());
      for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
        const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, r);
        g.addColorStop(0, col); g.addColorStop(0.55, col); g.addColorStop(1, col + '00');
        x.globalAlpha = alpha; x.fillStyle = g;
        x.fillRect(px + ox - r, py + oy - r, r * 2, r * 2);
      }
    }
  };
  blot(mid, 70, 58, 0.55); blot(dark, 60, 40, 0.75); blot(base, 26, 26, 0.5);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (textures[kind] = t);
}

function bodyMaterial(key, arm = false) {
  const c = COLOURS[key];
  const m = c.metal
    ? new THREE.MeshStandardMaterial({ color: c.hex, metalness: c.matte ? 0.5 : 1, roughness: c.matte ? 0.5 : 0.3 })
    : new THREE.MeshPhysicalMaterial({ color: c.map ? '#ffffff' : c.hex, map: c.map ? shellTexture(c.map) : null, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.14 });
  if (c.tone === 'dark' && !c.metal) m.specularIntensity = 0.5;
  if (c.clear) { m.transparent = true; m.opacity = key === 'crystal' ? 0.42 : 0.55; }
  if (arm) {
    m.vertexColors = true; m.transparent = true;
    // Seen edge-on from the front, a glossy arm would glare white; in reality the head shades it.
    if (!c.metal) { m.clearcoat = 0; m.roughness = 0.75; m.specularIntensity = 0.25; }
  }
  m.userData.base = m.color.clone();
  m.userData.env = c.metal ? 0.85 : c.tone === 'dark' ? 0.24 : 0.4; // acetate should stay deep, not wash out to grey
  return m;
}

const lensMaterial = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { light: { value: 1 } },
  vertexShader: `varying vec3 vN, vV; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix*p; }`,
  // Clear lens: almost invisible, plus a soft window reflection and stronger glare at grazing angles.
  fragmentShader: `varying vec3 vN, vV; uniform float light;
    float box(vec2 p, vec2 c, vec2 s, float b){ vec2 d = abs(p-c)-s; return (1.-smoothstep(-b,b,d.x))*(1.-smoothstep(-b,b,d.y)); }
    void main(){ vec3 n = normalize(vN); if(dot(n,vV)<0.) n = -n; vec3 r = reflect(-vV,n);
      float f = pow(1.-clamp(dot(n,vV),0.,1.),4.);
      float w = box(r.xy, vec2(-.34,.42), vec2(.13,.16), .07) + .6*box(r.xy, vec2(.46,.36), vec2(.06,.2), .06);
      float a = .018 + .16*w + .5*f;
      gl_FragColor = vec4(mix(vec3(.86,.93,.95), vec3(1.), w)*light, a*mix(.6,1.,light)); }`,
});
const edgeMaterial = new THREE.MeshStandardMaterial({ color: '#dfeaea', roughness: 0.15, transparent: true, opacity: 0.42 });
const padMaterial = new THREE.MeshPhysicalMaterial({ color: '#f1ede6', roughness: 0.25, transparent: true, opacity: 0.4 });

/* ---------- assembly ---------- */

const cache = new Map();

function buildParts(f) {
  if (cache.has(f.id)) return cache.get(f.id);
  const L = layout(f);
  const body = [], metalParts = [], edges = [], pads = [];
  const both = (fn) => [1, -1].forEach(fn);
  const lensR = toClip(L.right), lensLft = toClip(L.left);

  if (f.build === 'acetate') {
    const outer = grow(L.right, f.rim);
    const bridgeTop = f.B * (f.outline === 'catEye' ? 0.2 : 0.3) + f.rim[0] * 0.5;
    const bh = 3.6 + f.rim[0] * 0.5, w = f.dbl / 2 + 3.5;
    const bridge = [];
    for (let i = 0; i <= 16; i++) { const t = i / 8 - 1; bridge.push([t * w, bridgeTop + 0.8 * (1 - t * t)]); }
    for (let i = 16; i >= 0; i--) { const t = i / 8 - 1; bridge.push([t * w, bridgeTop - bh - 1.6 * t * t]); }
    const lug = (s) => {
      const h = 4 + f.rim[1] * 0.45, y = L.hingeY + (f.outline === 'catEye' ? 1.5 : 0);
      return [[s * (L.edge - 6), y - h], [s * (L.edge + 1.9), y - h + 1.2], [s * (L.edge + 2.4), y + h - 0.8], [s * (L.edge - 6), y + h]];
    };
    let front = clip(UNION, [toClip(outer), toClip(mirror(outer)), toClip(bridge), toClip(lug(1)), toClip(lug(-1))]);
    front = offset(offset(front, 2.6), -2.6); // fillet the inner corners
    front = offset(offset(front, -0.8), 0.8); // round off the outer ones
    body.push(slab(clip(MINUS, front, [lensR, lensLft]), 3.9, 0.7));
  }

  if (f.build === 'metal' || f.build === 'browline') both((s) => metalParts.push(wire((s > 0 ? L.right : L.left).map(([x, y]) => [x, y, -1.4]), f.r, true)));

  if (f.build === 'browline') {
    const outer = grow(L.right, [4.6, 2.6, 2]);
    const cut = -f.B * 0.02;
    const keep = [[f.dbl / 2 - 4, cut + 3], [L.edge + 9, cut], [L.edge + 9, 60], [f.dbl / 2 - 4, 60]];
    const lug = [[L.edge - 6, L.hingeY - 4.5], [L.edge + 2.2, L.hingeY - 3.4], [L.edge + 2.4, L.hingeY + 4], [L.edge - 6, L.hingeY + 5.2]];
    let brow = clip(AND, clip(UNION, [toClip(outer), toClip(lug)]), [toClip(keep)]);
    brow = offset(offset(brow, 1.5), -1.5);
    brow = clip(MINUS, brow, [lensR]);
    brow = offset(offset(brow, -0.6), 0.6);
    both((s) => body.push(slab(s > 0 ? brow : brow.map((p) => toClip(mirror(fromClip(p)))), 4.2, 0.7)));
  }

  if (f.build === 'halfrim') both((s) => {
    const pts = (s > 0 ? L.right : L.left).map(([x, y]) => [x, y, -1.4]);
    const upper = pts.filter((p) => p[1] > -f.B * 0.08).sort((a, b) => Math.atan2(a[1] + f.B * 0.1, a[0] - s * L.cx) - Math.atan2(b[1] + f.B * 0.1, b[0] - s * L.cx));
    metalParts.push(wire(upper, f.r, false, 80));
    edges.push(wire(pts, 0.38, true));
  });
  if (f.build === 'rimless') both((s) => edges.push(wire((s > 0 ? L.right : L.left).map(([x, y]) => [x, y, -1.5]), 0.5, true)));

  // Metal bridge, nose pads and hinge blocks.
  if (f.build !== 'acetate') {
    const nasalAt = (y) => { let best = null; for (const p of L.right) if (p[0] < L.cx && (!best || Math.abs(p[1] - y) < Math.abs(best[1] - y))) best = p; return best; };
    const b = nasalAt(f.B * (f.outline === 'aviator' ? 0.2 : 0.18));
    const inset = f.build === 'rimless' ? 2.5 : 0;
    metalParts.push(wire([[-b[0] - inset, b[1], -1.2], [-b[0] * 0.55, b[1] + 2, 0.1], [0, b[1] + 2.7, 0.5], [b[0] * 0.55, b[1] + 2, 0.1], [b[0] + inset, b[1], -1.2]], 0.85));
    if (f.doubleBridge) {
      const t = nasalAt(f.B * 0.4);
      metalParts.push(wire([[-t[0] - 1, t[1], -1.2], [0, t[1] + 1, -0.4], [t[0] + 1, t[1], -1.2]], 0.8));
    }
    both((s) => {
      const px = s * (f.dbl / 2 - 1.6), py = -f.B * 0.08;
      const near = nasalAt(py + 1);
      metalParts.push(wire([[s * near[0], near[1], -1.8], [s * (near[0] - 0.4), near[1] + 1, -4.4], [px, py, -4.6]], 0.42));
      pads.push(capsule(px - s * 0.4, py, -5.2, 1.1, 3.6, 2, s * 0.24, s * 0.6));
      if (f.build !== 'browline') {
        const e = L.right.reduce((q, p) => (p[0] > L.cx && Math.abs(p[1] - L.hingeY) < Math.abs(q[1] - L.hingeY) ? p : q), [L.cx + 1, 99]);
        const inn = f.build === 'rimless' ? -3 : 0;
        metalParts.push(wire([[s * (e[0] + inn), e[1], -1.2], [s * (L.edge + 1.2), L.hingeY, -1.4], [s * (L.edge + 2.1), L.hingeY, -3.4], [s * (L.edge + 2.1), L.hingeY, -6]], 1.05));
      }
    });
  }

  const join = (list) => {
    if (!list.length) return null;
    const flat = list.map((g) => { const h = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(h.attributes)) if (!['position', 'normal', 'uv'].includes(k)) h.deleteAttribute(k); return h; });
    return mergeGeometries(flat);
  };
  const chunky = f.build === 'acetate' || f.build === 'browline';
  const parts = {
    L, body: join(body), metal: join(metalParts), edges: join(edges), pads: join(pads),
    lenses: mergeGeometries([lensSurface(L.right, L.cx), lensSurface(L.left, -L.cx)]),
    arm: chunky ? templeArm(5.5 + (f.rim ? f.rim[1] : 3) * 0.95, 4.6, 3.2 + (f.rim ? f.rim[1] * 0.22 : 0.6)) : templeArm(2.7, 2.1, 1.3),
    armX: L.edge + (chunky ? 0.2 : 2.1), armZ: chunky ? -3.2 : -5.5,
  };
  cache.set(f.id, parts);
  return parts;
}

/** A complete pair of glasses. Origin: middle of the bridge line, on the front surface. Units: mm. */
export function createGlasses(f, colour) {
  const P = buildParts(f);
  const g = new THREE.Group();
  const c = COLOURS[colour];
  const mats = [];
  const add = (geo, mat, { order = 2, cast = true } = {}) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat); m.renderOrder = order; m.castShadow = cast; g.add(m); return m;
  };
  const main = bodyMaterial(colour); mats.push(main);
  const metalMat = c.metal ? main : bodyMaterial(f.build === 'browline' ? 'gold' : 'silver');
  if (metalMat !== main) mats.push(metalMat);
  add(P.body, main); add(P.metal, metalMat);
  add(P.edges, edgeMaterial, { order: 3 }); add(P.pads, padMaterial, { order: 2, cast: false });
  add(P.lenses, lensMaterial, { order: 4, cast: false });
  const armMat = bodyMaterial(colour, true); mats.push(armMat);
  const arms = [1, -1].map((s) => {
    const m = add(P.arm, armMat, { order: 1, cast: false });
    m.position.set(s * P.armX, P.L.hingeY, P.armZ + bendZ(P.armX));
    return m;
  });
  g.userData = { arms, mats, layout: P.L, frame: f };
  return g;
}

export function setLight(g, level, tint) {
  lensMaterial.uniforms.light.value = Math.min(1, 0.25 + level * 0.9);
  for (const m of g.userData.mats) { m.envMapIntensity = level * m.userData.env; m.color.copy(m.userData.base).multiply(tint); }
}

export function disposeGlasses(g) { g.userData.mats.forEach((m) => m.dispose()); }
