export const GITHUB_REPO_SLUG = 'DevToolsCli/lit-template-dx';
export const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases/latest`;
export const LATEST_RELEASE_VSIX_URL = `https://github.com/${GITHUB_REPO_SLUG}/releases/latest/download/lit-template-dx.vsix`;
export const PAGES_FALLBACK_VSIX_URL = 'https://devtoolscli.github.io/lit-template-dx/lit-template-dx.vsix';

export interface ReleaseUpdateInfo {
  version: string;
  tagName: string;
  vsixUrl: string;
  releaseUrl: string;
  notes: string;
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

/**
 * Compares two semantic version strings (`"0.2.1"` vs `"0.2.0"` or `"v0.2.1"`).
 * Returns `1` if `a > b`, `-1` if `a < b`, or `0` if equal.
 */
export function compareSemver(a: string, b: string): number {
  const [aCore, aPre] = normalizeVersion(a).split('-', 2);
  const [bCore, bPre] = normalizeVersion(b).split('-', 2);

  const aParts = aCore.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const bParts = bCore.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(aParts.length, bParts.length, 3);

  for (let i = 0; i < len; i++) {
    const av = aParts[i] ?? 0;
    const bv = bParts[i] ?? 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }

  // Stable version > pre-release of the same core version
  if (!aPre && bPre) return 1;
  if (aPre && !bPre) return -1;
  if (aPre && bPre) {
    if (aPre > bPre) return 1;
    if (aPre < bPre) return -1;
  }
  return 0;
}

/**
 * Parses a GitHub Releases API `/releases/latest` JSON payload into normalized release info.
 */
export function parseLatestReleasePayload(payload: unknown): ReleaseUpdateInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as {
    tag_name?: unknown;
    html_url?: unknown;
    body?: unknown;
    assets?: unknown;
  };

  if (typeof obj.tag_name !== 'string' || !obj.tag_name.trim()) return null;
  const tagName = obj.tag_name.trim();
  const version = normalizeVersion(tagName);
  if (!/^\d+\.\d+\.\d+/.test(version)) return null;

  let vsixUrl = LATEST_RELEASE_VSIX_URL;
  if (Array.isArray(obj.assets)) {
    const vsixAsset = obj.assets.find(
      (a): a is { name: string; browser_download_url: string } =>
        Boolean(
          a &&
            typeof a === 'object' &&
            typeof (a as { name?: unknown }).name === 'string' &&
            (a as { name: string }).name.endsWith('.vsix') &&
            typeof (a as { browser_download_url?: unknown }).browser_download_url === 'string'
        )
    );
    if (vsixAsset) {
      vsixUrl = vsixAsset.browser_download_url;
    }
  }

  const releaseUrl =
    typeof obj.html_url === 'string' && obj.html_url.trim()
      ? obj.html_url.trim()
      : `https://github.com/${GITHUB_REPO_SLUG}/releases/tag/${tagName}`;

  const notes = typeof obj.body === 'string' ? obj.body : '';

  return { version, tagName, vsixUrl, releaseUrl, notes };
}

/**
 * Validates that a downloaded buffer is a real ZIP/VSIX archive (`PK` magic header + sane size).
 */
export function isValidVsixBuffer(buf: Uint8Array): boolean {
  return buf.length >= 1024 && buf[0] === 0x50 && buf[1] === 0x4b;
}

/**
 * Returns true if enough time has elapsed since the last background update check.
 */
export function shouldRunBackgroundUpdateCheck(
  lastCheckedMs: number | undefined,
  nowMs: number,
  intervalHours = 12
): boolean {
  if (!lastCheckedMs || !Number.isFinite(lastCheckedMs)) return true;
  return nowMs - lastCheckedMs >= intervalHours * 60 * 60 * 1000;
}
