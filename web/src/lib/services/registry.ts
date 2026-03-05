import { YouTubeDataService } from './youtube-data';
import { BraveSearchService } from './brave-search';
import { WebflowService } from './webflow';
import { InstantlyService } from './instantly';
import { StripeService } from './stripe-service';
import { MetaAdsService } from './meta-ads';
import { GoogleAdsService } from './google-ads';
import { PostHogService } from './posthog';
import type { ServiceAdapter } from './adapter';

const services: Record<string, ServiceAdapter> = {
  youtube: new YouTubeDataService(),
  brave: new BraveSearchService(),
  webflow: new WebflowService(),
  instantly: new InstantlyService(),
  stripe: new StripeService(),
  meta_ads: new MetaAdsService(),
  google_ads: new GoogleAdsService(),
  posthog: new PostHogService(),
};

export function getService(name: string): ServiceAdapter | undefined {
  return services[name];
}

export function getConfiguredServices(): ServiceAdapter[] {
  return Object.values(services).filter((s) => s.isConfigured());
}

export function getAllServices(): Record<
  string,
  { name: string; configured: boolean }
> {
  return Object.fromEntries(
    Object.entries(services).map(([key, s]) => [
      key,
      { name: s.name, configured: s.isConfigured() },
    ]),
  );
}
