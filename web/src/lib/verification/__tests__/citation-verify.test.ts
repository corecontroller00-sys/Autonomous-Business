import { describe, it, expect } from 'vitest';
import {
  parseTranscript,
  timestampToSeconds,
  normalizeText,
  similarity,
  matchQuote,
  VERIFY_THRESHOLD,
} from '../citation-verify';

const SRT_FIXTURE = `1
00:00:01,000 --> 00:00:04,500
Welcome back to the channel, today we're building

2
00:00:04,500 --> 00:00:09,000
a consumer AI app from scratch using influencer marketing

3
00:00:09,000 --> 00:00:14,000
Our special sauce was spending the majority of our budget on influencers

4
00:05:30,000 --> 00:05:36,000
We tightened our free limits and revenue doubled overnight

5
00:05:36,000 --> 00:05:41,000
That single pricing change was worth more than any feature we shipped
`;

describe('timestampToSeconds', () => {
  it('parses SRT timestamps', () => {
    expect(timestampToSeconds('00:05:30,000')).toBe(330);
  });
  it('parses MM:SS (extraction citation format)', () => {
    expect(timestampToSeconds('05:30')).toBe(330);
  });
  it('parses HH:MM:SS', () => {
    expect(timestampToSeconds('01:02:03')).toBe(3723);
  });
  it('returns null for garbage', () => {
    expect(timestampToSeconds('not a time')).toBeNull();
    expect(timestampToSeconds('')).toBeNull();
  });
});

describe('parseTranscript', () => {
  it('parses SRT blocks with timing', () => {
    const segs = parseTranscript(SRT_FIXTURE, 'srt');
    expect(segs).toHaveLength(5);
    expect(segs[3].startSec).toBe(330);
    expect(segs[3].text).toContain('tightened our free limits');
  });

  it('falls back to one untimed segment for plain text', () => {
    const segs = parseTranscript('just plain prose with no timing', 'plain');
    expect(segs).toHaveLength(1);
    expect(segs[0].startSec).toBe(0);
  });
});

describe('normalizeText / similarity', () => {
  it('normalization strips punctuation and case', () => {
    expect(normalizeText('We TIGHTENED, our "free" limits!')).toBe(
      'we tightened our free limits',
    );
  });

  it('identical strings score 1', () => {
    expect(similarity('tightened our free limits', 'tightened our free limits')).toBe(1);
  });

  it('substring containment scores 1', () => {
    expect(
      similarity(
        'tightened our free limits',
        'We tightened our free limits and revenue doubled overnight',
      ),
    ).toBe(1);
  });

  it('unrelated strings score low', () => {
    expect(similarity('pricing strategy for apps', 'the weather in Paris is lovely')).toBeLessThan(
      0.3,
    );
  });
});

describe('matchQuote', () => {
  const segments = parseTranscript(SRT_FIXTURE, 'srt');

  it('verifies an exact quote at the right timestamp', () => {
    const m = matchQuote(segments, 'We tightened our free limits', 330);
    expect(m.score).toBeGreaterThanOrEqual(VERIFY_THRESHOLD);
    expect(m.withinWindow).toBe(true);
  });

  it('verifies a lightly paraphrased quote (punctuation/case drift)', () => {
    const m = matchQuote(segments, 'we tightened our FREE limits, and revenue doubled', 330);
    expect(m.score).toBeGreaterThanOrEqual(VERIFY_THRESHOLD);
  });

  it('finds a real quote even with a wrong claimed timestamp (global fallback)', () => {
    const m = matchQuote(segments, 'We tightened our free limits', 5);
    expect(m.score).toBeGreaterThanOrEqual(VERIFY_THRESHOLD);
    expect(m.withinWindow).toBe(false);
  });

  it('rejects a fabricated quote', () => {
    const m = matchQuote(
      segments,
      'we scaled to ten million dollars using cold email outreach',
      330,
    );
    expect(m.score).toBeLessThan(VERIFY_THRESHOLD);
  });

  it('matches quotes spanning segment boundaries', () => {
    const m = matchQuote(
      segments,
      "today we're building a consumer AI app from scratch",
      2,
    );
    expect(m.score).toBeGreaterThanOrEqual(VERIFY_THRESHOLD);
    expect(m.withinWindow).toBe(true);
  });

  it('handles empty quote and empty transcript', () => {
    expect(matchQuote(segments, '', 10).score).toBe(0);
    expect(matchQuote([], 'anything', 10).score).toBe(0);
  });
});
