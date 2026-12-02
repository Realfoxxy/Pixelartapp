import { describe, expect, it } from 'vitest';
import { checkForUpdate, parseVersionJson, reloadUrl, type FetchText } from './updateCheck';

const reply =
  (body: string, ok = true): FetchText =>
  () =>
    Promise.resolve({ ok, text: () => Promise.resolve(body) });

describe('version.json', () => {
  it('accepts only {"version": "<semver>"}', () => {
    expect(parseVersionJson('{"version":"0.2.2"}')).toBe('0.2.2');
    expect(parseVersionJson('{"version":"1.0.0-beta.1"}')).toBe('1.0.0-beta.1');
    for (const bad of [
      'not json',
      '',
      'null',
      '[]',
      '"0.2.2"',
      '{}',
      '{"version":2}',
      '{"version":"<img src=x>"}',
      '{"version":"1.2"}',
      `{"version":"${'1'.repeat(5000)}"}`,
    ]) {
      expect(parseVersionJson(bad)).toBeNull();
    }
  });

  it('compares with the running version', async () => {
    expect(await checkForUpdate('0.2.2', 'v', reply('{"version":"0.2.2"}'))).toEqual({
      kind: 'latest',
    });
    expect(await checkForUpdate('0.2.2', 'v', reply('{"version":"0.2.3"}'))).toEqual({
      kind: 'available',
      version: '0.2.3',
    });
  });

  it('turns invalid JSON, HTTP errors and network failures into an error result', async () => {
    expect(await checkForUpdate('0.2.2', 'v', reply('<html>'))).toEqual({ kind: 'error' });
    expect(await checkForUpdate('0.2.2', 'v', reply('{"version":"0.2.3"}', false))).toEqual({
      kind: 'error',
    });
    const offline: FetchText = () => Promise.reject(new TypeError('Failed to fetch'));
    expect(await checkForUpdate('0.2.2', 'v', offline)).toEqual({ kind: 'error' });
  });

  it('builds a cache-busting reload URL', () => {
    expect(reloadUrl('https://x.github.io/Pixelartapp/?v=0.2.1#a', '0.2.2')).toBe(
      'https://x.github.io/Pixelartapp/?v=0.2.2',
    );
  });
});
