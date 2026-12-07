/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import { splitCloudflareWorld } from './scripts/build/split-cloudflare-assets.mjs';
import { resolve } from 'node:path';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const campaignRoot = process.env.IRONFRONTS_MAPS === 'legacy' ? 'public' : '.mapmaker/campaigns';

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, '**/.mapmaker/**'],
    testTimeout: 15_000,
    hookTimeout: 60_000,
    // Full-world simulation cases are CPU-heavy and synchronous. A small pool
    // prevents worker RPC heartbeats from being starved under local contention.
    maxWorkers: 4,
  },
  server: { watch: { ignored: ['**/.mapmaker/**'] } },
  publicDir: false,
  plugins: [viteStaticCopy({ targets: [
    { src: 'public/favicon.png', dest: '.' },
    { src: 'public/audio', dest: '.' },
    { src: 'public/menu', dest: '.' },
    { src: 'public/models', dest: '.' },
    { src: 'public/textures', dest: '.' },
    { src: 'public/ui', dest: '.' },
    { src: `${campaignRoot}/world`, dest: '.' },
    { src: `${campaignRoot}/europe`, dest: '.' },
  ] }), {
    name: 'split-cloudflare-world-assets',
    apply: 'build',
    async closeBundle() {
      await splitCloudflareWorld(resolve(__dirname, 'dist/world'));
      await splitCloudflareWorld(resolve(__dirname, 'dist/europe'));
    },
  }],
  build: {
    rollupOptions: {
      input: {
        dossier: resolve(__dirname, 'index.html'),
        login: resolve(__dirname, 'login.html'),
      },
    },
  },
});
