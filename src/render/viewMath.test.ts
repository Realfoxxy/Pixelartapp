import { describe, expect, it } from 'vitest';
import { deviceScale, deviceToSprite, fitView, stepZoom, zoomAt, zoomAtCenter } from './viewMath';

describe('view maths', () => {
  it('uses integer device pixels per sprite pixel, even on fractional DPR', () => {
    expect(deviceScale(1, 1)).toBe(1);
    expect(deviceScale(3, 2.625)).toBe(8);
    expect(deviceScale(1, 0.5)).toBe(1);
  });

  it('steps through zoom levels within 1–64', () => {
    expect(stepZoom(1, 1)).toBe(2);
    expect(stepZoom(64, 1)).toBe(64);
    expect(stepZoom(7, -1)).toBe(6);
    expect(stepZoom(1, -1)).toBe(1);
  });

  it('keeps the point under the cursor fixed when zooming', () => {
    const v = { zoom: 4, panX: 100, panY: 50 };
    const p = { x: 0, y: 0 };
    deviceToSprite(v, 300, 250, 1, p);
    const before = { ...p };
    zoomAt(v, 16, 300, 250, 1);
    deviceToSprite(v, 300, 250, 1, p);
    expect(p).toEqual(before);
    expect(v.zoom).toBe(16);
    zoomAt(v, 999, 0, 0, 1);
    expect(v.zoom).toBe(64);
  });

  it('fits and centres the sprite', () => {
    const v = fitView({ zoom: 1, panX: 0, panY: 0 }, 32, 32, 1000, 700, 1);
    expect(v.zoom).toBe(20);
    expect(v.panX).toBe((1000 - 640) / 2);
    expect(v.panY).toBe((700 - 640) / 2);
    expect(fitView({ zoom: 9, panX: 0, panY: 0 }, 4096, 4096, 800, 600, 2).zoom).toBe(1);
  });

  it('zoom keys keep the sprite point at the view centre in place', () => {
    for (const dpr of [1, 1.5, 2.625]) {
      const v = { zoom: 4, panX: 37, panY: -12 };
      const W = 1001;
      const H = 777;
      const centreBefore = { x: 0, y: 0 };
      const centreAfter = { x: 0, y: 0 };
      const at = (out: { x: number; y: number }) => {
        // Sub-pixel sprite position under the view centre.
        const s = deviceScale(v.zoom, dpr);
        out.x = (W / 2 - v.panX) / s;
        out.y = (H / 2 - v.panY) / s;
      };
      at(centreBefore);
      for (const z of [stepZoom(v.zoom, 1), 1, 64, stepZoom(64, -1)]) {
        zoomAtCenter(v, z, W, H, dpr);
        at(centreAfter);
        const s = deviceScale(v.zoom, dpr);
        // Pan is rounded to whole device pixels: each step moves the centre by at most 1 device px.
        expect(Math.abs(centreAfter.x - centreBefore.x) * s).toBeLessThanOrEqual(1);
        expect(Math.abs(centreAfter.y - centreBefore.y) * s).toBeLessThanOrEqual(1);
        at(centreBefore);
      }
    }
  });
});
