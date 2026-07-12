import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ServiceNotConfiguredError,
  requireConfigured,
  type ServiceAdapter,
} from '../adapter';
import { getService, getConfiguredServices, getAllServices } from '../registry';

// ---------------------------------------------------------------------------
// ServiceNotConfiguredError
// ---------------------------------------------------------------------------

describe('ServiceNotConfiguredError', () => {
  it('has the correct error name', () => {
    const err = new ServiceNotConfiguredError('TestService');
    expect(err.name).toBe('ServiceNotConfiguredError');
  });

  it('includes the service name in the message', () => {
    const err = new ServiceNotConfiguredError('Stripe');
    expect(err.message).toContain('Stripe');
    expect(err.message).toContain('not configured');
  });

  it('is an instance of Error', () => {
    const err = new ServiceNotConfiguredError('x');
    expect(err).toBeInstanceOf(Error);
  });
});

// ---------------------------------------------------------------------------
// requireConfigured
// ---------------------------------------------------------------------------

describe('requireConfigured', () => {
  it('throws ServiceNotConfiguredError when isConfigured returns false', () => {
    const adapter: ServiceAdapter = {
      name: 'FakeService',
      isConfigured: () => false,
      healthCheck: async () => false,
    };
    expect(() => requireConfigured(adapter)).toThrow(
      ServiceNotConfiguredError,
    );
  });

  it('does not throw when isConfigured returns true', () => {
    const adapter: ServiceAdapter = {
      name: 'FakeService',
      isConfigured: () => true,
      healthCheck: async () => true,
    };
    expect(() => requireConfigured(adapter)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Service Registry
// ---------------------------------------------------------------------------

describe('Service Registry', () => {
  it('returns all 8 services from getAllServices', () => {
    const all = getAllServices();
    const keys = Object.keys(all);
    expect(keys).toContain('youtube');
    expect(keys).toContain('brave');
    expect(keys).toContain('webflow');
    expect(keys).toContain('instantly');
    expect(keys).toContain('stripe');
    expect(keys).toContain('meta_ads');
    expect(keys).toContain('google_ads');
    expect(keys).toContain('posthog');
    expect(keys).toHaveLength(8);
  });

  it('each entry in getAllServices has name and configured fields', () => {
    const all = getAllServices();
    for (const [, entry] of Object.entries(all)) {
      expect(entry).toHaveProperty('name');
      expect(entry).toHaveProperty('configured');
      expect(typeof entry.name).toBe('string');
      expect(typeof entry.configured).toBe('boolean');
    }
  });

  it('getService returns undefined for unknown service', () => {
    expect(getService('nonexistent')).toBeUndefined();
  });

  it('getService returns a ServiceAdapter for known keys', () => {
    const yt = getService('youtube');
    expect(yt).toBeDefined();
    expect(yt!.name).toBe('YouTube Data API');
    expect(typeof yt!.isConfigured).toBe('function');
    expect(typeof yt!.healthCheck).toBe('function');
  });

  it('getConfiguredServices returns only services whose env vars are set', () => {
    // With no env vars set, none should be configured
    const configured = getConfiguredServices();
    // All should be unconfigured in test environment (no real API keys)
    expect(configured.length).toBe(0);
  });

  it('services report unconfigured when env vars are missing', () => {
    const all = getAllServices();
    for (const [, entry] of Object.entries(all)) {
      expect(entry.configured).toBe(false);
    }
  });
});
