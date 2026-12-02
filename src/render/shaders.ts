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
 * uMode 0: background + checkerboard, 1: layer (texelFetch, no filtering at all),
 * 2: overlay (pixel grid + brush cursor + straight-line highlight). Layers are straight alpha; blending is
 * SRC_ALPHA / ONE_MINUS_SRC_ALPHA onto an opaque framebuffer.
 */
export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform int uMode;
uniform vec2 uCanvas;
uniform vec2 uPan;
uniform float uScale;
uniform ivec2 uSprite;
uniform highp sampler2D uTex;
uniform float uOpacity;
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
    if (!inside) discard;
    vec4 t = texelFetch(uTex, ivec2(floor(sp)), 0);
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
