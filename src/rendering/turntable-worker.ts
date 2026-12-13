import { paintMiniature } from './miniature';
import { createLightStage } from './turntable-stage';
import { frameStudies, prepareStudy, type StudyMesh, type TurntableRequest, type TurntableResult } from './turntable';

let canvas = new OffscreenCanvas(2, 2);
let draw: ReturnType<typeof createLightStage> | undefined;
const meshes = new Map<string, StudyMesh>();

try {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (gl) draw = createLightStage(gl);
} catch (e) {
  console.warn('Using software studies',e);
  canvas = new OffscreenCanvas(2, 2);
}

function render(request: TurntableRequest): ImageBitmap {
  const { width, height, pitch, yaw, subjects } = request;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const models = subjects.map(subject => {
    const mesh = meshes.get(subject.id) ?? prepareStudy(subject, draw ? 0 : 1);
    meshes.set(subject.id, mesh);
    return mesh;
  });
  for (const id of meshes.keys()) if (!subjects.some(model => model.id === id)) meshes.delete(id);
  if (draw) {
    try {
      draw(models, request);
    } catch (e) {
      console.warn('Study rendering unavailable',e);
      draw = undefined;
      canvas = new OffscreenCanvas(width, height);
      meshes.clear();
      return render(request);
    }
  } else {
    const ctx = canvas.getContext('2d')!;
    const part = width / models.length;
    const frame = frameStudies(models, request);
    models.forEach((model, i) => {
      const { scale, x, y } = frame[i];
      const pixels = paintMiniature(model, { width: part, height, pitch, yaw, offsetX:x, offsetY:y,
        span: part/scale, ground:model.ground, shadow:.48, texture:.024 });
      ctx.putImageData(new ImageData(pixels, part, height), i*part, 0);
    });
  }
  return canvas.transferToImageBitmap();
}

self.onmessage = ({ data }: MessageEvent<TurntableRequest>) => {
  const { key } = data;
  try {
    const bitmap = render(data);
    const result: TurntableResult = { key, bitmap, backend: draw ? 'webgl2' : 'software' };
    self.postMessage(result, { transfer: [bitmap] });
  } catch {
    // The parent can keep the matching still if this browser cannot draw offscreen.
    self.postMessage({ key });
  }
};
