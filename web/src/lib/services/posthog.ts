import type { ServiceAdapter } from './adapter';
import { requireConfigured } from './adapter';

export class PostHogService implements ServiceAdapter {
  name = 'PostHog';

  isConfigured(): boolean {
    return !!process.env.POSTHOG_API_KEY && !!process.env.POSTHOG_HOST;
  }

  private get baseUrl(): string {
    return process.env.POSTHOG_HOST!.replace(/\/$/, '');
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${process.env.POSTHOG_API_KEY}`,
      'Content-Type': 'application/json',
    };
  }

  async healthCheck(): Promise<boolean> {
    requireConfigured(this);
    try {
      const res = await fetch(`${this.baseUrl}/api/projects/@current`, {
        headers: this.headers(),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async queryEvents(filters: {
    event?: string;
    properties?: Record<string, unknown>;
    after?: string;
    before?: string;
    limit?: number;
  }): Promise<{ results: unknown[] }> {
    requireConfigured(this);
    const res = await fetch(`${this.baseUrl}/api/events`, {
      method: 'GET',
      headers: this.headers(),
    });

    // PostHog events API uses query params; for complex filters use HogQL
    const params = new URLSearchParams();
    if (filters.event) params.set('event', filters.event);
    if (filters.after) params.set('after', filters.after);
    if (filters.before) params.set('before', filters.before);
    if (filters.limit) params.set('limit', String(filters.limit));

    const filteredRes = await fetch(
      `${this.baseUrl}/api/events?${params}`,
      { headers: this.headers() },
    );
    if (!filteredRes.ok) {
      throw new Error(
        `PostHog queryEvents failed: ${filteredRes.status} ${await filteredRes.text()}`,
      );
    }
    return filteredRes.json();
  }

  async getFunnelResults(
    funnelId: string,
  ): Promise<{ results: unknown[] }> {
    requireConfigured(this);
    const res = await fetch(
      `${this.baseUrl}/api/projects/@current/insights/${funnelId}`,
      { headers: this.headers() },
    );
    if (!res.ok) {
      throw new Error(
        `PostHog getFunnelResults failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }
}
