// Full walk through the app with a fake camera. Usage:
//   FAKE_VIDEO=clip.mjpeg APP_URL=http://localhost:5173/ SHOTS=/tmp/shots node tests/e2e.mjs [scan|live|denied|privacy]
// Runs one flow per process, so the flows can run side by side.
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';

const flow = process.argv[2] || 'scan';
const url = process.env.APP_URL || 'http://localhost:5173/';
const shots = process.env.SHOTS || 'test-shots';
const T = 60000;
const app = await launch(flow === 'denied' ? { context: { permissions: [] } } : flow === 'scan' ? { dpr: 1.5 } : {});
const { page, log } = app;
const shot = (n, o) => app.shot(`${shots}/${flow}-${n}.png`, o);
const step = (s) => console.log(`[${flow}] ${s}`);

try {
  if (flow === 'denied') await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
  await page.goto(url);
  await page.waitForSelector('#start:not([hidden])');
  await page.evaluate(() => document.fonts.ready);
  await shot('1-start');

  if (flow === 'denied') {
    await page.click('#btn-live');
    await page.waitForSelector('#problem:not([hidden])');
    assert.match(await page.textContent('#problem-title'), /Camera access is off/);
    await shot('2-problem');
  }

  if (flow === 'scan') {
    await page.click('#btn-scan');
    await page.waitForFunction(() => __app.state.track, null, { timeout: T });
    await shot('2-scan');
    for (let i = 0; i < 90 && (await page.getAttribute('#app', 'data-screen')) === 'camera'; i++) {
      await page.evaluate(() => { const b = document.querySelector('#btn-scan-skip'); if (!b.hidden) b.click(); }); // atomic: the turn may finish by itself
      await page.waitForTimeout(400);
    }
    await page.waitForSelector('#report-body[data-ready="true"]', { timeout: T });
    step('report ready');
    const r = await page.evaluate(() => ({ shape: __app.state.profile.shape, mm: __app.state.profile.measurements.mm, top: __app.state.recs.map((x) => `${x.id} ${x.score}`) }));
    console.log(JSON.stringify(r));
    assert.ok(r.mm.faceWidth > 110 && r.mm.faceWidth < 170, `face width ${r.mm.faceWidth}`);
    assert.ok(await page.locator('.match').count() >= 3);
    await shot('3-report');
    const pages = await page.evaluate(() => { const b = document.querySelector('#report-body'); return Math.ceil(b.scrollHeight / b.clientHeight); });
    for (let i = 1; i < Math.min(pages, 16); i++) {
      await page.evaluate((k) => { const b = document.querySelector('#report-body'); b.scrollTop = k * b.clientHeight; }, i);
      await shot(`4-report-${String(i).padStart(2, '0')}`);
    }
    await page.reload();
    await page.waitForSelector('#btn-report:not([hidden])');
    step('profile survived a reload');
    await shot('5-returning');
    await page.click('#btn-live');
    await page.waitForFunction(() => __app.state.track && document.querySelector('#loading').hidden, null, { timeout: T });
    assert.equal(await page.evaluate(() => __app.state.frameId), r.top[0].split(' ')[0]);
    await page.waitForTimeout(800);
    await shot('6-live-top-match');
  }

  if (flow === 'live') {
    await page.click('#btn-live');
    await page.waitForFunction(() => __app.state.track && document.querySelector('#loading').hidden, null, { timeout: T });
    await page.waitForTimeout(600);
    await shot('2-live');
    const first = await page.evaluate(() => __app.state.frameId);
    const box = await page.locator('#view').boundingBox();
    await page.mouse.move(box.x + 300, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 100, box.y + 205, { steps: 4 }); await page.mouse.up();
    assert.notEqual(await page.evaluate(() => __app.state.frameId), first, 'swipe changes the frame');
    await page.click('#carousel [data-frame="browline"]');
    await page.click('#swatches button:nth-child(2)');
    await page.click('#btn-adjust'); await page.click('#size-up'); await page.waitForTimeout(500);
    await shot('3-adjust');
    await page.click('#btn-adjust');
    await page.click('#btn-shutter');
    await page.waitForFunction(() => /1/.test(document.querySelector('#btn-photos').textContent), null, { timeout: T });
    step('photo saved');
    await page.click('#btn-top4');
    await page.waitForSelector('#compare:not([hidden])', { timeout: T });
    assert.equal(await page.locator('#compare-body li').count(), 4);
    await page.waitForTimeout(300);
    await shot('4-compare');
    await page.click('#btn-compare-back'); await page.waitForTimeout(300);
    await shot('5-photos');
  }

  if (flow === 'privacy') {
    // MediaPipe reports usage metrics to Google after about a minute. The page's CSP must stop that.
    await page.evaluate(() => { window.blocked = []; document.addEventListener('securitypolicyviolation', (e) => blocked.push(e.blockedURI)); });
    await page.click('#btn-live');
    await page.waitForFunction(() => __app.state.track, null, { timeout: T });
    await page.waitForTimeout(80000);
    const { pd, mm, blocked } = await page.evaluate(() => ({ pd: __app.state.track?.pd, mm: __app.state.track?.mmPerUnit, blocked: window.blocked }));
    console.log(`[privacy] pupil distance ${pd?.toFixed(1)} mm, ${mm?.toFixed(2)} mm per unit; blocked by the page: ${JSON.stringify([...new Set(blocked)])}`);
    const refused = new Set(log.failed.filter((f) => /csp/i.test(f)).map((f) => f.split(' ')[0]));
    log.external = log.external.filter((r) => !refused.has(r.split(' ')[1]));
  }

  assert.deepEqual(log.external, [], 'nothing may leave the device');
  assert.deepEqual(log.errors, [], 'no uncaught errors');
  const noise = /XNNPACK|Content Security Policy|odml\.pa\.googleapis/;
  const odd = log.console.filter((l) => !noise.test(l) && !(flow === 'denied' && /NotAllowedError|DOMException/.test(l)));
  assert.deepEqual(odd, [], 'clean console');
  console.log(`[${flow}] PASS; blocked telemetry messages: ${log.console.filter((l) => /odml|Content Security/.test(l)).length}`);
} catch (e) {
  await shot('FAIL').catch(() => {});
  console.error(`[${flow}] FAIL`, e.message, '\n', JSON.stringify(log).slice(0, 1500));
  process.exitCode = 1;
} finally { await app.close(); }
