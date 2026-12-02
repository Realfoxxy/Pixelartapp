/** Small fast seeded PRNG (mulberry32), returns floats in [0, 1). Deterministic for tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Dots sprayed per second for a radius (px) and density (1–100 %). */
export function sprayRate(radius: number, density: number): number {
  const area = Math.PI * (radius + 0.5) * (radius + 0.5);
  return Math.max(10, (area * density) / 100) * 6;
}

/**
 * Plots `count` random pixels uniformly inside the disc of `radius` around (cx, cy):
 * every pixel satisfies dx² + dy² <= radius². Allocates nothing.
 */
export function sprayDots(
  cx: number,
  cy: number,
  radius: number,
  count: number,
  rnd: () => number,
  plot: (x: number, y: number) => void,
): void {
  const r2 = radius * radius;
  for (let i = 0; i < count; i++) {
    const d = (radius + 0.5) * Math.sqrt(rnd());
    const a = 2 * Math.PI * rnd();
    const dx = Math.round(d * Math.cos(a));
    const dy = Math.round(d * Math.sin(a));
    if (dx * dx + dy * dy > r2) continue;
    plot(cx + dx, cy + dy);
  }
}
