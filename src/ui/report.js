// The analysis report: what was measured, what it means, and which frames follow from it.
import { h, s, nextTask, shareText } from './dom.js';
import { frameById, COLOURS } from '../frames.js';
import { BASIS } from '../analysis.js';

let urls = [], renderId = 0;
const track = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
const range = ([a, b]) => (a === b ? `${a}` : `${a}–${b}`);
const lower = (t) => t.charAt(0).toLowerCase() + t.slice(1);

export function clearReport() { renderId++; urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; }

// The measurements drawn on the photo. More than these would hide the face.
const KEY = new Set(['forehead', 'pupil-distance', 'face-width', 'jaw', 'face-length']);

function photoFigure(scan, findings) {
  const W = scan.w, H = scan.h, lm = scan.landmarks;
  const pt = (i) => ({ x: (1 - lm[i].x) * W, y: lm[i].y * H }); // mirrored, like a selfie
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < 468; i++) { const p = pt(i); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const fw = x1 - x0, fh = y1 - y0;
  const vw = Math.min(W, fw * 1.75), vh = Math.min(H, Math.max(fh * 1.4, vw * 1.05));
  const vx = Math.max(0, Math.min(W - vw, (x0 + x1) / 2 - vw / 2)), vy = Math.max(0, Math.min(H - vh, (y0 + y1) / 2 - vh * 0.53));
  const u = vw / 100, fs = 3.7 * u;
  const lines = findings.filter((f) => KEY.has(f.id) && f.line && lm[f.line.a] && lm[f.line.b]).map((f) => ({ f, a: pt(f.line.a), b: pt(f.line.b) }));
  const isFlat = (l) => Math.abs(l.a.x - l.b.x) > Math.abs(l.a.y - l.b.y);
  const flat = lines.filter(isFlat).sort((p, q) => p.a.y + p.b.y - q.a.y - q.b.y);
  const tall = lines.filter((l) => !isFlat(l));
  let lastY = -Infinity;
  const right = vx + vw - 2 * u;
  const mark = (l, label) => s('g', { class: 'mline', 'data-id': l.f.id },
    s('line', { x1: l.a.x, y1: l.a.y, x2: l.b.x, y2: l.b.y, class: 'casing' }),
    s('line', { x1: l.a.x, y1: l.a.y, x2: l.b.x, y2: l.b.y }),
    ...[l.a, l.b].map((p) => s('circle', { cx: p.x, cy: p.y, r: 0.9 * u })), ...label);
  const groups = [
    ...flat.map((l) => {
      const end = l.a.x > l.b.x ? l.a : l.b;
      const y = Math.min(vy + vh - fs, Math.max(vy + fs, end.y, lastY + fs * 1.5)); lastY = y;
      const start = right - fs * (0.56 * l.f.value.length + 0.6), over = end.x > start; // no room beside the line: sit on top of it
      const t = s('text', { x: right, y: over ? y - fs * 0.5 : y + fs * 0.35, 'text-anchor': 'end', 'font-size': fs }); t.textContent = l.f.value;
      return mark(l, [s('line', { x1: end.x, y1: end.y, x2: over ? end.x : start, y2: over ? end.y : y, class: 'leader' }), t]);
    }),
    ...tall.map((l) => {
      const low = l.a.y > l.b.y ? l.a : l.b;
      const t = s('text', { x: low.x, y: Math.min(vy + vh - fs * 0.6, low.y + fs * 1.6), 'text-anchor': 'middle', 'font-size': fs }); t.textContent = l.f.value;
      return mark(l, [t]);
    }),
  ];
  const svg = s('svg', { viewBox: `${vx} ${vy} ${vw} ${vh}`, role: 'img', 'aria-label': 'Your scan photo with the measurements drawn on it', class: 'measured' },
    s('image', { href: track(scan.blob), width: W, height: H, transform: `translate(${W} 0) scale(-1 1)`, preserveAspectRatio: 'none' }), ...groups);
  return { svg, has: new Set(lines.map((l) => l.f.id)) };
}

const list = (items, cls) => (items?.length ? h('ul.' + cls, null, items.map((t) => h('li', null, t))) : null);

export function renderReport(root, { profile, recs, scan, snapshot, onTry }) {
  clearReport();
  const id = renderId;
  const { shape, findings, brief } = profile;
  // Up to five that genuinely fit; never fewer than three.
  const count = Math.max(3, Math.min(5, recs.filter((r) => r.verdict !== 'Less suited').length));
  const top = recs.slice(0, count), others = recs.slice(count, -3), poor = recs.slice(-3).reverse();
  const pics = [];

  const colourOf = (r) => (COLOURS[r.bestColour] ? r.bestColour : frameById(r.id).colours[0]);
  const picture = (r) => { const el = h('div.face-shot', { 'aria-hidden': 'true' }); pics.push([el, r]); return el; };
  const card = (r, i) => {
    const f = frameById(r.id);
    return h('li.match' + (i === 0 ? '.lead' : ''), { 'data-frame': r.id },
      picture(r),
      h('div.match-text', null,
        h('div.match-head', null, h('h3', null, f.name), h('p.score', null, h('span.small', null, 'Match score '), h('span.num', null, `${Math.round(r.score)}`))),
        h('p.verdict', null, `${r.verdict}. Suggested colour: ${lower(COLOURS[colourOf(r)].label)}`),
        list(r.pros?.slice(0, i ? 2 : 4), 'pros'), list(r.cons?.slice(0, i ? 1 : 3), 'cons'),
        h('p.small', null, `Size ${r.sizeLabel}, about ${Math.round(r.totalMm)} mm across`),
        h('button.btn', { type: 'button', onclick: () => onTry(r.id, colourOf(r)) }, 'Try on live')));
  };

  let photo = null;
  if (scan?.landmarks) photo = photoFigure(scan, findings);
  const show = (fid) => {
    photo.svg.classList.add('focus');
    photo.svg.querySelectorAll('.mline').forEach((g) => g.classList.toggle('on', g.dataset.id === fid));
    photo.svg.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const finding = (f) => h('li.finding', null,
    h('div.finding-head', null, h('h3', null, f.title), h('p.value', null, f.value)),
    h('div.gauge', { style: { '--at': `${50 + Math.max(-1, Math.min(1, f.level || 0)) * 46}%` }, 'aria-hidden': 'true' }),
    h('p.compared', null, f.compared),
    h('p', null, f.meaning),
    photo?.has.has(f.id) ? h('button.btn.text', { type: 'button', onclick: () => show(f.id) }, 'Show on photo') : null);

  const rows = [
    ['Lens width', `${range(brief.lensWidth)} mm`], ['Bridge', `${range(brief.bridge)} mm`], ['Arm length', `${range(brief.temple)} mm`],
    ['Total width', `about ${Math.round(brief.totalWidth)} mm`], ['Nose fit', brief.bridgeType], ['Colours', brief.colours],
  ].filter((r) => r[1]);
  const briefText = () => ['Glasses shopping brief', ...rows.map(([k, v]) => `${k}: ${v}`), `Look for: ${brief.lookFor.join('; ')}`, `Avoid: ${brief.avoid.join('; ')}`,
    `Styles to try: ${top.slice(0, 4).map((r) => frameById(r.id).name).join(', ')}`, 'Sizes are estimates from a phone camera.'].join('\n');

  root.replaceChildren(
    h('header.report-head', null, h('h1', null, `Your best match: ${frameById(recs[0].id).name.toLowerCase()}`), h('p.lede', null, shape.summary)),
    photo && h('div.photo-wrap', null, photo.svg),
    h('section', null, h('h2', null, 'Face shape'),
      h('ul.blend', null, shape.blend.filter((b) => b.pct >= 4).map((b) => h('li', null, h('span', null, b.name), h('span.blend-bar', { style: { '--w': `${b.pct}%` }, 'aria-hidden': 'true' }), h('span.pct', null, `${Math.round(b.pct)}%`)))),
      h('p.small', null, 'Few faces are one pure shape. The percentages show how close yours is to each.')),
    h('section', null, h('h2', null, 'Frames that suit you'), h('p.small.score-note', null, 'The match score, out of 100, ranks these frames against your measurements.'), h('ol.matches', null, top.map(card))),
    h('section', null, h('h2', null, 'What we measured'), h('ul.findings', null, findings.map(finding))),
    h('section.brief', null, h('h2', null, 'Take this to the optician'),
      h('p', null, 'The first three numbers are usually printed inside the arm of a frame, for example 50□20–145.'),
      h('dl', null, rows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))),
      brief.lookFor?.length ? [h('h3', null, 'Look for'), list(brief.lookFor, 'pros')] : null,
      brief.avoid?.length ? [h('h3', null, 'Avoid'), list(brief.avoid, 'cons')] : null,
      h('button.btn', { type: 'button', id: 'btn-share-brief', onclick: () => shareText(briefText(), 'Glasses shopping brief') }, 'Share this brief')),
    ...(poor.length ? [h('section', null, h('h2', null, 'Less suited'), h('ul.poor', null, poor.map((r) => h('li', { 'data-frame': r.id }, picture(r), h('div', null, h('h3', null, frameById(r.id).name), list(r.cons, 'cons'), h('button.btn.text', { type: 'button', onclick: () => onTry(r.id, colourOf(r)) }, 'See it anyway'))))))] : []),
    ...(others.length ? [h('section', null, h('h2', null, 'The rest'), h('ul.others', null, others.map((r) => h('li', null, h('button', { type: 'button', onclick: () => onTry(r.id, colourOf(r)) }, h('span', null, frameById(r.id).name), h('span.num', null, `${Math.round(r.score)}`))))))] : []),
    h('section', null, h('h2', null, 'How far to trust this'),
      h('p', null, 'Measurements are estimates based on the size of your iris, and can be off by a few millimetres. Do not order lenses with this pupil distance. An optician measures it properly.'),
      h('p', null, BASIS),
      h('p', null, 'Your photos and measurements are stored only on this device.')));

  delete root.dataset.ready;
  // Render the on-face pictures one at a time so the page appears at once.
  (async () => {
    if (!scan) { pics.forEach(([el]) => el.remove()); root.dataset.ready = 'true'; return; }
    for (const [el, r] of pics) {
      await nextTask();
      if (id !== renderId) return;
      try {
        const blob = await snapshot({ frameId: r.id, colour: colourOf(r), scale: r.scale, width: r === top[0] ? 900 : 560 });
        if (id !== renderId) return;
        el.append(h('img', { src: track(blob), alt: '' })); el.classList.add('ready');
      } catch (e) { console.error(e); el.remove(); }
    }
    root.dataset.ready = 'true';
  })();
}
