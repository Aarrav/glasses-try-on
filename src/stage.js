// The 3D stage: video background, invisible head for occlusion, soft shadows on the skin, and the glasses.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import canonical from './data/canonical-face.json';
import { FOV, projectLocal } from './tracker.js';
import { frameById, createGlasses, setLight, disposeGlasses } from './frames.js';

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const NV = canonical.v.length / 3;
const TILT = (6 * Math.PI) / 180; // lenses lean in slightly at the bottom, as real frames do

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  const scene = new THREE.Scene(); scene.environment = env;
  const camera = new THREE.PerspectiveCamera(FOV, 0.5625, 1, 400);
  const face = new THREE.Group(); face.matrixAutoUpdate = false; scene.add(face);

  const key = new THREE.DirectionalLight('#fff', 1.1);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 9; key.shadow.blurSamples = 14; key.shadow.bias = -0.001;
  Object.assign(key.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 60 });
  key.position.set(-3, 15, 26); key.target.position.set(0, 0, 0);
  const rig = new THREE.Group(); rig.add(key, key.target); scene.add(rig);

  /* Head: face mesh plus a skirt running back from its outline. */
  const headGeo = new THREE.BufferGeometry();
  const headPos = new Float32Array((NV + OVAL.length) * 3);
  headGeo.setAttribute('position', new THREE.BufferAttribute(headPos, 3));
  const skirt = [];
  OVAL.forEach((v, i) => { const j = (i + 1) % OVAL.length; skirt.push(v, NV + i, OVAL[j], OVAL[j], NV + i, NV + j); });
  headGeo.setIndex([...canonical.f, ...skirt]);
  const occluder = new THREE.Mesh(headGeo, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
  occluder.renderOrder = -2; occluder.frustumCulled = false;
  occluder.scale.set(0.975, 1, 1); occluder.position.z = -0.12;
  const skinGeo = new THREE.BufferGeometry();
  skinGeo.setAttribute('position', headGeo.attributes.position); skinGeo.setIndex(canonical.f);
  const skin = new THREE.Mesh(skinGeo, new THREE.ShadowMaterial({ opacity: 0.3, transparent: true, depthWrite: false }));
  // Fade shadows where the skin turns away from the camera, so they don't smear down the cheeks.
  skin.material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying float vFacing;\nvoid main() {').replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\n vFacing = normalize( transformedNormal ).z;');
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vFacing;\nvoid main() {').replace('opacity * (', 'opacity * smoothstep( 0.35, 0.75, vFacing ) * (');
  };
  skin.renderOrder = -1; skin.receiveShadow = true; skin.frustumCulled = false;
  face.add(occluder, skin);

  let background = null, glasses = null, current = null, quality = 1.5, last = 0, pace = 33, slow = 0, tick = 0;
  let fit = { scale: 1, dyMm: 0 };
  const lightSample = document.createElement('canvas'); lightSample.width = lightSample.height = 12;
  const lctx = lightSample.getContext('2d', { willReadFrequently: true });
  let level = 0.8; const tint = new THREE.Color(1, 1, 1);

  function swap(frameId, colour) {
    if (current && current.frameId === frameId && current.colour === colour) return;
    if (glasses) { face.remove(glasses); disposeGlasses(glasses); glasses = null; }
    current = frameId ? { frameId, colour } : null;
    if (current) { glasses = createGlasses(frameById(frameId), colour); face.add(glasses); }
  }

  function setHead(local) {
    headPos.set(local);
    OVAL.forEach((v, i) => {
      headPos[(NV + i) * 3] = local[v * 3] * 0.95;
      headPos[(NV + i) * 3 + 1] = local[v * 3 + 1] * 0.95 + 0.3;
      headPos[(NV + i) * 3 + 2] = local[v * 3 + 2] - 7;
    });
    headGeo.attributes.position.needsUpdate = true;
    skinGeo.computeVertexNormals();
  }

  /** Seat the glasses on this particular nose and run the arms to these particular ears. */
  function seat(local, mm, { scale, dyMm }) {
    const P = (i) => new THREE.Vector3().fromArray(local, i * 3);
    const mean = (...ids) => ids.reduce((a, i) => a.add(P(i)), new THREE.Vector3()).divideScalar(ids.length);
    const { layout: L, frame: f, arms } = glasses.userData;
    const unit = scale / mm; // frame mm -> face units
    const eyeR = mean(33, 133, 159, 145), eyeL = mean(263, 362, 386, 374);
    const below = Math.max(1.5, (f.B - 26) * 0.2); // pupils sit a little above the middle of the lens
    const y = (eyeR.y + eyeL.y) / 2 - below * unit + dyMm / mm;
    const x = (P(168).x + P(6).x + eyeR.x + eyeL.x) / 4;

    // Depth of the nose ridge at the height where the bridge touches it.
    const touch = y + (L.bridgeY - (f.build === 'acetate' ? 1 : -1)) * unit;
    const ridge = [9, 8, 168, 6, 197, 195, 5].map(P);
    let nose = ridge[3].z;
    for (let i = 0; i < ridge.length - 1; i++) {
      const a = ridge[i], b = ridge[i + 1];
      if (touch <= a.y && touch >= b.y) nose = a.z + ((b.z - a.z) * (touch - a.y)) / (b.y - a.y || 1);
    }
    const lids = Math.max(P(159).z, P(386).z, P(145).z, P(374).z);
    const rest = f.build === 'acetate' ? 3 : 2.4;
    const z = Math.max(nose + rest / mm, lids + 11 / mm);

    glasses.position.set(x, y, z);
    glasses.rotation.set(TILT, 0, 0);
    glasses.scale.setScalar(unit);
    glasses.updateMatrix();
    const inv = glasses.matrix.clone().invert();
    const back = new THREE.Vector3(0, 0, -1);
    arms.forEach((arm, k) => {
      const [t, e] = k === 0 ? [356, 454] : [127, 234];
      const a = P(t), b = P(e), s = k === 0 ? 1 : -1;
      const ear = new THREE.Vector3(s * (Math.max(s * a.x, s * b.x) + 0.3), a.y + 0.45, Math.min(a.z, b.z) - 1.5).applyMatrix4(inv);
      const dir = ear.sub(arm.position), len = dir.length();
      arm.quaternion.setFromUnitVectors(back, dir.normalize());
      arm.scale.set(1, 1, len);
    });
  }

  function readLight(source, pts) {
    // Average skin brightness and colour drive the light on the frame, so it matches the room.
    const [a, b, c] = pts;
    const x = Math.min(a.x, b.x), w = Math.max(8, Math.abs(b.x - a.x)), y = Math.min(a.y, b.y), h = Math.max(8, Math.abs(c.y - y));
    lctx.drawImage(source, x, y, w, h, 0, 0, 12, 12);
    const d = lctx.getImageData(0, 0, 12, 12).data;
    let r = 0, g = 0, bl = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; bl += d[i + 2]; }
    const n = (d.length / 4) * 255; r /= n; g /= n; bl /= n;
    const lum = 0.3 * r + 0.59 * g + 0.11 * bl || 0.01;
    // Skin is naturally warm: compare with a typical skin ratio to find the cast of the light itself.
    const cast = new THREE.Color(r / lum / 1.18, g / lum / 0.95, bl / lum / 0.8);
    const target = new THREE.Color(1, 1, 1).lerp(cast, 0.3);
    return { level: THREE.MathUtils.clamp(0.25 + lum * 1.15, 0.3, 1.15), tint: target };
  }

  function pose(track, options) {
    face.matrix.copy(track.matrix); face.matrixWorldNeedsUpdate = true;
    rig.position.setFromMatrixPosition(track.matrix);
    setHead(track.local);
    seat(track.local, track.mmPerUnit, options);
    setLight(glasses, level, tint);
    key.intensity = level * 1.2;
    skin.material.opacity = 0.12 + 0.14 * level;
  }

  function size(w, h) { if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false); }

  let lastRender = null;
  function render(source, track) {
    const now = performance.now();
    if (last) { pace += 0.05 * (Math.min(200, now - last) - pace); slow = pace > 48 ? slow + 1 : 0; }
    last = now;
    if (slow > 60 && quality > 1) { quality = 1; slow = 0; }
    const w = source.width, h = source.height;
    if (!background || background.image !== source || background.userData.w !== w || background.userData.h !== h) {
      background?.dispose();
      background = new THREE.CanvasTexture(source);
      background.colorSpace = THREE.SRGBColorSpace; background.generateMipmaps = false; background.minFilter = THREE.LinearFilter;
      background.userData = { w, h };
    }
    background.needsUpdate = true;
    scene.background = background;
    size(Math.round(w * quality), Math.round(h * quality));
    camera.aspect = w / h; camera.clearViewOffset(); camera.updateProjectionMatrix();
    face.visible = !!(track && glasses);
    if (face.visible) {
      if (tick++ % 8 === 0) {
        const L = readLight(source, projectLocal(track.matrix, track.local, w, h, [117, 346, 4]));
        const a = tick === 1 ? 1 : 0.25;
        level += a * (L.level - level); tint.lerp(L.tint, a);
      }
      pose(track, fit);
    }
    renderer.render(scene, camera);
    lastRender = { source, track };
  }

  const still = document.createElement('canvas');
  /** Draw with other settings, copy the pixels out, then put the live view back before the browser paints. */
  function offscreen(w, h, draw) {
    const keep = current && { ...current }, live = lastRender;
    const ow = canvas.width, oh = canvas.height;
    renderer.setSize(w, h, false);
    draw();
    still.width = w; still.height = h;
    still.getContext('2d').drawImage(canvas, 0, 0);
    swap(keep?.frameId, keep?.colour);
    renderer.setSize(ow, oh, false);
    if (live && !document.hidden) { last = 0; render(live.source, live.track); }
    return still;
  }

  function faceCrop(pts, w, h) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    let ch = (y1 - y0) * 1.5, cw = ch * 0.8;
    if (cw < (x1 - x0) * 1.3) { cw = (x1 - x0) * 1.3; ch = cw / 0.8; }
    const k = Math.min(1, w / cw, h / ch); cw *= k; ch *= k;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - ch * 0.06;
    return { x: THREE.MathUtils.clamp(cx - cw / 2, 0, w - cw), y: THREE.MathUtils.clamp(cy - ch / 2, 0, h - ch), w: cw, h: ch };
  }

  function snapshot({ source, matrix, local, mmPerUnit, frameId, colour, scale = 1, dyMm = 0, crop = 'face', width = 720, mirror = true }) {
    const w = source.width, h = source.height;
    const pts = projectLocal(matrix, local, w, h);
    const c = crop === 'full' ? { x: 0, y: 0, w, h } : faceCrop(pts, w, h);
    const ow = Math.round(width), oh = Math.round((width * c.h) / c.w);
    const out = document.createElement('canvas'); out.width = ow; out.height = oh;
    const x = out.getContext('2d');
    if (mirror) { x.translate(ow, 0); x.scale(-1, 1); }
    x.imageSmoothingQuality = 'high';
    x.drawImage(source, c.x, c.y, c.w, c.h, 0, 0, ow, oh);
    if (frameId) {
      const saved = { level, tint: tint.clone() };
      const img = offscreen(ow, oh, () => {
        ({ level } = readLight(source, [pts[117], pts[346], pts[4]]));
        swap(frameId, colour);
        scene.background = null; face.visible = true;
        camera.aspect = w / h;
        const k = ow / c.w;
        camera.setViewOffset(w * k, h * k, c.x * k, c.y * k, ow, oh);
        camera.updateProjectionMatrix();
        pose({ matrix, local, mmPerUnit }, { scale, dyMm });
        renderer.render(scene, camera);
        level = saved.level; tint.copy(saved.tint);
      });
      x.drawImage(img, 0, 0);
    }
    return new Promise((ok, no) => out.toBlob((b) => (b ? ok(b) : no(new Error('Could not save the photo'))), 'image/jpeg', 0.9));
  }

  /* Catalogue thumbnails: the same 3D frame, seen from the front. */
  const shelf = new THREE.Scene(); shelf.environment = env;
  const shelfLight = new THREE.DirectionalLight('#fff', 1.6); shelfLight.position.set(-20, 60, 90); shelf.add(shelfLight);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 600); ortho.position.set(0, 0, 200);
  function thumbnail(frameId, colour, w = 264, h = 132) {
    return offscreen(w, h, () => {
      const g = createGlasses(frameById(frameId), colour);
      g.userData.arms.forEach((a) => a.scale.set(1, 1, 90));
      setLight(g, 1, new THREE.Color(1, 1, 1));
      const half = 77; ortho.left = -half; ortho.right = half; ortho.top = (half * h) / w; ortho.bottom = -ortho.top; ortho.updateProjectionMatrix();
      shelf.add(g); renderer.render(shelf, ortho); shelf.remove(g); disposeGlasses(g);
    }).toDataURL('image/png');
  }

  return {
    setFrame: (frameId, colour) => swap(frameId, colour),
    clearFrame: () => swap(null),
    setFit: (f) => { fit = { ...fit, ...f }; },
    render, snapshot, thumbnail, faceCrop, renderer,
    get quality() { return quality; },
  };
}
