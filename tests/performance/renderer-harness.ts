/**
 * Benchmark-only entrypoint. Uses the real world renderer and generated assets,
 * without hitting a production account, lobby or multiplayer server.
 * Vite's production rollup inputs intentionally exclude perf-harness.html.
 */
import { WorldRenderer } from '../../src/rendering/renderer';

declare global {
  interface Window { __ironfrontsRenderer?: WorldRenderer }
}

const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const labels = document.querySelector<HTMLCanvasElement>('#country-labels')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const errorBox = document.querySelector<HTMLElement>('#loading-error')!;
const errorMessage = document.querySelector<HTMLElement>('#loading-error-message')!;
const renderer = new WorldRenderer(canvas, labels, 'high');
window.__ironfrontsRenderer = renderer;

try {
  await renderer.initialize((stage) => { loading.textContent = stage; });
  renderer.setFrameRateCap(60);
  renderer.start();
  loading.hidden = true;
} catch (error) {
  errorMessage.textContent = error instanceof Error ? error.message : String(error);
  errorBox.hidden = false;
  loading.hidden = true;
}
window.addEventListener('pagehide', () => renderer.dispose(), { once: true });
