import { describe, it, expect } from 'vitest';
import { submissionInputSchema, reviewActionSchema } from '../submission';

describe('submissionInputSchema', () => {
  it('accepts a valid YouTube URL', () => {
    const result = submissionInputSchema.safeParse({
      url: 'https://www.youtube.com/watch?v=abc123',
      source: 'human',
    });
    expect(result.success).toBe(true);
  });

  it('defaults source to human', () => {
    const result = submissionInputSchema.safeParse({
      url: 'https://www.youtube.com/watch?v=abc123',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.source).toBe('human');
  });

  it('rejects a non-URL string', () => {
    const result = submissionInputSchema.safeParse({ url: 'not-a-url' });
    expect(result.success).toBe(false);
  });

  it('accepts optional annotations', () => {
    const result = submissionInputSchema.safeParse({
      url: 'https://www.youtube.com/watch?v=abc123',
      annotations: 'Focus on pricing',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.annotations).toBe('Focus on pricing');
  });
});

describe('reviewActionSchema', () => {
  it('accepts approve action', () => {
    const result = reviewActionSchema.safeParse({ action: 'approve' });
    expect(result.success).toBe(true);
  });

  it('accepts reject action with reason', () => {
    const result = reviewActionSchema.safeParse({ action: 'reject', reason: 'Not relevant' });
    expect(result.success).toBe(true);
  });

  it('rejects unknown action', () => {
    const result = reviewActionSchema.safeParse({ action: 'delete' });
    expect(result.success).toBe(false);
  });
});
