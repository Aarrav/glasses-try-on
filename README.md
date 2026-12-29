# Frame Finder

A web app for iPhone that works out which glasses suit your face, then shows them on you live through the selfie camera.

- **Face scan:** measures your proportions, brow line, nose bridge and pupil distance from a few seconds of video.
- **Recommendations:** ranks 16 frame styles for your face, with reasons for and against each one, and the sizes to look for in a shop.
- **Live try-on:** 3D frames at real size, hidden correctly behind your head as you turn.
- **Photos:** snapshots, side-by-side comparison and sharing.

Measurements are estimates. They are scaled from the iris, which is almost the same width in all adults, but an optician should take the final measurements. The style advice follows common eyewear conventions, not science.

## Privacy

Camera images are processed on the phone. There is no server: photos and measurements stay in the browser's storage on your device.

The face tracking library, MediaPipe, normally sends usage metrics (not images) to Google. The app's content security policy only allows connections to its own site, so the browser blocks those requests.

## Development

Needs Node 22.12 or newer.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # output in dist/
npm test
```

Browsers only allow camera access on `localhost` or HTTPS, so test on a phone with the deployed site. Every push to `main` is tested and deployed to GitHub Pages.

`tests/harness.mjs` opens the app in an iPhone-sized headless browser, using a video file as the camera:

```sh
npx playwright install chromium
FAKE_VIDEO=/path/to/clip.mjpeg node tests/e2e.mjs scan   # or: live, denied, privacy
```

The `privacy` flow runs for over a minute, because that is how long MediaPipe waits before trying to send metrics.

After changing the model, a font or an icon, or updating MediaPipe, bump `VERSION` in `public/sw.js` so that installed copies pick it up.

## How it fits together

- `src/tracker.js`: MediaPipe landmarks to a metric 3D face, plus pose smoothing and the multi-angle scan
- `src/analysis.js`: measurements, face shape, frame scoring and sizes
- `src/frames.js`: the 16 frames, generated from real dimensions in millimetres
- `src/stage.js`: 3D rendering, head occlusion, shadows and snapshots
- `src/main.js`, `src/ui/`: screens and flow

The averages used for comparison come from running this tracker on about 100 synthetic faces from the [SFHQ dataset](https://github.com/SelfishGene/SFHQ-dataset) (MIT).

## Credits

- [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe), with its Face Landmarker model and canonical face mesh: Apache License 2.0
- [three.js](https://threejs.org): MIT License
- [clipper-lib](https://www.npmjs.com/package/clipper-lib): Boost Software License 1.0
- [Optician Sans](https://github.com/anewtypeofinterference/Optician-Sans): SIL Open Font License 1.1, see [the licence](public/fonts/LICENSE.md)
