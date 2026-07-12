import type { ServiceAdapter } from './adapter';
import { requireConfigured } from './adapter';

const BRAVE_API_BASE = 'https://api.search.brave.com/res/v1';

export class BraveSearchService implements ServiceAdapter {
  name = 'Brave Search API';

  isConfigured(): boolean {
    return !!process.env.BRAVE_API_KEY;
  }

  async healthCheck(): Promise<boolean> {
    requireConfigured(this);
    try {
      const res = await fetch(
        `${BRAVE_API_BASE}/web/search?q=test&count=1`,
        {
          headers: {
            'X-Subscription-Token': process.env.BRAVE_API_KEY!,
            Accept: 'application/json',
          },
        },
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  async search(
    query: string,
    count = 10,
  ): Promise<{ web: { results: unknown[] } }> {
    requireConfigured(this);
    const params = new URLSearchParams({
      q: query,
      count: String(count),
    });
    const res = await fetch(`${BRAVE_API_BASE}/web/search?${params}`, {
      headers: {
        'X-Subscription-Token': process.env.BRAVE_API_KEY!,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(
        `Brave search failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }
}
