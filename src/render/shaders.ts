/** uvec4 words for the brush cursor mask: 64x64 bits = 128 uint32 = 32 uvec4. */
export const CURSOR_MASK_WORDS = 128;

/** One fullscreen triangle; the fragment shader does everything in screen space. */
export const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/**
 * uMode 0: background + checkerboard, 1: composited layers (integer texture, texelFetch, no
 * filtering at all), 3: reference image (view only, nearest or smooth), 2: overlay (pixel grid +
 * brush cursor + straight-line highlight). Straight alpha; blending is SRC_ALPHA /
 * ONE_MINUS_SRC_ALPHA onto an opaque framebuffer (display only: exported pixels come from the
 * integer composite, see COMPOSITE_SHADER).
 */
export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform int uMode;
uniform vec2 uCanvas;
uniform vec2 uPan;
uniform float uScale;
uniform ivec2 uSprite;
uniform highp usampler2D uComp;
uniform highp sampler2D uRef;
uniform vec4 uRefRect;
uniform float uOpacity;
uniform vec4 uTint;
uniform float uChecker;
uniform int uGrid;
uniform vec4 uCursor;
uniform int uCursorMask;
uniform highp uvec4 uBrush[32];
uniform vec4 uLine;
uniform vec2 uLineStyle;
out vec4 outColor;

// True if device position p is on a painted cell of the brush cursor.
bool onCursor(vec2 p) {
  vec2 c = floor((p - uPan) / uScale) - uCursor.xy;
  if (c.x < 0.0 || c.y < 0.0 || c.x >= uCursor.z || c.y >= uCursor.w) return false;
  if (uCursorMask == 0) return true;
  int i = int(c.y) * int(uCursor.z) + int(c.x);
  uvec4 v = uBrush[i >> 7];
  int k = (i >> 5) & 3;
  uint word = k == 0 ? v.x : (k == 1 ? v.y : (k == 2 ? v.z : v.w));
  return ((word >> uint(i & 31)) & 1u) == 1u;
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y);
  vec2 local = frag - uPan;
  vec2 sp = local / uScale;
  bool inside = sp.x >= 0.0 && sp.y >= 0.0 && sp.x < float(uSprite.x) && sp.y < float(uSprite.y);

  if (uMode == 0) {
    if (!inside) { outColor = vec4(0.118, 0.122, 0.141, 1.0); return; }
    vec2 c = floor(local / uChecker);
    float k = mod(c.x + c.y, 2.0);
    outColor = vec4(mix(vec3(0.84), vec3(0.66), k), 1.0);
    return;
  }

  if (uMode == 1) {
    // A composite: the current frame (uOpacity 1, no tint) or an onion-skin frame (faded,
    // optionally tinted red/blue: display only).
    if (!inside) discard;
    vec4 c = vec4(texelFetch(uComp, ivec2(floor(sp)), 0)) / 255.0;
    outColor = vec4(mix(c.rgb, uTint.rgb, uTint.a), c.a * uOpacity);
    return;
  }

  if (uMode == 3) {
    vec2 uv = (sp - uRefRect.xy) / uRefRect.zw;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x >= 1.0 || uv.y >= 1.0) discard;
    vec4 t = texture(uRef, uv);
    outColor = vec4(t.rgb, t.a * uOpacity);
    return;
  }

  // Overlay: brush cursor outline following the brush mask (white inside, black outside).
  if (uCursor.z > 0.0) {
    vec2 cmin = uPan + uCursor.xy * uScale;
    vec2 cmax = cmin + uCursor.zw * uScale;
    if (frag.x >= cmin.x - 1.0 && frag.y >= cmin.y - 1.0 && frag.x < cmax.x + 1.0 && frag.y < cmax.y + 1.0) {
      bool here = onCursor(frag);
      bool edge = false;
      for (int dy = -1; dy <= 1; dy++) {
        for (int dx = -1; dx <= 1; dx++) {
          if ((dx != 0 || dy != 0) && onCursor(frag + vec2(float(dx), float(dy))) != here) edge = true;
        }
      }
      if (edge) { outColor = here ? vec4(1.0, 1.0, 1.0, 0.85) : vec4(0.0, 0.0, 0.0, 0.85); return; }
    }
  }
  // Hold-to-straighten flash: tint whole sprite pixels near the line segment.
  if (uLineStyle.y > 0.0 && inside) {
    vec2 cell = floor(sp) + 0.5;
    vec2 a = uLine.xy + 0.5;
    vec2 ab = uLine.zw + 0.5 - a;
    float t = clamp(dot(cell - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    if (length(cell - (a + ab * t)) <= uLineStyle.x) {
      outColor = vec4(0.25, 0.8, 1.0, 0.6 * uLineStyle.y);
      return;
    }
  }
  if (uGrid == 1 && inside) {
    vec2 f = local - floor(sp) * uScale;
    if (f.x < 1.0 || f.y < 1.0) { outColor = vec4(0.0, 0.0, 0.0, 0.22); return; }
  }
  discard;
}
`;

/**
 * Second overlay program, compiled lazily and drawn only while there is a selection or a tool
 * overlay (selection-drag rectangle, curve/polygon handles). Kept out of FRAGMENT_SHADER so the
 * per-frame shader stays small: software WebGL (SwiftShader) compiles and runs it much faster.
 */
export const EXTRA_OVERLAY_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uCanvas;
uniform vec2 uPan;
uniform float uScale;
uniform ivec2 uSprite;
uniform highp sampler2D uSel;
uniform int uHasSel;
uniform vec4 uSelRect;
uniform vec2 uHandles[24];
uniform int uHandleCount;
uniform vec4 uGuides[48];
uniform int uGuideCount;
uniform float uPx;
uniform float uHandleSize;
uniform float uAntPhase;
out vec4 outColor;

// Selection mask value of sprite cell c (0 outside the sprite).
bool selAt(vec2 c) {
  if (c.x < 0.0 || c.y < 0.0 || c.x >= float(uSprite.x) || c.y >= float(uSprite.y)) return false;
  return texelFetch(uSel, ivec2(c), 0).r > 0.0; // R8: mask value 1 reads as 1/255
}

bool inRect(vec2 c, vec4 r) {
  return c.x >= r.x && c.y >= r.y && c.x < r.x + r.z && c.y < r.y + r.w;
}

// Dashed black/white outline where the cell membership changes across a cell's left/top edge.
// 'w' device px thick, drawn on both sides of the edge.
bool maskEdge(vec2 local, int kind) {
  float w = uPx;
  vec2 c = floor(local / uScale);
  vec2 f = local - c * uScale;
  for (int axis = 0; axis < 2; axis++) {
    vec2 dir = axis == 0 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    float fa = axis == 0 ? f.x : f.y;
    vec2 a; vec2 b;
    if (fa < w) { a = c - dir; b = c; }
    else if (fa >= uScale - w) { a = c; b = c + dir; }
    else continue;
    bool sa = kind == 0 ? selAt(a) : inRect(a, uSelRect);
    bool sb = kind == 0 ? selAt(b) : inRect(b, uSelRect);
    if (sa != sb) return true;
  }
  return false;
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y);
  vec2 local = frag - uPan;
  // Tool handles (curve control points, polygon vertices): hollow squares, fixed screen size.
  for (int i = 0; i < 24; i++) {
    if (i >= uHandleCount) break;
    vec2 hc = uPan + (uHandles[i] + 0.5) * uScale;
    vec2 d = abs(frag - hc);
    float m = max(d.x, d.y);
    float hs = uHandleSize * uPx;
    if (m <= hs + uPx && m >= hs - 3.0 * uPx) {
      outColor = (m > hs || m < hs - 2.0 * uPx) ? vec4(0.0, 0.0, 0.0, 0.9) : vec4(1.0, 1.0, 1.0, 1.0);
      return;
    }
  }
  // Guides (curve handle lines).
  for (int i = 0; i < 48; i++) {
    if (i >= uGuideCount) break;
    vec2 a = uPan + (uGuides[i].xy + 0.5) * uScale;
    vec2 ab = uPan + (uGuides[i].zw + 0.5) * uScale - a;
    float t = clamp(dot(frag - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    if (length(frag - (a + ab * t)) <= 0.75 * uPx) { outColor = vec4(0.25, 0.8, 1.0, 0.9); return; }
  }
  // Selection outline and selection-drag rectangle: dashed black/white "marching ants"; the
  // dash pattern shifts with uAntPhase (device px), animated by the view at a low rate.
  if ((uHasSel == 1 && maskEdge(local, 0)) || (uSelRect.z > 0.0 && maskEdge(local, 1))) {
    float k = mod(floor((frag.x + frag.y + uAntPhase) / (4.0 * uPx)), 2.0);
    outColor = k < 1.0 ? vec4(0.0, 0.0, 0.0, 1.0) : vec4(1.0, 1.0, 1.0, 1.0);
    return;
  }
  discard;
}
`;

/**
 * One compositing pass in sprite space (viewport = sprite size, scissor = dirty rect): blends the
 * source (a layer, or a composited group) onto the backdrop and writes the result to another
 * RGBA8UI texture. Integer math that repeats core/blend.ts exactly (keep both in sync), so the
 * GPU composite equals the CPU one pixel for pixel. Only non-negative integer divisions and
 * shifts are used (GLSL ES leaves negative ones implementation-defined).
 */
export const COMPOSITE_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D uBack;
uniform highp usampler2D uSrc;
uniform ivec2 uSrcPos;
uniform ivec2 uSrcSize;
uniform int uOpacity;
uniform int uMode;
uniform int uCopy;
out uvec4 outColor;

int mul8(int a, int b) { int t = a * b + 128; return ((t >> 8) + t) >> 8; }
int divRound(int n, int d) { return (n + (d >> 1)) / d; }
int sdivRound(int n, int d) { return n >= 0 ? divRound(n, d) : -divRound(-n, d); }
int isqrt(int n) {
  int r = int(sqrt(float(n)));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}
int hardLight(int cb, int cs) {
  if (cs < 128) return mul8(cb, cs * 2);
  int s = cs * 2 - 255;
  return cb + s - mul8(cb, s);
}
int softD(int cb) {
  if (cb <= 63) return divRound(16 * ((16 * cb - 3060) * cb + 260100) * cb, 65025);
  return isqrt(cb * 65280);
}
int blendChannel(int code, int cb, int cs) {
  if (code == 1) return mul8(cb, cs);
  if (code == 2) return cb + cs - mul8(cb, cs);
  if (code == 3) return hardLight(cs, cb);
  if (code == 4) return min(cb, cs);
  if (code == 5) return max(cb, cs);
  if (code == 6) {
    if (cb == 0) return 0;
    if (cs == 255) return 255;
    return min(255, divRound(cb * 255, 255 - cs));
  }
  if (code == 7) {
    if (cb == 255) return 255;
    if (cs == 0) return 0;
    return 255 - min(255, divRound((255 - cb) * 255, cs));
  }
  if (code == 8) return hardLight(cb, cs);
  if (code == 9) {
    if (cs < 128) return cb - divRound((255 - 2 * cs) * cb * (255 - cb), 65025);
    return cb + divRound((2 * cs - 255) * (softD(cb) - 16 * cb), 4080);
  }
  if (code == 10) return cb > cs ? cb - cs : cs - cb;
  if (code == 11) return cb + cs - 2 * mul8(cb, cs);
  if (code == 16) return min(255, cb + cs);
  if (code == 17) return max(0, cb - cs);
  if (code == 18) {
    if (cs == 0) return cb == 0 ? 0 : 255;
    return min(255, divRound(cb * 255, cs));
  }
  return cs;
}
int lum100(ivec3 c) { return 30 * c.x + 59 * c.y + 11 * c.z; }
int sat(ivec3 c) { return max(max(c.x, c.y), c.z) - min(min(c.x, c.y), c.z); }
ivec3 setSat(ivec3 c, int s) {
  int mn = min(min(c.x, c.y), c.z);
  int mx = max(max(c.x, c.y), c.z);
  if (mx == mn) return ivec3(0);
  int d = mx - mn;
  return ivec3(divRound((c.x - mn) * s * 100, d), divRound((c.y - mn) * s * 100, d),
    divRound((c.z - mn) * s * 100, d));
}
int clipA(int v, int l, int n) { return l + sdivRound((v - l) * l, l - n); }
int clipB(int v, int l, int x) { return l + sdivRound((v - l) * (25500 - l), x - l); }
int down(int v) { return divRound(clamp(v, 0, 25500), 100); }
ivec3 setLum(ivec3 c, int l) {
  int d = l - divRound(lum100(c), 100);
  c += ivec3(d);
  int n = min(min(c.x, c.y), c.z);
  int x = max(max(c.x, c.y), c.z);
  if (n < 0) c = ivec3(clipA(c.x, l, n), clipA(c.y, l, n), clipA(c.z, l, n));
  if (x > 25500) c = ivec3(clipB(c.x, l, x), clipB(c.y, l, x), clipB(c.z, l, x));
  return ivec3(down(c.x), down(c.y), down(c.z));
}
ivec3 blendRgb(int code, ivec3 b, ivec3 s) {
  if (code == 12) return setLum(setSat(s, sat(b)), lum100(b));
  if (code == 13) return setLum(setSat(b, sat(s)), lum100(b));
  if (code == 14) return setLum(s * 100, lum100(b));
  if (code == 15) return setLum(b * 100, lum100(s));
  return ivec3(blendChannel(code, b.x, s.x), blendChannel(code, b.y, s.y),
    blendChannel(code, b.z, s.z));
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  uvec4 bu = texelFetch(uBack, p, 0);
  ivec2 q = p - uSrcPos;
  if (q.x < 0 || q.y < 0 || q.x >= uSrcSize.x || q.y >= uSrcSize.y) { outColor = bu; return; }
  uvec4 su = texelFetch(uSrc, q, 0);
  if (uCopy == 1) { outColor = su; return; }
  ivec4 b = ivec4(bu);
  ivec4 s = ivec4(su);
  int sa = uOpacity == 255 ? s.a : mul8(s.a, uOpacity);
  if (sa == 0) { outColor = bu; return; }
  int ba = b.a;
  ivec3 c = s.rgb;
  if (uMode != 0 && ba > 0) {
    ivec3 bl = blendRgb(uMode, b.rgb, s.rgb);
    if (ba == 255) c = bl;
    else {
      int ia = 255 - ba;
      c = ivec3(divRound(ia * s.r + ba * bl.r, 255), divRound(ia * s.g + ba * bl.g, 255),
        divRound(ia * s.b + ba * bl.b, 255));
    }
  }
  if (sa == 255 || ba == 0) { outColor = uvec4(uvec3(c), uint(sa)); return; }
  int dw = ba * (255 - sa);
  int ra = sa * 255 + dw;
  int k = sa * 255;
  outColor = uvec4(uint(divRound(c.r * k + b.r * dw, ra)), uint(divRound(c.g * k + b.g * dw, ra)),
    uint(divRound(c.b * k + b.b * dw, ra)), uint(divRound(ra, 255)));
}
`;
