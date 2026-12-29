// Runs the app in an iPhone-sized headless browser with a video file as the camera.
//   FAKE_VIDEO=/path/clip.mjpeg node your-script.mjs
import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// The app's own address counts as local, so the tests can also run against the deployed site.
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', ...(process.env.APP_URL ? [new URL(process.env.APP_URL).hostname] : [])]);

export async function launch({ video = process.env.FAKE_VIDEO, viewport = { width: 393, height: 852 }, dpr = 3, context: extra = {} } = {}) {
  if (!video || !existsSync(video)) throw new Error(`FAKE_VIDEO must point to an .mjpeg or .y4m clip (got ${video})`);
  const browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${video}`,
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, isMobile: true, hasTouch: true, permissions: ['camera'], ...extra });
  // A phone held upright delivers portrait video even when landscape is requested.
  // Chromium would crop the clip to a square instead, so swap the request here.
  await context.addInitScript(() => {
    const md = navigator.mediaDevices;
    if (!md) return;
    const real = md.getUserMedia.bind(md);
    const px = (v) => (typeof v === 'object' ? v?.exact ?? v?.ideal : v);
    md.getUserMedia = (c) => {
      const v = c?.video;
      if (v && px(v.width) > px(v.height)) c = { ...c, video: { ...v, width: v.height, height: v.width } };
      return real(c);
    };
  });
  const page = await context.newPage();

  /** Everything that went wrong, plus every request that tried to leave this machine. */
  const log = { console: [], errors: [], external: [], failed: [] };
  page.on('console', (m) => { if (m.type() === 'error') log.console.push(m.text()); });
  page.on('pageerror', (e) => log.errors.push(e.stack || String(e)));
  // On the context, so requests from workers are seen too.
  context.on('request', (r) => {
    const u = new URL(r.url());
    if (/^(https?|wss?):$/.test(u.protocol) && !LOCAL.has(u.hostname)) log.external.push(`${r.method()} ${r.url()}`);
  });
  context.on('requestfailed', (r) => log.failed.push(`${r.url()} (${r.failure()?.errorText})`));

  return {
    browser, context, page, log,
    /** Save a screenshot. Pass `target` (a selector) for one element, or fullPage: true. */
    async shot(path, { target, ...opts } = {}) {
      mkdirSync(dirname(path), { recursive: true });
      await (target ? page.locator(target).first() : page).screenshot({ path, ...opts });
      return path;
    },
    /** Resolves once a <video> on the page is delivering frames; returns its size. */
    async cameraReady(selector = 'video', timeout = 20000) {
      const h = await page.waitForFunction((s) => {
        const v = document.querySelector(s);
        return v && v.readyState >= 2 && v.currentTime > 0 && { width: v.videoWidth, height: v.videoHeight };
      }, selector, { timeout });
      return h.jsonValue();
    },
    close: () => browser.close(),
  };
}
