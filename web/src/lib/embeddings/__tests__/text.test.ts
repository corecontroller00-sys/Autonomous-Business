import { describe, it, expect } from 'vitest';
import { libraryProcessEmbedText, gapEmbedText, EMBED_TEXT_VERSION } from '../text';

describe('EMBED_TEXT_VERSION', () => {
  it('is v1', () => {
    expect(EMBED_TEXT_VERSION).toBe('EMBED_TEXT_V1');
  });
});

describe('libraryProcessEmbedText', () => {
  it('builds the exact expected format', () => {
    const text = libraryProcessEmbedText({
      name: 'Cold Email Outreach System',
      businessFunction: 'customer_acquisition',
      category: 'outreach',
      goal: 'Book 10 sales calls per week',
      expectedOutcome: '10 booked calls weekly',
      stepTitles: ['Build lead list', 'Write sequences', 'Send and track'],
    });

    expect(text).toBe(
      'Cold Email Outreach System\n' +
        'Function: customer_acquisition / outreach\n' +
        'Goal: Book 10 sales calls per week\n' +
        'Outcome: 10 booked calls weekly\n' +
        'Steps: Build lead list; Write sequences; Send and track',
    );
  });

  it('omits the outcome line when expectedOutcome is null/undefined', () => {
    const text = libraryProcessEmbedText({
      name: 'X',
      businessFunction: 'other',
      category: 'other',
      goal: 'G',
      expectedOutcome: null,
      stepTitles: ['A'],
    });
    expect(text).toBe('X\nFunction: other / other\nGoal: G\nSteps: A');
    expect(text).not.toContain('Outcome:');
  });

  it('omits the steps line when there are no step titles', () => {
    const text = libraryProcessEmbedText({
      name: 'X',
      businessFunction: 'other',
      category: 'other',
      goal: 'G',
      stepTitles: [],
    });
    expect(text).toBe('X\nFunction: other / other\nGoal: G');
  });

  it('truncates to 1500 characters', () => {
    const longTitles = Array.from({ length: 200 }, (_, i) => `Step title number ${i}`);
    const text = libraryProcessEmbedText({
      name: 'N'.repeat(100),
      businessFunction: 'customer_acquisition',
      category: 'outreach',
      goal: 'G'.repeat(500),
      expectedOutcome: 'O'.repeat(500),
      stepTitles: longTitles,
    });
    expect(text.length).toBe(1500);
  });
});

describe('gapEmbedText', () => {
  it('builds the exact expected format', () => {
    const text = gapEmbedText({
      description: 'No pricing details given',
      stage: 'pricing',
      processName: 'SaaS Launch Playbook',
      processGoal: 'Launch a micro-SaaS to first revenue',
      processCategory: 'pricing',
    });

    expect(text).toBe(
      'Missing capability: No pricing details given\n' +
        'Stage: pricing\n' +
        'Business context: SaaS Launch Playbook — Launch a micro-SaaS to first revenue (pricing)',
    );
  });
});
