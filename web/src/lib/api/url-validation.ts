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
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { reachable: false };
    const data = (await res.json()) as { title?: string; author_name?: string };
    return { reachable: true, title: data.title, channelName: data.author_name };
  } catch {
    return { reachable: false };
  }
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
