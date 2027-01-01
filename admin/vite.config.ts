import {defineConfig} from 'vite';

export default defineConfig({
  publicDir: false,
  define: {'process.env.NODE_ENV': JSON.stringify('production')},
  build: {
    outDir: '../backend/public/ui',
    emptyOutDir: false,
    lib: {entry: 'src/index.tsx', name: 'UnagiAdmin', formats: ['iife'], fileName: () => 'orders.js'},
  },
});
