import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: [
      '3000-ig6w8qsm71w8z4x72exz2-8ba675cb.sg2.manus.computer',
      '3001-ig6w8qsm71w8z4x72exz2-8ba675cb.sg2.manus.computer',
      '3000-iri8hh2a3wwvf9kqq05as-2edd3b47.sg2.manus.computer',
      '3000-i3kojg1ngte12bpgjorkv-467548b5.sg2.manus.computer',
      '8328-i3kojg1ngte12bpgjorkv-467548b5.sg2.manus.computer',
    ],
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
