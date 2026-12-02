import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { bytesOf, createImage } from '../core/image';
import { WebGLViewport, type CanvasLike } from './webglViewport';

/** Minimal fake WebGL2 context: records calls, emulates texture storage per texture object. */
function createFakeGL() {
  const calls: { name: string; args: unknown[] }[] = [];
  const textures = new Map<object, Uint8Array>();
  const store: Record<number, number | boolean> = {};
  let bound: object | null = null;
  const C = {
    TEXTURE_2D: 1,
    RGBA: 2,
    UNSIGNED_BYTE: 3,
    RGBA8: 4,
    NEAREST: 5,
    CLAMP_TO_EDGE: 6,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL: 10,
    UNPACK_COLORSPACE_CONVERSION_WEBGL: 11,
    NONE: 0,
    UNPACK_FLIP_Y_WEBGL: 12,
    UNPACK_ALIGNMENT: 13,
    UNPACK_ROW_LENGTH: 14,
    UNPACK_SKIP_PIXELS: 15,
    UNPACK_SKIP_ROWS: 16,
    VERTEX_SHADER: 20,
    FRAGMENT_SHADER: 21,
    COMPILE_STATUS: 22,
    LINK_STATUS: 23,
    TRIANGLES: 24,
    BLEND: 25,
    SRC_ALPHA: 26,
    ONE_MINUS_SRC_ALPHA: 27,
    ONE: 28,
    TEXTURE0: 29,
    TEXTURE_MIN_FILTER: 30,
    TEXTURE_MAG_FILTER: 31,
    TEXTURE_WRAP_S: 32,
    TEXTURE_WRAP_T: 33,
  };
  const widths = new Map<object, number>();
  const gl: Record<string, unknown> = {
    ...C,
    calls,
    textures,
    store,
    isContextLost: () => false,
    pixelStorei: (k: number, v: number | boolean) => (store[k] = v),
    createTexture: () => ({}),
    bindTexture: (_t: number, tex: object) => (bound = tex),
    texStorage2D: (_t: number, _l: number, _f: number, w: number, h: number) => {
      textures.set(bound!, new Uint8Array(w * h * 4));
      widths.set(bound!, w);
    },
    texSubImage2D: (
      _t: number,
      _l: number,
      x: number,
      y: number,
      w: number,
      h: number,
      _f: number,
      _ty: number,
      src: Uint8Array,
    ) => {
      calls.push({ name: 'texSubImage2D', args: [x, y, w, h] });
      const dst = textures.get(bound!)!;
      const dw = widths.get(bound!)!;
      const rowLen = (store[C.UNPACK_ROW_LENGTH] as number) || w;
      const sx = (store[C.UNPACK_SKIP_PIXELS] as number) || 0;
      const sy = (store[C.UNPACK_SKIP_ROWS] as number) || 0;
      for (let row = 0; row < h; row++) {
        const s = ((sy + row) * rowLen + sx) * 4;
        dst.set(src.subarray(s, s + w * 4), ((y + row) * dw + x) * 4);
      }
    },
    drawArrays: () => calls.push({ name: 'drawArrays', args: [] }),
    createProgram: () => (calls.push({ name: 'createProgram', args: [] }), {}),
    texImage2D: (...args: unknown[]) => calls.push({ name: 'texImage2D', args }),
    getShaderParameter: () => true,
    getProgramParameter: () => true,
  };
  for (const name of [
    'texParameteri',
    'createShader',
    'shaderSource',
    'compileShader',
    'attachShader',
    'linkProgram',
    'deleteShader',
    'deleteProgram',
    'deleteTexture',
    'getUniformLocation',
    'viewport',
    'useProgram',
    'uniform1i',
    'uniform1f',
    'uniform2f',
    'uniform2i',
    'uniform4f',
    'uniform4uiv',
    'uniform2fv',
    'uniform4fv',
    'enable',
    'disable',
    'blendFuncSeparate',
    'activeTexture',
    'getShaderInfoLog',
    'getProgramInfoLog',
  ]) {
    gl[name] ??= () => ({});
  }
  return gl as typeof gl & { calls: typeof calls; textures: typeof textures; store: typeof store };
}

function createFakeCanvas(gl: unknown) {
  const listeners = new Map<string, (e: Event) => void>();
  const canvas: CanvasLike & { fire(type: string): { defaultPrevented: boolean } } = {
    width: 100,
    height: 100,
    getContext: () => gl,
    addEventListener: (t, fn) => listeners.set(t, fn),
    removeEventListener: (t) => listeners.delete(t),
    fire(type) {
      const ev = {
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
      };
      listeners.get(type)?.(ev as unknown as Event);
      return ev;
    },
  };
  return canvas;
}

describe('WebGLViewport', () => {
  it('uploads with pixel-exact unpack settings', () => {
    const gl = createFakeGL();
    new WebGLViewport(createFakeCanvas(gl));
    expect(gl.store[10]).toBe(false); // UNPACK_PREMULTIPLY_ALPHA_WEBGL
    expect(gl.store[11]).toBe(0); // UNPACK_COLORSPACE_CONVERSION_WEBGL = NONE
  });

  it('uploads only the dirty rect', () => {
    const gl = createFakeGL();
    const vp = new WebGLViewport(createFakeCanvas(gl));
    const img = createImage(16, 16);
    vp.setLayers(16, 16, [{ image: img, visible: true, opacity: 255 }]);
    img.pixels[3 * 16 + 4] = packRgba(1, 2, 3, 4);
    vp.invalidate(img, { x: 4, y: 3, w: 2, h: 1 });
    gl.calls.length = 0;
    vp.draw();
    expect(gl.calls.filter((c) => c.name === 'texSubImage2D').map((c) => c.args)).toEqual([
      [4, 3, 2, 1],
    ]);
    expect([...gl.textures.values()][0]).toEqual(bytesOf(img));
  });

  it('compiles the selection/handle overlay program only once one is shown', () => {
    const gl = createFakeGL();
    const canvas = createFakeCanvas(gl);
    const vp = new WebGLViewport(canvas);
    vp.setLayers(8, 8, [{ image: createImage(8, 8), visible: true, opacity: 255 }]);
    const count = (name: string) => gl.calls.filter((c) => c.name === name).length;
    vp.draw();
    expect(count('createProgram')).toBe(1);
    expect(count('drawArrays')).toBe(3); // background, layer, overlay
    const mask = new Uint8Array(64);
    mask[9] = 1;
    vp.setSelection(mask);
    gl.calls.length = 0;
    vp.draw();
    expect(count('createProgram')).toBe(1); // the extra program, compiled now
    expect(count('texImage2D')).toBe(1); // selection mask uploaded
    expect(count('drawArrays')).toBe(4);
    gl.calls.length = 0;
    vp.draw();
    expect(count('createProgram') + count('texImage2D')).toBe(0); // reused
    // Context loss: the mask texture is rebuilt from the typed array.
    canvas.fire('webglcontextlost');
    canvas.fire('webglcontextrestored');
    gl.calls.length = 0;
    vp.draw();
    expect(count('texImage2D')).toBe(1);
    expect(count('drawArrays')).toBe(4);
    vp.setSelection(null);
    gl.calls.length = 0;
    vp.draw();
    expect(count('drawArrays')).toBe(3);
  });

  it('survives a context loss: textures are rebuilt from the typed arrays', () => {
    const gl = createFakeGL();
    const canvas = createFakeCanvas(gl);
    const vp = new WebGLViewport(canvas);
    const img = createImage(8, 8);
    img.pixels.fill(packRgba(10, 20, 30, 128));
    vp.setLayers(8, 8, [{ image: img, visible: true, opacity: 255 }]);
    let restored = 0;
    vp.onRestored = () => restored++;

    const lostEvent = canvas.fire('webglcontextlost');
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(vp.isContextLost).toBe(true);

    // Editing continues while the context is lost; drawing is a no-op.
    img.pixels[0] = packRgba(255, 0, 0, 255);
    gl.calls.length = 0;
    gl.textures.clear(); // the GPU lost everything
    vp.draw();
    expect(gl.calls).toHaveLength(0);

    canvas.fire('webglcontextrestored');
    expect(vp.isContextLost).toBe(false);
    expect(restored).toBe(1);
    vp.draw();
    const tex = [...gl.textures.values()];
    expect(tex).toHaveLength(1);
    expect(tex[0]).toEqual(bytesOf(img));
    expect(gl.calls.some((c) => c.name === 'drawArrays')).toBe(true);
  });
});
