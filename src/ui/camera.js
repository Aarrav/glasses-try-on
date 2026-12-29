// Owns the camera stream and hands each new video frame, copied into one canvas, to onFrame.
export function createCamera(video, { onFrame, onLost }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  let stream = null, running = false, token = 0, last = 0, lastTime = -1, useRaf = !('requestVideoFrameCallback' in video);

  const live = () => stream?.getVideoTracks()[0]?.readyState === 'live';

  function tick() {
    const w = video.videoWidth, hh = video.videoHeight;
    if (!w || video.readyState < 2) return;
    if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
    ctx.drawImage(video, 0, 0, w, hh);
    last = performance.now();
    onFrame(canvas, last);
  }
  function loopVideo(id) {
    if (id !== token || useRaf) return;
    tick();
    if (id === token) video.requestVideoFrameCallback(() => loopVideo(id));
  }
  function loopRaf(id) {
    if (id !== token) return;
    // Safety net: some browsers stop delivering video-frame callbacks.
    if (!useRaf && performance.now() - last > 700) useRaf = true;
    if (useRaf && video.currentTime !== lastTime) { lastTime = video.currentTime; tick(); }
    requestAnimationFrame(() => loopRaf(id));
  }

  function release() {
    stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    stream = null;
  }

  return {
    canvas,
    get active() { return live(); },
    async open() {
      if (live()) return;
      release();
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('insecure'), { name: 'InsecureContext' });
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
      stream.getVideoTracks()[0].onended = () => onLost();
      video.srcObject = stream;
      await video.play();
    },
    run() {
      stream?.getVideoTracks().forEach((t) => { t.enabled = true; });
      if (running) return;
      running = true; last = performance.now();
      const id = ++token;
      video.play().catch(() => {});
      if (!useRaf) video.requestVideoFrameCallback(() => loopVideo(id));
      requestAnimationFrame(() => loopRaf(id));
    },
    /** Stop processing; blank the camera while another screen covers it. */
    pause() {
      running = false; token++;
      stream?.getVideoTracks().forEach((t) => { t.enabled = false; });
    },
    close() { running = false; token++; release(); video.srcObject = null; },
  };
}
