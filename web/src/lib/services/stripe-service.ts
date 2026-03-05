import type { ServiceAdapter } from './adapter';
import { requireConfigured } from './adapter';

const STRIPE_API_BASE = 'https://api.stripe.com/v1';

export class StripeService implements ServiceAdapter {
  name = 'Stripe';

  isConfigured(): boolean {
    return !!process.env.STRIPE_SECRET_KEY;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    };
  }

  async healthCheck(): Promise<boolean> {
    requireConfigured(this);
    try {
      const res = await fetch(
        `${STRIPE_API_BASE}/payment_links?limit=1`,
        { headers: this.headers() },
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  async createPaymentLink(data: {
    line_items: Array<{ price: string; quantity: number }>;
  }): Promise<{ id: string; url: string }> {
    requireConfigured(this);
    const body = new URLSearchParams();
    data.line_items.forEach((item, i) => {
      body.append(`line_items[${i}][price]`, item.price);
      body.append(`line_items[${i}][quantity]`, String(item.quantity));
    });
    const res = await fetch(`${STRIPE_API_BASE}/payment_links`, {
      method: 'POST',
      headers: this.headers(),
      body,
    });
    if (!res.ok) {
      throw new Error(
        `Stripe createPaymentLink failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }

  async getPaymentLink(id: string): Promise<{ id: string; url: string; active: boolean }> {
    requireConfigured(this);
    const res = await fetch(`${STRIPE_API_BASE}/payment_links/${id}`, {
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(
        `Stripe getPaymentLink failed: ${res.status} ${await res.text()}`,
      );
    }
    return res.json();
  }

  async getRevenue(
    since: Date,
  ): Promise<{ totalAmountCents: number; count: number }> {
    requireConfigured(this);
    const params = new URLSearchParams({
      'created[gte]': String(Math.floor(since.getTime() / 1000)),
      limit: '100',
    });
    const res = await fetch(
      `${STRIPE_API_BASE}/charges?${params}`,
      { headers: this.headers() },
    );
    if (!res.ok) {
      throw new Error(
        `Stripe getRevenue failed: ${res.status} ${await res.text()}`,
      );
    }
    const data = await res.json() as {
      data: Array<{ amount: number; status: string }>;
    };
    const succeeded = data.data.filter(
      (c: { status: string }) => c.status === 'succeeded',
    );
    return {
      totalAmountCents: succeeded.reduce(
        (sum: number, c: { amount: number }) => sum + c.amount,
        0,
      ),
      count: succeeded.length,
    };
  }
}
