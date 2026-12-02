import { bytesOf, type PixelImage } from '../core/image';
import { emptyRect, isEmptyRect, unionInto, type Rect } from '../core/rect';
import type { CursorShape, ToolOverlay } from '../tools/tool';
import { CURSOR_MASK_WORDS, EXTRA_OVERLAY_SHADER, FRAGMENT_SHADER, VERTEX_SHADER } from './shaders';

/** The parts of HTMLCanvasElement the renderer uses (lets tests pass a fake). */
export interface CanvasLike {
  width: number;
  height: number;
  getContext(type: 'webgl2', attrs: WebGLContextAttributes): unknown;
  addEventListener(type: string, fn: (e: Event) => void): void;
  removeEventListener(type: string, fn: (e: Event) => void): void;
}

export interface LayerView {
  image: PixelImage;
  visible: boolean;
  /** 0–255 */
  opacity: number;
}

interface LayerTexture {
  layer: LayerView;
  texture: WebGLTexture | null;
  dirty: Rect;
}

type Uniforms = Record<
  | 'uMode'
  | 'uCanvas'
  | 'uPan'
  | 'uScale'
  | 'uSprite'
  | 'uTex'
  | 'uOpacity'
  | 'uChecker'
  | 'uGrid'
  | 'uCursor'
  | 'uCursorMask'
  | 'uBrush'
  | 'uLine'
  | 'uLineStyle',
  WebGLUniformLocation | null
>;

/** Uniforms of the extra overlay program (selection outline, handles, guides). */
type ExtraUniforms = Record<
  | 'uCanvas'
  | 'uPan'
  | 'uScale'
  | 'uSprite'
  | 'uSel'
  | 'uHasSel'
  | 'uSelRect'
  | 'uHandles'
  | 'uHandleCount'
  | 'uGuides'
  | 'uGuideCount'
  | 'uPx',
  WebGLUniformLocation | null
>;

/**
 * WebGL2 viewport renderer. Pixels live in typed arrays (the source of truth); textures are only
 * a cache. On context loss nothing is lost: on webglcontextrestored all GL objects are rebuilt and
 * every texture is re-uploaded from the typed arrays.
 */
export class WebGLViewport {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram | null = null;
  private u: Uniforms | null = null;
  /** Compiled on first use (a selection or tool overlay appears), not at startup. */
  private extra: WebGLProgram | null = null;
  private eu: ExtraUniforms | null = null;
  private layers: LayerTexture[] = [];
  private spriteW = 1;
  private spriteH = 1;
  private lost = false;

  scale = 1;
  panX = 0;
  panY = 0;
  grid = false;
  checkerSize = 8;
  /** Brush cursor in sprite pixels; null = hidden. Its mask (if any) is outlined exactly. */
  cursor: CursorShape | Rect | null = null;
  /** Cursor mask packed as bits (row-major, bit i of word i>>5), max 64x64. Reused, no allocation. */
  private readonly cursorBits = new Uint32Array(CURSOR_MASK_WORDS);
  private packedMask: Uint8Array | null = null;
  /** Straight-line highlight (hold-to-straighten feedback), sprite px; strength 0 = hidden. */
  readonly lineHighlight = { x0: 0, y0: 0, x1: 0, y1: 0, radius: 0.75, strength: 0 };

  /** Device pixels per CSS pixel (overlay line widths, handle size). */
  px = 1;
  /** Tool handles, guides and selection-drag rectangle; null = none. */
  overlay: ToolOverlay | null = null;
  /** Selection mask (sprite-sized, 0/1) shown as a dashed outline; null = no selection. */
  private selMask: Uint8Array | null = null;
  private selTexture: WebGLTexture | null = null;
  private selDirty = false;

  /** Called after the context is restored, so the owner can schedule a redraw. */
  onRestored: (() => void) | null = null;

  private readonly handleLost = (e: Event) => {
    e.preventDefault(); // required, or the browser never restores the context
    this.lost = true;
    this.program = null;
    this.u = null;
    this.extra = null;
    this.eu = null;
    this.selTexture = null;
    for (const l of this.layers) l.texture = null;
  };

  private readonly handleRestored = () => {
    this.lost = false;
    this.initGL();
    for (const l of this.layers) this.createTexture(l);
    this.selDirty = true; // re-uploaded from the typed array on the next draw
    this.onRestored?.();
  };

  constructor(private readonly canvas: CanvasLike) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', this.handleLost);
    canvas.addEventListener('webglcontextrestored', this.handleRestored);
    this.initGL();
  }

  get isContextLost(): boolean {
    return this.lost;
  }

  /** Replaces the layer stack (bottom first). Uploads every image in full. */
  setLayers(spriteW: number, spriteH: number, layers: LayerView[]): void {
    for (const l of this.layers) if (l.texture && !this.lost) this.gl.deleteTexture(l.texture);
    this.spriteW = spriteW;
    this.spriteH = spriteH;
    this.layers = layers.map((layer) => ({ layer, texture: null, dirty: emptyRect() }));
    if (!this.lost) for (const l of this.layers) this.createTexture(l);
  }

  /** Shows the selection outline of `mask` (sprite-sized); call again after it changes. */
  setSelection(mask: Uint8Array | null): void {
    this.selMask = mask;
    this.selDirty = true;
  }

  /** Marks part of an image as changed; it is re-uploaded on the next draw(). */
  invalidate(image: PixelImage, rect: Rect): void {
    for (const l of this.layers) {
      if (l.layer.image === image) unionInto(l.dirty, rect.x, rect.y, rect.w, rect.h);
    }
  }

  draw(): void {
    if (this.lost || !this.program || !this.u) return;
    const gl = this.gl;
    const u = this.u;
    for (const l of this.layers) this.uploadDirty(l);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    gl.uniform2f(u.uCanvas, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uPan, this.panX, this.panY);
    gl.uniform1f(u.uScale, this.scale);
    gl.uniform2i(u.uSprite, this.spriteW, this.spriteH);
    gl.uniform1f(u.uChecker, this.checkerSize);
    gl.uniform1i(u.uTex, 0);

    gl.disable(gl.BLEND);
    gl.uniform1i(u.uMode, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1i(u.uMode, 1);
    gl.activeTexture(gl.TEXTURE0);
    for (const l of this.layers) {
      if (!l.layer.visible || !l.texture) continue;
      gl.bindTexture(gl.TEXTURE_2D, l.texture);
      gl.uniform1f(u.uOpacity, l.layer.opacity / 255);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.uniform1i(u.uMode, 2);
    gl.uniform1i(u.uGrid, this.grid ? 1 : 0);
    const c = this.cursor;
    gl.uniform4f(u.uCursor, c?.x ?? 0, c?.y ?? 0, c?.w ?? 0, c?.h ?? 0);
    const mask = c && 'mask' in c ? c.mask : null;
    const useMask = mask !== null && c!.w * c!.h <= CURSOR_MASK_WORDS * 32;
    gl.uniform1i(u.uCursorMask, useMask ? 1 : 0);
    if (useMask) {
      if (mask !== this.packedMask) this.packMask(mask);
      gl.uniform4uiv(u.uBrush, this.cursorBits);
    }
    const h = this.lineHighlight;
    gl.uniform4f(u.uLine, h.x0, h.y0, h.x1, h.y1);
    gl.uniform2f(u.uLineStyle, h.radius, h.strength);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.drawExtraOverlay();
  }

  /** Selection outline, selection-drag rectangle and tool handles: only when there are any. */
  private drawExtraOverlay(): void {
    if (this.selDirty) this.uploadSelection();
    const o = this.overlay;
    const hasSel = this.selMask !== null && this.selTexture !== null;
    const hasTool = !!o && (o.rect.w > 0 || o.handleCount > 0 || o.guideCount > 0);
    if (!hasSel && !hasTool) return;
    if (!this.extra) this.initExtra();
    const gl = this.gl;
    const u = this.eu;
    if (!this.extra || !u) return;
    gl.useProgram(this.extra);
    gl.uniform2f(u.uCanvas, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uPan, this.panX, this.panY);
    gl.uniform1f(u.uScale, this.scale);
    gl.uniform2i(u.uSprite, this.spriteW, this.spriteH);
    gl.uniform1f(u.uPx, this.px);
    gl.uniform1i(u.uHasSel, hasSel ? 1 : 0);
    gl.uniform1i(u.uSel, 1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, hasSel ? this.selTexture : null);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform4f(u.uSelRect, o?.rect.x ?? 0, o?.rect.y ?? 0, o?.rect.w ?? 0, o?.rect.h ?? 0);
    gl.uniform1i(u.uHandleCount, o?.handleCount ?? 0);
    if (o && o.handleCount > 0) gl.uniform2fv(u.uHandles, o.handles);
    gl.uniform1i(u.uGuideCount, o?.guideCount ?? 0);
    if (o && o.guideCount > 0) gl.uniform4fv(u.uGuides, o.guides);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleRestored);
    if (!this.lost) {
      for (const l of this.layers) if (l.texture) this.gl.deleteTexture(l.texture);
      if (this.selTexture) this.gl.deleteTexture(this.selTexture);
      if (this.program) this.gl.deleteProgram(this.program);
      if (this.extra) this.gl.deleteProgram(this.extra);
    }
    this.layers = [];
  }

  private initGL(): void {
    const gl = this.gl;
    // Pixel fidelity: never premultiply, never color-convert, never flip.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);

    const program = this.link(FRAGMENT_SHADER);
    this.program = program;
    const loc = (name: keyof Uniforms) => gl.getUniformLocation(program, name);
    this.u = {
      uMode: loc('uMode'),
      uCanvas: loc('uCanvas'),
      uPan: loc('uPan'),
      uScale: loc('uScale'),
      uSprite: loc('uSprite'),
      uTex: loc('uTex'),
      uOpacity: loc('uOpacity'),
      uChecker: loc('uChecker'),
      uGrid: loc('uGrid'),
      uCursor: loc('uCursor'),
      uCursorMask: loc('uCursorMask'),
      uBrush: loc('uBrush'),
      uLine: loc('uLine'),
      uLineStyle: loc('uLineStyle'),
    };
  }

  /** Compiles the shared vertex shader with `fragment` into a program. */
  private link(fragment: string): WebGLProgram {
    const gl = this.gl;
    const vs = this.compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = this.compile(gl.FRAGMENT_SHADER, fragment);
    const program = gl.createProgram();
    if (!program) throw new Error('createProgram failed');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error('Shader link failed: ' + gl.getProgramInfoLog(program));
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return program;
  }

  private initExtra(): void {
    const gl = this.gl;
    const program = this.link(EXTRA_OVERLAY_SHADER);
    this.extra = program;
    const loc = (name: keyof ExtraUniforms) => gl.getUniformLocation(program, name);
    this.eu = {
      uCanvas: loc('uCanvas'),
      uPan: loc('uPan'),
      uScale: loc('uScale'),
      uSprite: loc('uSprite'),
      uSel: loc('uSel'),
      uHasSel: loc('uHasSel'),
      uSelRect: loc('uSelRect'),
      uHandles: loc('uHandles'),
      uHandleCount: loc('uHandleCount'),
      uGuides: loc('uGuides'),
      uGuideCount: loc('uGuideCount'),
      uPx: loc('uPx'),
    };
  }

  /** Uploads the selection mask as an R8 texture (sprite-sized; rebuilt from the typed array). */
  private uploadSelection(): void {
    const gl = this.gl;
    this.selDirty = false;
    if (this.selTexture) gl.deleteTexture(this.selTexture);
    this.selTexture = null;
    const mask = this.selMask;
    if (!mask || mask.length !== this.spriteW * this.spriteH) return;
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      this.spriteW,
      this.spriteH,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      mask,
    );
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.activeTexture(gl.TEXTURE0);
    this.selTexture = tex;
  }

  private packMask(mask: Uint8Array): void {
    const bits = this.cursorBits;
    bits.fill(0);
    for (let i = 0; i < mask.length; i++) if (mask[i]) bits[i >> 5]! |= 1 << (i & 31);
    this.packedMask = mask;
  }

  private compile(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error('createShader failed');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error('Shader compile failed: ' + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  private createTexture(l: LayerTexture): void {
    const gl = this.gl;
    const { image } = l.layer;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, image.width, image.height);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      image.width,
      image.height,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      bytesOf(image),
    );
    l.texture = tex;
    l.dirty.x = l.dirty.y = l.dirty.w = l.dirty.h = 0;
  }

  /** Uploads only the dirty rect, straight from the full typed array (no copy). */
  private uploadDirty(l: LayerTexture): void {
    if (!l.texture || isEmptyRect(l.dirty)) return;
    const gl = this.gl;
    const { image } = l.layer;
    const r = l.dirty;
    const x = Math.max(0, r.x);
    const y = Math.max(0, r.y);
    const w = Math.min(image.width, r.x + r.w) - x;
    const h = Math.min(image.height, r.y + r.h) - y;
    r.x = r.y = r.w = r.h = 0;
    if (w <= 0 || h <= 0) return;
    gl.bindTexture(gl.TEXTURE_2D, l.texture);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, image.width);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytesOf(image));
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }
}
