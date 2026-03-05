import { describe, it, expect } from 'vitest';
import {
  getMinimumWindow,
  isObservationWindowMet,
  getWindowStatus,
} from '../observation-windows';

describe('getMinimumWindow', () => {
  it('returns 72 hours for cold_email', () => {
    expect(getMinimumWindow('cold_email')).toBe(72 * 60 * 60 * 1000);
  });

  it('returns 7 days for landing_page_paid', () => {
    expect(getMinimumWindow('landing_page_paid')).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('returns 3 days for unknown channel type (default)', () => {
    expect(getMinimumWindow('unknown_channel')).toBe(3 * 24 * 60 * 60 * 1000);
  });
});

describe('isObservationWindowMet', () => {
  it('returns false when not enough time has passed', () => {
    const completed = new Date('2026-03-01T00:00:00Z');
    const now = new Date('2026-03-02T00:00:00Z'); // 24 hours later, cold_email needs 72
    expect(isObservationWindowMet('cold_email', completed, now)).toBe(false);
  });

  it('returns true when enough time has passed', () => {
    const completed = new Date('2026-03-01T00:00:00Z');
    const now = new Date('2026-03-04T00:00:00Z'); // 72 hours later
    expect(isObservationWindowMet('cold_email', completed, now)).toBe(true);
  });

  it('returns true for default channel after 3 days', () => {
    const completed = new Date('2026-03-01T00:00:00Z');
    const now = new Date('2026-03-04T00:00:00Z'); // 3 days later
    expect(isObservationWindowMet('some_channel', completed, now)).toBe(true);
  });

  it('returns false for organic_content before 14 days', () => {
    const completed = new Date('2026-03-01T00:00:00Z');
    const now = new Date('2026-03-10T00:00:00Z'); // 9 days
    expect(isObservationWindowMet('organic_content', completed, now)).toBe(false);
  });
});

describe('getWindowStatus', () => {
  it('returns correct remaining time when window not met', () => {
    const completed = new Date('2026-03-01T00:00:00Z');
    const now = new Date('2026-03-02T00:00:00Z'); // 24h elapsed, cold_email needs 72h

    const status = getWindowStatus('cold_email', completed, now);

    expect(status.met).toBe(false);
    expect(status.elapsedMs).toBe(24 * 60 * 60 * 1000);
    expect(status.requiredMs).toBe(72 * 60 * 60 * 1000);
    expect(status.remainingMs).toBe(48 * 60 * 60 * 1000);
  });

  it('returns zero remaining time when window is met', () => {
    const completed = new Date('2026-03-01T00:00:00Z');
    const now = new Date('2026-03-05T00:00:00Z'); // 4 days elapsed, cold_email needs 72h

    const status = getWindowStatus('cold_email', completed, now);

    expect(status.met).toBe(true);
    expect(status.remainingMs).toBe(0);
    expect(status.elapsedMs).toBe(4 * 24 * 60 * 60 * 1000);
  });
});
