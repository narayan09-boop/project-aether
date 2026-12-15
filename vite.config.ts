import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    license: {
      fileName: 'THIRD-PARTY-NOTICES.md',
    },
  },
});
