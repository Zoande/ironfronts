import { ambient } from '../../unit-art/collection/occlusion';
import { turntableVertex, turntableFragment } from '../shaders/turntable';
import { frameStudies, type StudyMesh, type TurntableRequest } from './turntable';

const resolution = 768;

function programFor(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, turntableVertex], [gl.FRAGMENT_SHADER, turntableFragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? 'Shader compilation failed');
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? 'Shader link failed');
  gl.useProgram(program);
  return program;
}

function materials({ palette, facility }: StudyMesh) {
  const table = new Float32Array(64 * 4);
  const glass = facility ? [6, 16, 42, 43] : [24, 25, 26, 27];
  const metal = facility ? [10, 11, 12, 20] : [3, 4, 5, 6, 7, 29, 36, 37];
  for (let i=0; i<palette.length; i++) {
    const color = palette[i];
    table.set([(color>>16 & 255)/255, (color>>8 & 255)/255, (color & 255)/255,
      glass.includes(i) ? .91 : metal.includes(i) ? .53 : .184], i*4);
  }
  return table;
}

function upload(gl: WebGL2RenderingContext, mesh: StudyMesh) {
  const array = gl.createVertexArray();
  const buffers: WebGLBuffer[] = [];
  gl.bindVertexArray(array);
  function buffer(data: ArrayBufferView, target: GLenum) {
    const result = gl.createBuffer()!;
    gl.bindBuffer(target, result);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    buffers.push(result);
  }
  buffer(mesh.vertices, gl.ARRAY_BUFFER);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
  buffer(ambient(mesh, 12, 308), gl.ARRAY_BUFFER);
  gl.vertexAttribPointer(3, 1, gl.UNSIGNED_BYTE, true, 1, 0);
  for (let i=0; i<4; i++) gl.enableVertexAttribArray(i);
  buffer(mesh.indices, gl.ELEMENT_ARRAY_BUFFER);
  gl.bindVertexArray(null);
  return {
    table: materials(mesh), array,
    draw() {
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, mesh.indices.BYTES_PER_ELEMENT === 2 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, 0);
    },
    free() {
      gl.deleteVertexArray(array);
      for (const b of buffers) gl.deleteBuffer(b);
    },
  };
}

/** A single short-lived context in the catalogue worker. There is no frame
 * loop. Extra work is only done on interaction or a change of subject. */
export function createLightStage(gl: WebGL2RenderingContext) {
  const program = programFor(gl);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const u = { view: uniform('view'), props: uniform('props'), pass: uniform('pass'),
    framing: uniform('framing'), table: uniform('materials[0]') };
  const map = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, resolution, resolution);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('Depth tile unavailable');
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const cache = new Map<StudyMesh, ReturnType<typeof upload>>();
  return (models: StudyMesh[], view: TurntableRequest) => {
    const { width, height, pitch, yaw } = view;
    const frame = frameStudies(models, view), w = width / models.length;
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform4f(u.view, Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch));
    for (const [model, item] of cache) if (!models.includes(model)) {
      item.free();
      cache.delete(model);
    }
    models.forEach((mesh, i) => {
      const item = cache.get(mesh) ?? upload(gl, mesh);
      cache.set(mesh, item);
      gl.bindVertexArray(item.array);
      const { scale, x, y } = frame[i];
      gl.uniform4fv(u.table, item.table);
      gl.uniform3f(u.props, 1/mesh.radius, mesh.ground, mesh.airborne ? mesh.radius*.09 : 0);
      gl.uniform4f(u.framing, 2*scale/w, 2*scale/height, 2*x/w, -2*y/height);

      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.CULL_FACE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, resolution, resolution);
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1i(u.pass, 0);
      item.draw();

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(i*w, 0, w, height);
      gl.viewport(i*w, 0, w, height);
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1i(u.pass, 1);
      item.draw();
      gl.enable(gl.CULL_FACE);
      gl.enable(gl.DEPTH_TEST);
      gl.uniform1i(u.pass, 2);
      item.draw();
    });
    if (gl.isContextLost()) throw Error('Catalogue context lost');
  };
}
