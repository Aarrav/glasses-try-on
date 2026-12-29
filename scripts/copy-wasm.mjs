// Self-host the face tracking runtime, so the app never loads code from a CDN.
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url);
const to = new URL('../public/wasm/', import.meta.url);
mkdirSync(to, { recursive: true });
// The non-module build is what FilesetResolver.forVisionTasks(basePath) asks for by default.
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  copyFileSync(fileURLToPath(new URL(f, from)), fileURLToPath(new URL(f, to)));
}
