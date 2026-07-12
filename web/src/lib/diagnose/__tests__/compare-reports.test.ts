/**
 * Unit tests for compareReports and decideMonitorFollowup — pure helpers
 * powering the M7 monitoring cadence observe-vs-diagnose decision.
 */

import { describe, it, expect } from 'vitest';
import {
  compareReports,
  decideMonitorFollowup,
  type ComparableMetric,
} from '../regression';

function m(metricName: string, value: number): ComparableMetric {
  return { metricName, value };
}

describe('compareReports', () => {
  it('returns improving when the majority of shared metrics improved >10%', () => {
    const trend = compareReports(
      [m('signups', 120), m('ctr', 5.5), m('revenue', 90)],
      [m('signups', 100), m('ctr', 4.0), m('revenue', 100)],
    );
    // signups +20%, ctr +37.5% improved; revenue -10% is not a worsening (needs >10%)
    expect(trend).toBe('improving');
  });

  it('returns declining when the majority of shared metrics worsened >10%', () => {
    const trend = compareReports(
      [m('signups', 80), m('ctr', 3.0), m('revenue', 105)],
      [m('signups', 100), m('ctr', 4.0), m('revenue', 100)],
    );
    // signups -20%, ctr -25% worsened; revenue +5% flat → 2/3 majority declining
    expect(trend).toBe('declining');
  });

  it('returns flat when changes stay within the ±10% band', () => {
    const trend = compareReports(
      [m('signups', 105), m('ctr', 3.9)],
      [m('signups', 100), m('ctr', 4.0)],
    );
    expect(trend).toBe('flat');
  });

  it('returns flat on an even mixed split (no strict majority)', () => {
    const trend = compareReports(
      [m('signups', 150), m('revenue', 50)],
      [m('signups', 100), m('revenue', 100)],
    );
    // one improved, one worsened → neither is a strict majority of 2
    expect(trend).toBe('flat');
  });

  it('ignores unshared metrics', () => {
    const trend = compareReports(
      [m('signups', 80), m('brand_new_metric', 999)],
      [m('signups', 100), m('old_metric', 1)],
    );
    // only signups is shared and it declined >10%
    expect(trend).toBe('declining');
  });

  it('returns insufficient_data when no metrics are shared', () => {
    expect(compareReports([m('a', 1)], [m('b', 2)])).toBe('insufficient_data');
  });

  it('returns insufficient_data for empty inputs', () => {
    expect(compareReports([], [])).toBe('insufficient_data');
    expect(compareReports([m('a', 1)], [])).toBe('insufficient_data');
  });

  it('skips zero-valued prior metrics (and can end up insufficient)', () => {
    expect(compareReports([m('a', 10)], [m('a', 0)])).toBe('insufficient_data');
  });

  it('treats exactly -10% as not worsened (strict > threshold, matching detectRegression)', () => {
    expect(compareReports([m('a', 90)], [m('a', 100)])).toBe('flat');
  });
});

describe('decideMonitorFollowup', () => {
  const schedule = { diagnosePolicy: 'on_decline_or_final', maxObservations: 10 };

  it('diagnoses when there is no schedule (legacy behavior)', () => {
    expect(
      decideMonitorFollowup({
        schedule: null,
        isFirstReport: false,
        classification: 'partial',
        trend: 'flat',
        observationCount: 3,
      }),
    ).toBe('diagnose');
  });

  it('diagnoses under an always policy', () => {
    expect(
      decideMonitorFollowup({
        schedule: { diagnosePolicy: 'always', maxObservations: 10 },
        isFirstReport: false,
        classification: 'partial',
        trend: 'flat',
        observationCount: 3,
      }),
    ).toBe('diagnose');
  });

  it('diagnoses the first report even under on_decline_or_final', () => {
    expect(
      decideMonitorFollowup({
        schedule,
        isFirstReport: true,
        classification: 'partial',
        trend: 'insufficient_data',
        observationCount: 0,
      }),
    ).toBe('diagnose');
  });

  it('observes a scheduled non-decisive report', () => {
    expect(
      decideMonitorFollowup({
        schedule,
        isFirstReport: false,
        classification: 'partial',
        trend: 'flat',
        observationCount: 3,
      }),
    ).toBe('observe');
  });

  it('diagnoses on decisive classification working', () => {
    expect(
      decideMonitorFollowup({
        schedule,
        isFirstReport: false,
        classification: 'working',
        trend: 'flat',
        observationCount: 3,
      }),
    ).toBe('diagnose');
  });

  it('diagnoses on decisive classification not_working', () => {
    expect(
      decideMonitorFollowup({
        schedule,
        isFirstReport: false,
        classification: 'not_working',
        trend: 'improving',
        observationCount: 3,
      }),
    ).toBe('diagnose');
  });

  it('diagnoses on a declining trend', () => {
    expect(
      decideMonitorFollowup({
        schedule,
        isFirstReport: false,
        classification: 'partial',
        trend: 'declining',
        observationCount: 3,
      }),
    ).toBe('diagnose');
  });

  it('diagnoses when the observation cap is reached', () => {
    expect(
      decideMonitorFollowup({
        schedule,
        isFirstReport: false,
        classification: 'insufficient_data',
        trend: 'insufficient_data',
        observationCount: 10,
      }),
    ).toBe('diagnose');
  });

  it('observes with insufficient_data trend below the cap', () => {
    expect(
      decideMonitorFollowup({
        schedule,
        isFirstReport: false,
        classification: 'insufficient_data',
        trend: 'insufficient_data',
        observationCount: 2,
      }),
    ).toBe('observe');
  });
});
