import type { ServiceAdapter } from './adapter';
import { requireConfigured } from './adapter';

const META_GRAPH_BASE = 'https://graph.facebook.com/v19.0';

export class MetaAdsService implements ServiceAdapter {
  name = 'Meta Ads';

  isConfigured(): boolean {
    return (
      !!process.env.META_ACCESS_TOKEN && !!process.env.META_AD_ACCOUNT_ID
    );
  }

  private get accountId(): string {
    const raw = process.env.META_AD_ACCOUNT_ID!;
    return raw.startsWith('act_') ? raw : `act_${raw}`;
  }

  async healthCheck(): Promise<boolean> {
    requireConfigured(this);
    try {
      const res = await fetch(
        `${META_GRAPH_BASE}/${this.accountId}?fields=name,account_status&access_token=${process.env.META_ACCESS_TOKEN}`,
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  async createCampaign(data: {
    name: string;
    objective: string;
    daily_budget_cents: number;
    status?: string;
  }): Promise<{ id: string }> {
    requireConfigured(this);
    const params = new URLSearchParams({
      name: data.name,
      objective: data.objective,
      daily_budget: String(data.daily_budget_cents),
      status: data.status ?? 'PAUSED',
      special_ad_categories: '[]',
      access_token: process.env.META_ACCESS_TOKEN!,
    });
    const res = await fetch(
      `${META_GRAPH_BASE}/${this.accountId}/campaigns`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params,
      },
    );
    if (!res.ok) {
      throw new Error(
        `Meta createCampaign failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }

  async getCampaignInsights(
    campaignId: string,
  ): Promise<{ data: unknown[] }> {
    requireConfigured(this);
    const params = new URLSearchParams({
      fields: 'impressions,clicks,spend,cpc,ctr,actions',
      access_token: process.env.META_ACCESS_TOKEN!,
    });
    const res = await fetch(
      `${META_GRAPH_BASE}/${campaignId}/insights?${params}`,
    );
    if (!res.ok) {
      throw new Error(
        `Meta getCampaignInsights failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }
}
