// Saved photos: grid, selection, side-by-side comparison, sharing.
import { $, h, toast, shareFiles, blobToCanvas, canvasToBlob } from './dom.js';
import { photos as store } from '../store.js';

export function createPhotos({ show, onCount }) {
  let items = [], chosen = [], urls = new Map(), collage = null, confirming = false;
  const fileOf = (p, i = 0) => new File([p.blob], `${(p.label || 'glasses').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i + 1}.jpg`, { type: 'image/jpeg' });
  const urlOf = (p) => { if (!urls.has(p.id)) urls.set(p.id, URL.createObjectURL(p.blob)); return urls.get(p.id); };

  function bar() {
    const n = chosen.length;
    $('photos-title').textContent = n ? `${n} selected` : 'Photos';
    $('btn-delete').disabled = $('btn-share').disabled = n === 0;
    $('btn-compare').disabled = n < 1 || n > 4;
    $('btn-compare').textContent = n === 1 ? 'View' : n > 4 ? 'Compare up to 4' : 'Compare';
    $('btn-delete').textContent = confirming ? `Delete ${n}?` : 'Delete';
    $('photos-bar').hidden = !items.length;
  }
  function toggle(p, el) {
    const i = chosen.indexOf(p.id);
    if (i < 0) chosen.push(p.id); else chosen.splice(i, 1);
    el.setAttribute('aria-pressed', i < 0); confirming = false; bar();
  }
  function grid() {
    $('photos-body').replaceChildren(items.length
      ? h('ul.grid', null, items.map((p) => { const b = h('button', { type: 'button', 'aria-pressed': String(chosen.includes(p.id)), onclick: () => toggle(p, b) }, h('img', { src: urlOf(p), alt: '' }), h('span', null, p.label)); return h('li', null, b); }))
      : h('div.empty', null, h('p', null, 'No photos yet. Take some in the live view, then pick two to four here to compare them.')));
    bar();
  }
  const selected = () => chosen.map((id) => items.find((p) => p.id === id)).filter(Boolean);

  async function makeCollage(list) {
    const pics = await Promise.all(list.map((p) => blobToCanvas(p.blob)));
    const cols = list.length === 1 ? 1 : 2, w = 720, cap = 64, gap = 12;
    const ih = Math.round(Math.max(...pics.map((c) => (c.height / c.width) * w)));
    const rows = Math.ceil(list.length / cols);
    const c = document.createElement('canvas');
    c.width = cols * w + (cols + 1) * gap; c.height = rows * (ih + cap) + (rows + 1) * gap;
    const x = c.getContext('2d');
    x.fillStyle = '#f3f5f4'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#14181b'; x.font = '30px -apple-system, system-ui, sans-serif'; x.textBaseline = 'middle';
    pics.forEach((p, i) => {
      const px = gap + (i % cols) * (w + gap), py = gap + Math.floor(i / cols) * (ih + cap + gap);
      x.drawImage(p, px, py, w, (p.height / p.width) * w);
      x.fillText(list[i].label || '', px + 6, py + ih + cap / 2, w - 12);
    });
    return new File([await canvasToBlob(c)], 'glasses-compare.jpg', { type: 'image/jpeg' });
  }
  function openCompare(list) {
    collage = null;
    $('compare-body').replaceChildren(h('ul.grid.compare' + (list.length === 1 ? '.one' : ''), null, list.map((p) => h('li', null, h('img', { src: urlOf(p), alt: p.label }), h('p', null, p.label)))));
    $('btn-share-compare').disabled = true;
    // Built ahead of the tap: Safari only allows sharing straight after one.
    makeCollage(list).then((f) => { collage = f; $('btn-share-compare').disabled = false; }).catch((e) => console.error(e));
    show('compare');
  }

  $('btn-compare').onclick = () => openCompare(selected());
  $('btn-share').onclick = () => shareFiles(selected().map(fileOf), 'Glasses');
  $('btn-share-compare').onclick = () => collage && shareFiles([collage], 'Glasses');
  $('btn-compare-back').onclick = () => { grid(); show('photos'); };
  $('btn-delete').onclick = async () => {
    if (!confirming) { confirming = true; return bar(); }
    try { for (const id of chosen) { await store.remove(id); URL.revokeObjectURL(urls.get(id)); urls.delete(id); } } catch { toast('Could not delete'); }
    confirming = false; chosen = []; await load(); grid();
  };
  async function load() {
    try { items = await store.all(); } catch (e) { console.error(e); }
    onCount(items);
  }
  return {
    load,
    async add(p) {
      const id = await store.add(p);
      await load();
      return id;
    },
    open() { chosen = []; confirming = false; grid(); show('photos'); },
    compareIds(ids) { chosen = [...ids]; openCompare(selected()); },
    urlOf,
  };
}
