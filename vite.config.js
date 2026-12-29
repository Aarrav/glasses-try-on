import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative URLs, so the build works under /<repo>/ on GitHub Pages
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
          if (id.includes('node_modules/@mediapipe/')) return 'mediapipe';
        },
      },
    },
  },
});
