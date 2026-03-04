const SUPPORTED_HOSTS = ['www.youtube.com', 'youtube.com', 'youtu.be'];

export function isSupportedUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return SUPPORTED_HOSTS.includes(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Checks source reachability using YouTube's oEmbed endpoint.
 * Returns { reachable: true, title?, channelName? } or { reachable: false }.
 */
export async function checkYouTubeReachability(
  url: string,
): Promise<{ reachable: boolean; title?: string; channelName?: string }> {
  // Try oEmbed first — gives us title + channel for free
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = (await res.json()) as { title?: string; author_name?: string };
      return { reachable: true, title: data.title, channelName: data.author_name };
    }
    // oEmbed returns 401 for age-restricted/embedding-disabled videos,
    // and 404 for truly private/deleted videos. Fall through to page check.
  } catch {
    // Network error on oEmbed — fall through
  }

  // Fallback: check if the video page itself is reachable (200 = exists, even if age-restricted)
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      signal: AbortSignal.timeout(5000),
      redirect: 'follow',
    });
    if (res.ok) return { reachable: true };
  } catch {
    // ignore
  }

  return { reachable: false };
}

export async function checkGenericReachability(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      signal: AbortSignal.timeout(5000),
      redirect: 'follow',
    });
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}
