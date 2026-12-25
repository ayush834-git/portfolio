import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          gsap: ['gsap'],
          postprocessing: ['postprocessing', 'n8ao'],
          lenis: ['lenis'],
        },
      },
    },
  },
  server: {
    port: 5173,
    open: false,
  },
});
