import type { ServiceAdapter } from './adapter';
import { requireConfigured } from './adapter';

const GOOGLE_ADS_API_BASE = 'https://googleads.googleapis.com/v16';

export class GoogleAdsService implements ServiceAdapter {
  name = 'Google Ads';

  isConfigured(): boolean {
    return (
      !!process.env.GOOGLE_ADS_DEVELOPER_TOKEN &&
      !!process.env.GOOGLE_ADS_CLIENT_ID &&
      !!process.env.GOOGLE_ADS_CLIENT_SECRET &&
      !!process.env.GOOGLE_ADS_REFRESH_TOKEN &&
      !!process.env.GOOGLE_ADS_CUSTOMER_ID
    );
  }

  private async getAccessToken(): Promise<string> {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_ADS_CLIENT_ID!,
        client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET!,
        refresh_token: process.env.GOOGLE_ADS_REFRESH_TOKEN!,
        grant_type: 'refresh_token',
      }),
    });
    if (!res.ok) {
      throw new Error(
        `Google Ads token refresh failed: ${res.status} ${await res.text()}`,
      );
    }
    const data = (await res.json()) as { access_token: string };
    return data.access_token;
  }

  private async headers(): Promise<Record<string, string>> {
    const accessToken = await this.getAccessToken();
    return {
      Authorization: `Bearer ${accessToken}`,
      'developer-token': process.env.GOOGLE_ADS_DEVELOPER_TOKEN!,
      'Content-Type': 'application/json',
    };
  }

  private get customerId(): string {
    return process.env.GOOGLE_ADS_CUSTOMER_ID!.replace(/-/g, '');
  }

  async healthCheck(): Promise<boolean> {
    requireConfigured(this);
    try {
      const hdrs = await this.headers();
      const res = await fetch(
        `${GOOGLE_ADS_API_BASE}/customers/${this.customerId}/googleAds:listAccessibleCustomers`,
        { headers: hdrs },
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  async createCampaign(data: {
    name: string;
    budget_amount_micros: number;
    advertising_channel_type?: string;
  }): Promise<{ resourceName: string }> {
    requireConfigured(this);
    const hdrs = await this.headers();

    // Step 1: Create campaign budget
    const budgetRes = await fetch(
      `${GOOGLE_ADS_API_BASE}/customers/${this.customerId}/campaignBudgets:mutate`,
      {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({
          operations: [
            {
              create: {
                name: `${data.name} Budget`,
                amountMicros: String(data.budget_amount_micros),
                deliveryMethod: 'STANDARD',
              },
            },
          ],
        }),
      },
    );
    if (!budgetRes.ok) {
      throw new Error(
        `Google Ads createBudget failed: ${budgetRes.status} ${await budgetRes.text()}`,
      );
    }
    const budgetData = (await budgetRes.json()) as {
      results: Array<{ resourceName: string }>;
    };
    const budgetResourceName = budgetData.results[0].resourceName;

    // Step 2: Create campaign
    const campaignRes = await fetch(
      `${GOOGLE_ADS_API_BASE}/customers/${this.customerId}/campaigns:mutate`,
      {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({
          operations: [
            {
              create: {
                name: data.name,
                advertisingChannelType:
                  data.advertising_channel_type ?? 'SEARCH',
                status: 'PAUSED',
                campaignBudget: budgetResourceName,
              },
            },
          ],
        }),
      },
    );
    if (!campaignRes.ok) {
      throw new Error(
        `Google Ads createCampaign failed: ${campaignRes.status} ${await campaignRes.text()}`,
      );
    }
    const campaignData = (await campaignRes.json()) as {
      results: Array<{ resourceName: string }>;
    };
    return { resourceName: campaignData.results[0].resourceName };
  }

  async getCampaignMetrics(
    campaignId: string,
  ): Promise<{ rows: unknown[] }> {
    requireConfigured(this);
    const hdrs = await this.headers();
    const res = await fetch(
      `${GOOGLE_ADS_API_BASE}/customers/${this.customerId}/googleAds:searchStream`,
      {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({
          query: `
            SELECT
              campaign.id,
              campaign.name,
              metrics.impressions,
              metrics.clicks,
              metrics.cost_micros,
              metrics.conversions
            FROM campaign
            WHERE campaign.id = ${campaignId}
          `,
        }),
      },
    );
    if (!res.ok) {
      throw new Error(
        `Google Ads getCampaignMetrics failed: ${res.status} ${await res.text()}`,
      );
    }
    const data = (await res.json()) as Array<{ results: unknown[] }>;
    return { rows: data[0]?.results ?? [] };
  }
}
