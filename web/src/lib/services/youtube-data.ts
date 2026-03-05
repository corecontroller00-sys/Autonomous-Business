import type { ServiceAdapter } from './adapter';
import { requireConfigured } from './adapter';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';

export class YouTubeDataService implements ServiceAdapter {
  name = 'YouTube Data API';

  isConfigured(): boolean {
    return !!process.env.YOUTUBE_API_KEY;
  }

  async healthCheck(): Promise<boolean> {
    requireConfigured(this);
    try {
      const url = `${YOUTUBE_API_BASE}/search?part=snippet&q=test&maxResults=1&key=${process.env.YOUTUBE_API_KEY}`;
      const res = await fetch(url);
      return res.ok;
    } catch {
      return false;
    }
  }

  async searchVideos(
    query: string,
    maxResults = 10,
  ): Promise<{ items: unknown[] }> {
    requireConfigured(this);
    const params = new URLSearchParams({
      part: 'snippet',
      q: query,
      maxResults: String(maxResults),
      type: 'video',
      key: process.env.YOUTUBE_API_KEY!,
    });
    const res = await fetch(`${YOUTUBE_API_BASE}/search?${params}`);
    if (!res.ok) {
      throw new Error(
        `YouTube search failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }

  async getVideoMetadata(
    videoId: string,
  ): Promise<{ items: unknown[] }> {
    requireConfigured(this);
    const params = new URLSearchParams({
      part: 'snippet,statistics,contentDetails',
      id: videoId,
      key: process.env.YOUTUBE_API_KEY!,
    });
    const res = await fetch(`${YOUTUBE_API_BASE}/videos?${params}`);
    if (!res.ok) {
      throw new Error(
        `YouTube video metadata failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }
}
