import type { ProjectSnapshot } from './projectFormat';

/** Test data: the document stored in the frozen schema-v1 file in projectFormat.test.ts. */
export const FIXTURE_SNAPSHOT = (): ProjectSnapshot => {
  const px = new Uint32Array([
    0x00000000, 0xff0000ff, 0x80402010, 0x01020304, 0x00ffffff, 0xfffefdfc,
  ]);
  return {
    id: 'fixture-v1',
    name: 'Hero şövalye',
    width: 3,
    height: 2,
    colorMode: 'rgba',
    layers: [
      { name: 'Body', visible: true, opacity: 255 },
      { name: 'FX', visible: false, opacity: 128 },
    ],
    frames: [{ duration: 100 }, { duration: 250 }],
    cels: [
      { layer: 0, frame: 0, x: 0, y: 0, width: 3, height: 2, pixels: px },
      { layer: 1, frame: 1, x: 0, y: 0, width: 3, height: 2, pixels: px.slice().reverse() },
    ],
    selection: new Uint8Array([1, 0, 0, 0, 1, 1]),
    view: { zoom: 12, panX: -5, panY: 7.5 },
    activeLayer: 1,
    activeFrame: 1,
    fileStatus: { savedAt: null, dirtySince: null },
  };
};
