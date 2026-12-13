import { FileError } from './errors';

/**
 * zlib (RFC 1950) via the platform's CompressionStream: no dependency, runs in workers and Node.
 * `produce` pushes chunks; each pushed chunk must not be modified afterwards.
 */
export async function zlibCompress(
  produce: (push: (chunk: Uint8Array) => Promise<void>) => Promise<void>,
): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const result = new Response(cs.readable).arrayBuffer();
  const writer = cs.writable.getWriter();
  try {
    await produce((chunk) => writer.write(chunk as Uint8Array<ArrayBuffer>));
    await writer.close();
  } catch (e) {
    await writer.abort(e).catch(() => undefined);
    await result.catch(() => undefined);
    throw e;
  }
  return new Uint8Array(await result);
}

/**
 * Inflates zlib data, reading at most `expected` bytes (cap on decompressed size: anything after
 * that is ignored, never buffered). Throws FileError('corrupt') on bad or truncated data.
 */
export async function zlibInflateCapped(
  parts: readonly Uint8Array[],
  expected: number,
  onProgress?: (fraction: number) => void,
): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const writing = (async () => {
    for (const p of parts) await writer.write(p as Uint8Array<ArrayBuffer>);
    await writer.close();
  })();
  writing.catch(() => undefined);
  const reader = ds.readable.getReader();
  // Grow as data arrives: a hostile header claiming a huge size must not allocate it up front.
  let out = new Uint8Array(Math.min(expected, 1 << 20));
  let off = 0;
  try {
    while (off < expected) {
      const { done, value } = await reader.read();
      if (done) break;
      const n = Math.min(value.length, expected - off);
      if (off + n > out.length) {
        const grown = new Uint8Array(Math.min(expected, Math.max(off + n, out.length * 2)));
        grown.set(out.subarray(0, off));
        out = grown;
      }
      out.set(n === value.length ? value : value.subarray(0, n), off);
      off += n;
      onProgress?.(off / expected);
    }
  } catch (e) {
    throw new FileError('corrupt', `zlib: ${String(e)}`);
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  if (off < expected) throw new FileError('corrupt', `zlib: ${off} of ${expected} bytes`);
  return out;
}
