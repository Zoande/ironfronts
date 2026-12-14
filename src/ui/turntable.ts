import type { StudySubject, TurntableRequest, TurntableResult } from '../rendering/turntable';
import { el } from './shell/dom';

export interface ViewAngle { yaw: number; pitch: number }

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/** Keep at most one frame in flight. A quick scroll through the catalogue
 * must never replace a newly selected level with an old worker response. */
export function createTurntable() {
  const stage = el('div', 'ifg-study__stage');
  const plates = el('div', 'ifg-study__plates');
  plates.setAttribute('aria-hidden', 'true');
  const canvas = el('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const tools = el('div', 'ifg-study__tools');
  const hint = el('small', 'ifg-study__hint', 'Drag to rotate');
  const action = (label: string, text: string, click: () => void) => {
    const button = el('button', 'ifg-study__tool', text);
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.onclick = click;
    return button;
  };
  const zoomOut = action('Zoom out', '−', () => changeZoom(.81));
  const zoomIn = action('Zoom in', '+', () => changeZoom(1/.81));
  tools.append(hint, zoomOut, zoomIn, action('Reset view', 'Reset', reset));
  stage.append(plates, canvas, tools);
  let worker: Worker | undefined;
  let key = '', subjects: StudySubject[] = [];
  let home: ViewAngle = { yaw: .82, pitch: .4 };
  let yaw = home.yaw, pitch = home.pitch, zoom = 1;
  let queued = 0, busy = false, dirty = false, failed = false;
  let low = false;
  let observer: ResizeObserver | undefined;
  const pointers = new Map<number, [number, number]>();
  const bitmap = canvas.getContext('bitmaprenderer');

  function stop() {
    worker?.terminate();
    worker = undefined;
    observer?.disconnect();
    observer = undefined;
    cancelAnimationFrame(queued);
    pointers.clear();
    queued = 0;
    busy = dirty = false;
    stage.removeAttribute('tabindex');
    stage.removeAttribute('aria-busy');
    delete stage.dataset.renderer;
  }
  function showStill() {
    stop();
    failed = true;
  }
  function request() {
    if (!worker || queued) return;
    if (busy) { dirty = true; return; }
    queued = requestAnimationFrame(() => {
      queued = 0;
      const box = stage.getBoundingClientRect();
      if (!worker || box.width < 1 || box.height < 1) return;
      const ratio = Math.min(low ? 1 : 2, Math.max(1.5, devicePixelRatio), 1536 / box.width);
      const width = Math.max(2, 2 * Math.round(box.width * ratio / 2));
      const inset = parseFloat(getComputedStyle(stage).getPropertyValue('--tool-inset')) || 0;
      const height = Math.max(1, Math.round((box.height - inset) * ratio));
      const req: TurntableRequest = { key, subjects, width, height, yaw, pitch, zoom };
      stage.setAttribute('aria-busy', 'true');
      worker.postMessage(req);
      busy = true;
      dirty = false;
    });
  }
  function accept({ data }: MessageEvent<TurntableResult>) {
    busy = false;
    const image = data.bitmap;
    if (!image) return showStill();
    if (data.key === key) {
      if (canvas.width !== image.width) canvas.width = image.width;
      if (canvas.height !== image.height) canvas.height = image.height;
      if (bitmap) bitmap.transferFromImageBitmap(image);
      else {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, image.width, image.height);
          ctx.drawImage(image, 0, 0);
        }
        image.close();
        if (!ctx) return showStill();
      }
      low = data.backend === 'software';
      stage.dataset.renderer = data.backend;
      stage.tabIndex = 0;
      stage.setAttribute('aria-busy', 'false');
    } else image.close();
    if (dirty) request();
  }
  function changeZoom(multiplier: number) {
    zoom = clamp(zoom*multiplier, .65, 2.85);
    zoomOut.disabled = zoom <= .65;
    zoomIn.disabled = zoom >= 2.85;
    request();
  }
  function reset() {
    yaw = home.yaw;
    pitch = home.pitch;
    zoom = 1;
    changeZoom(1);
  }
  function rotate(dx: number, dy: number) {
    yaw -= dx;
    pitch = clamp(pitch+dy, .031, 1.53);
    request();
  }
  stage.addEventListener('keydown', e => {
    if (e.target !== stage) return;
    switch (e.key) {
      case 'ArrowLeft': rotate(-.21, 0); break;
      case 'ArrowRight': rotate(.21, 0); break;
      case 'ArrowUp': rotate(0, .15); break;
      case 'ArrowDown': rotate(0, -.15); break;
      case '+': case '=': changeZoom(1.19); break;
      case '-': changeZoom(.84); break;
      case 'Home': reset(); break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
  });
  stage.addEventListener('pointerdown', e => {
    if (!stage.dataset.renderer || e.button !== 0 || tools.contains(e.target as Node)) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    e.stopPropagation();
  });
  stage.addEventListener('pointermove', e => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const x = e.clientX, y = e.clientY;
    pointers.set(e.pointerId, [x, y]);
    if (pointers.size === 1) rotate((x-last[0])*.012, (y-last[1])*.009);
    else for (const [id, [px, py]] of pointers) if (id !== e.pointerId) {
      changeZoom(Math.hypot(x-px,y-py) / Math.max(1, Math.hypot(last[0]-px,last[1]-py)));
      break;
    }
  });
  stage.addEventListener('lostpointercapture', e => pointers.delete(e.pointerId));
  stage.addEventListener('dblclick', e => { if (!tools.contains(e.target as Node)) reset(); });
  return {
    stage,
    set(next: StudySubject[], names: string[], cards: HTMLElement[], defaults?: ViewAngle) {
      const nextKey = next.map(r => r.id).join('/');
      if (key !== nextKey) {
        key = nextKey;
        delete stage.dataset.renderer;
        stage.removeAttribute('tabindex');
      }
      stage.setAttribute('role','group');
      stage.setAttribute('aria-label', names.join(' and '));
      stage.setAttribute('aria-description', 'Rotate with arrow keys. Use plus or minus to zoom and Home to reset.');
      subjects = next;
      stage.classList.toggle('is-split', next.length === 2);
      plates.replaceChildren(...cards);
      if (defaults) { home = defaults; reset(); }
      if (failed || typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return;
      if (!worker) {
        try {
          worker = new Worker(new URL('../rendering/turntable-worker.ts', import.meta.url),
            { type: 'module', name: 'Catalogue studies' });
          worker.onmessage = accept;
          worker.onerror = showStill;
          observer = new ResizeObserver(request);
          observer.observe(stage);
        } catch { return showStill(); }
      }
      request();
    },
    close() {
      stop();
      failed = low = false;
      subjects = [];
      key = '';
      plates.replaceChildren();
      canvas.width = canvas.height = 1;
    },
  };
}
