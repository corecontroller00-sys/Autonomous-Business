import type { ServiceAdapter } from './adapter';
import { requireConfigured } from './adapter';

const WEBFLOW_API_BASE = 'https://api.webflow.com/v2';

export class WebflowService implements ServiceAdapter {
  name = 'Webflow';

  isConfigured(): boolean {
    return !!process.env.WEBFLOW_API_TOKEN && !!process.env.WEBFLOW_SITE_ID;
  }

  async healthCheck(): Promise<boolean> {
    requireConfigured(this);
    try {
      const res = await fetch(`${WEBFLOW_API_BASE}/sites`, {
        headers: {
          Authorization: `Bearer ${process.env.WEBFLOW_API_TOKEN}`,
          'accept-version': '2.0.0',
        },
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async createPage(data: {
    title: string;
    slug: string;
    body: string;
  }): Promise<{ id: string }> {
    requireConfigured(this);
    const siteId = process.env.WEBFLOW_SITE_ID!;
    const res = await fetch(`${WEBFLOW_API_BASE}/sites/${siteId}/pages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.WEBFLOW_API_TOKEN}`,
        'Content-Type': 'application/json',
        'accept-version': '2.0.0',
      },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      throw new Error(
        `Webflow createPage failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }

  async publishPage(pageId: string): Promise<void> {
    requireConfigured(this);
    const siteId = process.env.WEBFLOW_SITE_ID!;
    const res = await fetch(
      `${WEBFLOW_API_BASE}/sites/${siteId}/publish`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WEBFLOW_API_TOKEN}`,
          'Content-Type': 'application/json',
          'accept-version': '2.0.0',
        },
        body: JSON.stringify({ pageIds: [pageId] }),
      },
    );
    if (!res.ok) {
      throw new Error(
        `Webflow publishPage failed: ${res.status} ${await res.text()}`,
      );
    }
  }
}
