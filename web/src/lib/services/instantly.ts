import type { ServiceAdapter } from './adapter';
import { requireConfigured } from './adapter';

const INSTANTLY_API_BASE = 'https://api.instantly.ai/api/v1';

export class InstantlyService implements ServiceAdapter {
  name = 'Instantly';

  isConfigured(): boolean {
    return !!process.env.INSTANTLY_API_KEY;
  }

  async healthCheck(): Promise<boolean> {
    requireConfigured(this);
    try {
      const params = new URLSearchParams({
        api_key: process.env.INSTANTLY_API_KEY!,
        limit: '1',
      });
      const res = await fetch(`${INSTANTLY_API_BASE}/campaign/list?${params}`);
      return res.ok;
    } catch {
      return false;
    }
  }

  async createCampaign(data: {
    name: string;
    schedule?: Record<string, unknown>;
  }): Promise<{ id: string }> {
    requireConfigured(this);
    const res = await fetch(`${INSTANTLY_API_BASE}/campaign/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: process.env.INSTANTLY_API_KEY!,
        ...data,
      }),
    });
    if (!res.ok) {
      throw new Error(
        `Instantly createCampaign failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }

  async addLeads(
    campaignId: string,
    leads: Array<{ email: string; first_name?: string; last_name?: string }>,
  ): Promise<void> {
    requireConfigured(this);
    const res = await fetch(`${INSTANTLY_API_BASE}/lead/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: process.env.INSTANTLY_API_KEY!,
        campaign_id: campaignId,
        leads,
      }),
    });
    if (!res.ok) {
      throw new Error(
        `Instantly addLeads failed: ${res.status} ${await res.text()}`,
      );
    }
  }

  async getCampaignMetrics(
    campaignId: string,
  ): Promise<Record<string, unknown>> {
    requireConfigured(this);
    const params = new URLSearchParams({
      api_key: process.env.INSTANTLY_API_KEY!,
      campaign_id: campaignId,
    });
    const res = await fetch(
      `${INSTANTLY_API_BASE}/analytics/campaign/summary?${params}`,
    );
    if (!res.ok) {
      throw new Error(
        `Instantly getCampaignMetrics failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }
}
