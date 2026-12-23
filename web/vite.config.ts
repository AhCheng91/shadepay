import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// GitHub Pages project site: https://ahcheng91.github.io/shadepay/
export default defineConfig({
  base: '/shadepay/',
  plugins: [react()],
  server: {
    fs: {
      // allow importing ../testnet-demo-evidence.json from the repo root during dev
      allow: [path.resolve(rootDir, '..')],
    },
  },
  optimizeDeps: {
    // The Zama SDK ships a prebuilt module worker; keep it out of esbuild pre-bundling.
    exclude: ['@zama-fhe/sdk', '@fhevm/sdk'],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 20000,
    sourcemap: false,
  },
});
