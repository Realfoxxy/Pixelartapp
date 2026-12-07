import type { PlanItem, ReferenceOverlay } from '../core/composite';
import { bytesOf, type PixelImage } from '../core/image';
import { emptyRect, isEmptyRect, unionInto, type Rect } from '../core/rect';
import type { ReferenceImage } from '../core/sprite';
import type { CursorShape, ToolOverlay } from '../tools/tool';
import {
  COMPOSITE_SHADER,
  CURSOR_MASK_WORDS,
  EXTRA_OVERLAY_SHADER,
  FRAGMENT_SHADER,
  VERTEX_SHADER,
} from './shaders';

/** The parts of HTMLCanvasElement the renderer uses (lets tests pass a fake). */
export interface CanvasLike {
  width: number;
  height: number;
  getContext(type: 'webgl2', attrs: WebGLContextAttributes): unknown;
  addEventListener(type: string, fn: (e: Event) => void): void;
  removeEventListener(type: string, fn: (e: Event) => void): void;
}

/** GPU copy of one image: an RGBA8UI integer texture (cels) or RGBA8 (reference images). */
interface ImageTexture {
  image: PixelImage;
  /** Reference images are sampled with filtering (view only); cels as exact integers. */
  ref: boolean;
  texture: WebGLTexture | null;
  /** Image-local rect still to upload. */
  dirty: Rect;
  /** Position in sprite space (cels), for the composite's dirty rect. */
  x: number;
  y: number;
  /** Filter currently set on a reference texture. */
  smooth: boolean;
  used: boolean;
}

/** A sprite-sized RGBA8UI render target. */
interface Target {
  texture: WebGLTexture | null;
  fbo: WebGLFramebuffer | null;
}

/**
 * Display part of the scene: composites (onion-skin frames, then the current frame) and
 * reference images (view only) under / over them.
 */
type Segment =
  | { items: PlanItem[]; opacity: number; tint: OnionTint | null; main: boolean }
  | { ref: ReferenceImage; opacity: number };

/** Onion-skin tint (display only): past frames red, future frames blue. */
export type OnionTint = 'past' | 'future';

/** One onion-skin frame: its compositing plan, drawn faded under the current frame. */
export interface OnionLayer {
  plan: readonly PlanItem[];
  /** 0–255 */
  opacity: number;
  tint: OnionTint | null;
}

const TINTS: Record<OnionTint, [number, number, number]> = {
  past: [0.9, 0.15, 0.15],
  future: [0.15, 0.35, 0.95],
};
/** How strongly an onion frame takes its tint color. */
const TINT_STRENGTH = 0.6;

type Uniforms = Record<
  | 'uMode'
  | 'uCanvas'
  | 'uPan'
  | 'uScale'
  | 'uSprite'
  | 'uComp'
  | 'uRef'
  | 'uRefRect'
  | 'uOpacity'
  | 'uTint'
  | 'uChecker'
  | 'uGrid'
  | 'uCursor'
  | 'uCursorMask'
  | 'uBrush'
  | 'uLine'
  | 'uLineStyle',
  WebGLUniformLocation | null
>;

type CompositeUniforms = Record<
  'uBack' | 'uSrc' | 'uSrcPos' | 'uSrcSize' | 'uOpacity' | 'uMode' | 'uCopy',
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
  | 'uPx'
  | 'uHandleSize'
  | 'uAntPhase',
  WebGLUniformLocation | null
>;

/**
 * WebGL2 viewport renderer. Pixels live in typed arrays (the source of truth); textures are only
 * a cache. On context loss nothing is lost: on webglcontextrestored all GL objects are rebuilt and
 * every texture is re-uploaded from the typed arrays.
 *
 * Layers are composited on the GPU in sprite space (COMPOSITE_SHADER, integer math equal to the
 * CPU compositor in core/composite.ts) into a cached composite texture, redone only inside dirty
 * rects; pan and zoom only redraw that texture. The composite is always exactly the export:
 * reference layers (view only) are drawn as overlays under it (a reference below every other
 * layer) or over it, and never change how the other layers blend.
 */
export class WebGLViewport {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram | null = null;
  private u: Uniforms | null = null;
  /** Compiled on first use (a selection or tool overlay appears), not at startup. */
  private extra: WebGLProgram | null = null;
  private eu: ExtraUniforms | null = null;
  private comp: WebGLProgram | null = null;
  private cu: CompositeUniforms | null = null;
  private images = new Map<PixelImage, ImageTexture>();
  private segments: Segment[] = [];
  /** Ping-pong render targets per group depth. */
  private pingPong: [Target, Target][] = [];
  /** Composite result per segment. */
  private results: Target[] = [];
  /** Sprite-space rect whose composite must be redone. */
  private compDirty: Rect = emptyRect();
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
  /** Marching-ants dash offset in CSS px (the view advances it; 0 = still). */
  antPhase = 0;
  /** Tool handles, guides and selection-drag rectangle; null = none. */
  overlay: ToolOverlay | null = null;
  /** Selection mask (sprite-sized, 0/1) shown as a dashed outline; null = no selection. */
  private selMask: Uint8Array | null = null;
  private selTexture: WebGLTexture | null = null;
  private selTexW = 0;
  private selTexH = 0;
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
    this.comp = null;
    this.cu = null;
    for (const t of this.images.values()) t.texture = null;
    this.pingPong = [];
    this.results = [];
  };

  private readonly handleRestored = () => {
    this.lost = false;
    this.initGL();
    for (const t of this.images.values()) this.createTexture(t);
    this.markAllDirty();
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

  /**
   * Sets what to show: the compositing plan of the current frame (core/composite.ts, with
   * reference layers included). Textures are kept per image, so calling this again after a
   * layer change re-uploads nothing; images no longer used are freed. Recomposites everything.
   */
  setScene(
    spriteW: number,
    spriteH: number,
    plan: readonly PlanItem[],
    refs: readonly ReferenceOverlay[] = [],
    onion: readonly OnionLayer[] = [],
    /** Images to keep on the GPU although not shown now (other frames: no re-upload). */
    retain?: ReadonlySet<PixelImage>,
  ): void {
    if (spriteW !== this.spriteW || spriteH !== this.spriteH) {
      this.freeTargets();
      this.spriteW = spriteW;
      this.spriteH = spriteH;
    }
    for (const t of this.images.values()) t.used = false;
    const keep = (image: PixelImage, ref: boolean, x: number, y: number) => {
      let t = this.images.get(image);
      if (!t) {
        t = { image, ref, texture: null, dirty: emptyRect(), x, y, smooth: false, used: true };
        this.images.set(image, t);
        if (!this.lost) this.createTexture(t);
      }
      t.used = true;
      t.x = x;
      t.y = y;
    };
    const walk = (items: readonly PlanItem[]) => {
      for (const it of items) {
        if (it.kind === 'image') keep(it.image, false, it.x, it.y);
        else walk(it.items);
      }
    };
    walk(plan);
    for (const o of onion) walk(o.plan);
    for (const r of refs) keep(r.ref.image, true, 0, 0);
    for (const [img, t] of this.images) {
      if (t.used || retain?.has(img)) continue;
      if (t.texture && !this.lost) this.gl.deleteTexture(t.texture);
      this.images.delete(img);
    }
    // References under the image, the image (one composite = the export), references over it.
    const ref = (r: ReferenceOverlay): Segment => ({ ref: r.ref, opacity: r.opacity });
    this.segments = [
      ...refs.filter((r) => r.below).map(ref),
      ...onion.map((o): Segment => ({
        items: o.plan.slice(),
        opacity: o.opacity,
        tint: o.tint,
        main: false,
      })),
      { items: plan.slice(), opacity: 255, tint: null, main: true },
      ...refs.filter((r) => !r.below).map(ref),
    ];
    this.markAllDirty();
  }

  /** Re-uploads every image and recomposites (pixels changed in place everywhere). */
  invalidateAll(): void {
    for (const t of this.images.values()) {
      t.dirty.x = 0;
      t.dirty.y = 0;
      t.dirty.w = t.image.width;
      t.dirty.h = t.image.height;
    }
    this.markAllDirty();
  }

  /** Recomposites everything on the next draw (layer properties or order changed). */
  private markAllDirty(): void {
    this.compDirty.x = 0;
    this.compDirty.y = 0;
    this.compDirty.w = this.spriteW;
    this.compDirty.h = this.spriteH;
  }

  /** Shows the selection outline of `mask` (sprite-sized); call again after it changes. */
  setSelection(mask: Uint8Array | null): void {
    this.selMask = mask;
    this.selDirty = true;
  }

  /** Marks part of an image as changed; it is re-uploaded and recomposited on the next draw(). */
  invalidate(image: PixelImage, rect: Rect): void {
    const t = this.images.get(image);
    if (!t) return;
    unionInto(t.dirty, rect.x, rect.y, rect.w, rect.h);
    if (!t.ref) unionInto(this.compDirty, rect.x + t.x, rect.y + t.y, rect.w, rect.h);
  }

  /**
   * Reads the composite (first segment: the whole image when no reference layer is visible) as
   * RGBA8 bytes, row 0 = top. For tests comparing the GPU and CPU compositors.
   */
  readComposite(): Uint8Array | null {
    if (this.lost || !this.program) return null;
    this.composite();
    let k = 0;
    for (const seg of this.segments) {
      if (!('items' in seg)) continue;
      if (seg.main) break;
      k++;
    }
    const target = this.results[k];
    if (!target?.fbo) return null;
    const gl = this.gl;
    const w = this.spriteW;
    const h = this.spriteH;
    const out = new Uint32Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.readPixels(0, 0, w, h, gl.RGBA_INTEGER, gl.UNSIGNED_INT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return Uint8Array.from(out);
  }

  draw(): void {
    if (this.lost || !this.program || !this.u) return;
    const gl = this.gl;
    const u = this.u;
    this.composite();

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    gl.uniform2f(u.uCanvas, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uPan, this.panX, this.panY);
    gl.uniform1f(u.uScale, this.scale);
    gl.uniform2i(u.uSprite, this.spriteW, this.spriteH);
    gl.uniform1f(u.uChecker, this.checkerSize);
    gl.uniform1i(u.uComp, 0);
    gl.uniform1i(u.uRef, 2);
    // Integer and float samplers must never see the wrong texture type on their units.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    gl.disable(gl.BLEND);
    gl.uniform1i(u.uMode, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let k = 0;
    for (const seg of this.segments) {
      if ('items' in seg) {
        const target = this.results[k++];
        if (seg.items.length === 0 || !target?.texture || seg.opacity <= 0) continue;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, target.texture);
        gl.uniform1f(u.uOpacity, seg.opacity / 255);
        const tint = seg.tint ? TINTS[seg.tint] : null;
        gl.uniform4f(
          u.uTint,
          tint?.[0] ?? 0,
          tint?.[1] ?? 0,
          tint?.[2] ?? 0,
          tint ? TINT_STRENGTH : 0,
        );
        gl.uniform1i(u.uMode, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else {
        const t = this.images.get(seg.ref.image);
        if (!t?.texture) continue;
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, t.texture);
        if (t.smooth !== seg.ref.smooth) {
          const f = seg.ref.smooth ? gl.LINEAR : gl.NEAREST;
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
          t.smooth = seg.ref.smooth;
        }
        const r = seg.ref;
        gl.uniform4f(u.uRefRect, r.x, r.y, r.image.width * r.scale, r.image.height * r.scale);
        gl.uniform1f(u.uOpacity, seg.opacity / 255);
        gl.uniform1i(u.uMode, 3);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);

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
    gl.uniform1f(u.uHandleSize, o?.handleSize ?? 7);
    gl.uniform1f(u.uAntPhase, this.antPhase * this.px);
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
      for (const t of this.images.values()) if (t.texture) this.gl.deleteTexture(t.texture);
      this.freeTargets();
      if (this.selTexture) this.gl.deleteTexture(this.selTexture);
      if (this.program) this.gl.deleteProgram(this.program);
      if (this.comp) this.gl.deleteProgram(this.comp);
      if (this.extra) this.gl.deleteProgram(this.extra);
    }
    this.images.clear();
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
      uComp: loc('uComp'),
      uRef: loc('uRef'),
      uRefRect: loc('uRefRect'),
      uOpacity: loc('uOpacity'),
      uTint: loc('uTint'),
      uChecker: loc('uChecker'),
      uGrid: loc('uGrid'),
      uCursor: loc('uCursor'),
      uCursorMask: loc('uCursorMask'),
      uBrush: loc('uBrush'),
      uLine: loc('uLine'),
      uLineStyle: loc('uLineStyle'),
    };
    const comp = this.link(COMPOSITE_SHADER);
    this.comp = comp;
    const cl = (name: keyof CompositeUniforms) => gl.getUniformLocation(comp, name);
    this.cu = {
      uBack: cl('uBack'),
      uSrc: cl('uSrc'),
      uSrcPos: cl('uSrcPos'),
      uSrcSize: cl('uSrcSize'),
      uOpacity: cl('uOpacity'),
      uMode: cl('uMode'),
      uCopy: cl('uCopy'),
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
      uHandleSize: loc('uHandleSize'),
      uAntPhase: loc('uAntPhase'),
    };
  }

  /**
   * Uploads the selection mask as an R8 texture (sprite-sized; rebuilt from the typed array).
   * The texture is kept while the sprite size stays (live selection previews only re-upload).
   */
  private uploadSelection(): void {
    const gl = this.gl;
    this.selDirty = false;
    const mask = this.selMask;
    const w = this.spriteW;
    const h = this.spriteH;
    if (!mask || mask.length !== w * h) {
      if (this.selTexture) gl.deleteTexture(this.selTexture);
      this.selTexture = null;
      return;
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (this.selTexture && this.selTexW === w && this.selTexH === h) {
      gl.bindTexture(gl.TEXTURE_2D, this.selTexture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, mask);
    } else {
      if (this.selTexture) gl.deleteTexture(this.selTexture);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
      this.selTexture = tex;
      this.selTexW = w;
      this.selTexH = h;
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.activeTexture(gl.TEXTURE0);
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

  private createTexture(t: ImageTexture): void {
    const gl = this.gl;
    const { image } = t;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, t.ref ? gl.RGBA8 : gl.RGBA8UI, image.width, image.height);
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
      t.ref ? gl.RGBA : gl.RGBA_INTEGER,
      gl.UNSIGNED_BYTE,
      bytesOf(image),
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
    t.texture = tex;
    t.smooth = false;
    t.dirty.x = t.dirty.y = t.dirty.w = t.dirty.h = 0;
  }

  /** Uploads only the dirty rect, straight from the full typed array (no copy). */
  private uploadDirty(t: ImageTexture): void {
    if (!t.texture || isEmptyRect(t.dirty)) return;
    const gl = this.gl;
    const { image } = t;
    const r = t.dirty;
    const x = Math.max(0, r.x);
    const y = Math.max(0, r.y);
    const w = Math.min(image.width, r.x + r.w) - x;
    const h = Math.min(image.height, r.y + r.h) - y;
    r.x = r.y = r.w = r.h = 0;
    if (w <= 0 || h <= 0) return;
    gl.bindTexture(gl.TEXTURE_2D, t.texture);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, image.width);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
    const format = t.ref ? gl.RGBA : gl.RGBA_INTEGER;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, format, gl.UNSIGNED_BYTE, bytesOf(image));
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** A sprite-sized RGBA8UI texture with a framebuffer, cleared to transparent. */
  private createTarget(): Target {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8UI, this.spriteW, this.spriteH);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearBufferuiv(gl.COLOR, 0, ZERO4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { texture, fbo };
  }

  private freeTargets(): void {
    if (!this.lost) {
      const gl = this.gl;
      const free = (t: Target) => {
        if (t.texture) gl.deleteTexture(t.texture);
        if (t.fbo) gl.deleteFramebuffer(t.fbo);
      };
      for (const [a, b] of this.pingPong) {
        free(a);
        free(b);
      }
      this.results.forEach(free);
    }
    this.pingPong = [];
    this.results = [];
  }

  private pair(depth: number): [Target, Target] {
    while (this.pingPong.length <= depth) {
      this.pingPong.push([this.createTarget(), this.createTarget()]);
    }
    return this.pingPong[depth]!;
  }

  /** Composite passes run so far (tests: pan/zoom must reuse the cached composite). */
  compositePasses = 0;

  /** Uploads dirty images and recomposites the dirty rect of every segment. */
  private composite(): void {
    for (const t of this.images.values()) this.uploadDirty(t);
    const r = this.compDirty;
    const x = Math.max(0, r.x);
    const y = Math.max(0, r.y);
    const w = Math.min(this.spriteW, r.x + r.w) - x;
    const h = Math.min(this.spriteH, r.y + r.h) - y;
    r.x = r.y = r.w = r.h = 0;
    if (w <= 0 || h <= 0 || !this.comp || !this.cu) return;
    this.compositePasses++;
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, w, h);
    gl.viewport(0, 0, this.spriteW, this.spriteH);
    gl.useProgram(this.comp);
    gl.uniform1i(this.cu.uBack, 0);
    gl.uniform1i(this.cu.uSrc, 1);
    let k = 0;
    for (const seg of this.segments) {
      if (!('items' in seg)) continue;
      while (this.results.length <= k) this.results.push(this.createTarget());
      const result = this.results[k++]!;
      const pair = this.pair(0);
      const cur = this.chain(seg.items, 0);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, pair[cur].fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, result.fbo);
      gl.blitFramebuffer(x, y, x + w, y + h, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    gl.useProgram(this.comp);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Composites `items` into the ping-pong pair of `depth` (inside the scissor rect, starting
   * transparent). Returns the index (0/1) of the target holding the result.
   */
  private chain(items: readonly PlanItem[], depth: number): 0 | 1 {
    const gl = this.gl;
    const cu = this.cu!;
    const pair = this.pair(depth);
    let cur: 0 | 1 = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, pair[0].fbo);
    gl.clearBufferuiv(gl.COLOR, 0, ZERO4);
    for (const it of items) {
      let src: WebGLTexture | null;
      if (it.kind === 'group') {
        const sub = this.chain(it.items, depth + 1);
        src = this.pingPong[depth + 1]![sub].texture;
        gl.useProgram(this.comp);
        gl.uniform2i(cu.uSrcPos, 0, 0);
        gl.uniform2i(cu.uSrcSize, this.spriteW, this.spriteH);
      } else {
        src = this.images.get(it.image)?.texture ?? null;
        gl.uniform2i(cu.uSrcPos, it.x, it.y);
        gl.uniform2i(cu.uSrcSize, it.image.width, it.image.height);
      }
      if (!src) continue;
      const next: 0 | 1 = cur === 0 ? 1 : 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, pair[next].fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, pair[cur].texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, src);
      gl.uniform1i(cu.uOpacity, it.opacity);
      gl.uniform1i(cu.uMode, it.mode);
      gl.uniform1i(cu.uCopy, it.copy ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cur = next;
    }
    // Unbind the sources: the caller may render into one of these textures next.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return cur;
  }
}

const ZERO4 = new Uint32Array(4);
