/**
 * Manual "Check for updates" (until the Phase 9 service worker exists): the build emits
 * version.json next to index.html; we fetch it same-origin, bypassing the HTTP cache.
 */

export type UpdateCheckResult =
  { kind: 'latest' } | { kind: 'available'; version: string } | { kind: 'error' };

const VERSION_RE = /^\d{1,9}\.\d{1,9}\.\d{1,9}(?:[-+][0-9A-Za-z.-]{1,40})?$/;

/** Returns the version from a version.json body, or null if the shape is wrong. */
export function parseVersionJson(text: string): string | null {
  if (text.length > 4096) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const v = (raw as { version?: unknown }).version;
  return typeof v === 'string' && VERSION_RE.test(v) ? v : null;
}

export function compareWithCurrent(remote: string, current: string): UpdateCheckResult {
  return remote === current ? { kind: 'latest' } : { kind: 'available', version: remote };
}

export type FetchText = (url: string) => Promise<{ ok: boolean; text: () => Promise<string> }>;

/** Never throws: network, HTTP and format errors all become { kind: 'error' }. */
export async function checkForUpdate(
  current: string,
  url: string,
  fetchText: FetchText,
): Promise<UpdateCheckResult> {
  try {
    const res = await fetchText(url);
    if (!res.ok) return { kind: 'error' };
    const remote = parseVersionJson(await res.text());
    return remote === null ? { kind: 'error' } : compareWithCurrent(remote, current);
  } catch {
    return { kind: 'error' };
  }
}

/** Browser defaults: same-origin version.json next to index.html, no HTTP cache. */
export const VERSION_URL = `${import.meta.env.BASE_URL}version.json`;
export const browserFetchText: FetchText = (url) =>
  fetch(url, { cache: 'no-store', credentials: 'same-origin', redirect: 'error' });

/** Reload URL that bypasses the cached index.html (GitHub Pages caches it ~10 min). */
export function reloadUrl(href: string, version: string): string {
  const u = new URL(href);
  u.searchParams.set('v', version);
  u.hash = '';
  return u.toString();
}
