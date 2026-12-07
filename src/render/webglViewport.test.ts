import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import type { PlanItem } from '../core/composite';
import { bytesOf, createImage, type PixelImage } from '../core/image';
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
    'createFramebuffer',
    'bindFramebuffer',
    'framebufferTexture2D',
    'deleteFramebuffer',
    'clearBufferuiv',
    'blitFramebuffer',
    'scissor',
    'readPixels',
  ]) {
    gl[name] ??= () => ({});
  }
  return gl as typeof gl & { calls: typeof calls; textures: typeof textures; store: typeof store };
}

const layer = (image: PixelImage, copy = true): PlanItem => ({
  kind: 'image',
  image,
  x: 0,
  y: 0,
  opacity: 255,
  mode: 0,
  copy,
});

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
    vp.setScene(16, 16, [layer(img)]);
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
    vp.setScene(8, 8, [layer(createImage(8, 8))]);
    const count = (name: string) => gl.calls.filter((c) => c.name === name).length;
    vp.draw();
    expect(count('createProgram')).toBe(2); // display + compositing
    expect(count('drawArrays')).toBe(4); // composite pass, background, composite, overlay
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
    expect(count('drawArrays')).toBe(5); // + the recomposite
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
    const img2 = createImage(4, 4);
    img2.pixels.fill(packRgba(1, 2, 3, 4));
    const group: PlanItem = {
      kind: 'group',
      items: [layer(img2)],
      opacity: 99,
      mode: 3,
      copy: false,
    };
    vp.setScene(8, 8, [layer(img), group]);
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
    // Every layer texture is rebuilt from its typed array (+ 5 targets: 2 depths x 2 + result).
    const tex = [...gl.textures.values()];
    expect(tex).toHaveLength(7);
    expect(tex[0]).toEqual(bytesOf(img));
    expect(tex[1]).toEqual(bytesOf(img2));
    expect(gl.calls.some((c) => c.name === 'drawArrays')).toBe(true);
  });

  it('keeps textures per image across scene changes, frees unused ones, recomposites dirty rects', () => {
    const gl = createFakeGL();
    const vp = new WebGLViewport(createFakeCanvas(gl));
    const a = createImage(8, 8);
    const b = createImage(8, 8);
    vp.setScene(8, 8, [layer(a), layer(b, false)]);
    vp.draw();
    const uploads = () => gl.calls.filter((c) => c.name === 'texSubImage2D').length;
    const scissors: unknown[] = [];
    (gl as Record<string, unknown>).scissor = (...args: unknown[]) => scissors.push(args);
    gl.calls.length = 0;
    // A layer property change: same images, nothing re-uploaded, everything recomposited.
    vp.setScene(8, 8, [layer(a), { ...layer(b, false), opacity: 10 }]);
    vp.draw();
    expect(uploads()).toBe(0);
    expect(scissors).toEqual([[0, 0, 8, 8]]);
    // A stroke on b: only its rect is uploaded and recomposited.
    vp.invalidate(b, { x: 2, y: 3, w: 1, h: 2 });
    gl.calls.length = 0;
    vp.draw();
    expect(uploads()).toBe(1);
    expect(scissors.at(-1)).toEqual([2, 3, 1, 2]);
    // Nothing changed: pan/zoom redraws without compositing.
    gl.calls.length = 0;
    vp.draw();
    expect(gl.calls.filter((c) => c.name === 'drawArrays')).toHaveLength(3);
    // Deleting a layer frees its texture.
    let deleted = 0;
    (gl as Record<string, unknown>).deleteTexture = () => deleted++;
    vp.setScene(8, 8, [layer(a)]);
    expect(deleted).toBe(1);
  });

  it('draws reference layers as overlays under / over the one composite (view only)', () => {
    const gl = createFakeGL();
    const vp = new WebGLViewport(createFakeCanvas(gl));
    const ref = { image: createImage(2, 2), x: 1, y: 1, scale: 2, smooth: true };
    vp.setScene(
      8,
      8,
      [layer(createImage(8, 8)), layer(createImage(8, 8))],
      [
        { ref, opacity: 128, layerId: 'r', below: true },
        { ref, opacity: 255, layerId: 'q', below: false },
      ],
    );
    gl.calls.length = 0;
    vp.draw();
    // 2 composite passes, background, reference, composite, reference, overlay
    expect(gl.calls.filter((c) => c.name === 'drawArrays')).toHaveLength(7);
  });

  it('frames: textures of other frames stay cached; after a context loss every cel is rebuilt', () => {
    const gl = createFakeGL();
    const canvas = createFakeCanvas(gl);
    const vp = new WebGLViewport(canvas);
    const frames = [0, 1, 2].map((f) => {
      const img = createImage(4, 4);
      img.pixels.fill(packRgba(f * 40, 1, 2, 255));
      return img;
    });
    const all = new Set(frames);
    let deleted = 0;
    (gl as Record<string, unknown>).deleteTexture = () => deleted++;
    // Playback: each frame shown once; nothing is freed or re-uploaded on the second loop.
    for (const img of frames) vp.setScene(4, 4, [layer(img)], [], [], all);
    vp.draw();
    gl.calls.length = 0;
    for (const img of frames) {
      vp.setScene(4, 4, [layer(img)], [], [], all);
      vp.draw();
    }
    expect(deleted).toBe(0);
    expect(gl.calls.filter((c) => c.name === 'texSubImage2D')).toHaveLength(0);
    // Context loss: the textures of every frame's cels come back from the typed arrays.
    canvas.fire('webglcontextlost');
    gl.textures.clear();
    canvas.fire('webglcontextrestored');
    vp.draw();
    const tex = [...gl.textures.values()];
    for (const img of frames) expect(tex).toContainEqual(bytesOf(img));
  });

  it('onion-skin frames are composited on their own and drawn faded under the current frame', () => {
    const gl = createFakeGL();
    const vp = new WebGLViewport(createFakeCanvas(gl));
    const cur = createImage(8, 8);
    const prev = createImage(8, 8);
    const next = createImage(8, 8);
    vp.setScene(
      8,
      8,
      [layer(cur)],
      [],
      [
        { plan: [layer(prev)], opacity: 96, tint: 'past' },
        { plan: [layer(next)], opacity: 96, tint: 'future' },
      ],
    );
    gl.calls.length = 0;
    vp.draw();
    // 3 composites (1 pass each), background, 2 onion frames, current frame, overlay = 8.
    expect(gl.calls.filter((c) => c.name === 'drawArrays')).toHaveLength(8);
  });
});
