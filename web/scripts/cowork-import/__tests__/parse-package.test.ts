import { describe, it, expect } from 'vitest';
import * as path from 'path';
import {
  parsePackage,
  confidenceToScore,
  mapWithheldType,
  mapWithheldTypes,
  mapImpact,
  impactToSeverity,
  mapRecommendation,
  recommendationToResearchability,
  classifyCategory,
  deriveStepTitle,
  stripTimestampTags,
  parseSpan,
  parseProcessRefs,
  extractVideoId,
  truncate500,
  STEP_CATEGORY_IDS,
} from '../parse-package';

const FIXTURE = path.join(__dirname, 'fixtures', 'cal-ai');

describe('parsePackage (Cal AI fixture)', () => {
  const pkg = parsePackage(FIXTURE);

  it('parses manifest source metadata', () => {
    expect(pkg.slug).toBe('cal-ai');
    expect(pkg.manifest.url).toBe('https://www.youtube.com/watch?v=OsN_MJopMxc');
    expect(pkg.manifest.title).toBe('Cal AI founder Zach Yadegari (founder profile / interview)');
    expect(pkg.manifest.channel).toBe('YouTube (publisher caption track)');
    expect(pkg.manifest.duration).toBe('00:09:11');
  });

  it('reads the transcript', () => {
    expect(pkg.transcript).toContain('Zach Yadegari');
    expect(pkg.transcript).not.toContain('-->'); // plain timestamped lines, not srt
  });

  it('parses 5 processes with names and confidences', () => {
    expect(pkg.processes).toHaveLength(5);
    expect(pkg.processes.map((p) => [p.number, p.name, p.confidence])).toEqual([
      [1, 'Validate a pain-driven app idea with AI', 'High'],
      [2, 'Run a focused build-and-team sprint', 'Medium'],
      [3, 'Acquire users through influencer marketing', 'Low'],
      [4, "Manage cash flow against Apple's payout lag", 'High'],
      [5, 'Operate as a student-founder (prioritization & focus)', 'Medium'],
    ]);
  });

  it('parses process spans and justifications', () => {
    const p1 = pkg.processes[0];
    expect(p1.spanStart).toBe('00:01:51');
    expect(p1.spanEnd).toBe('00:02:45');
    expect(p1.purpose).toContain('personal, repeated frustration');
    expect(p1.justification).toContain('Full narrative arc present');
  });

  it('attaches an SOP to every process', () => {
    for (const p of pkg.processes) {
      expect(p.sop, `P${p.number} should have an SOP`).toBeDefined();
    }
  });

  it('parses SOP 01 steps with timestamps', () => {
    const sop = pkg.processes[0].sop!;
    expect(sop.steps).toHaveLength(7);
    const s1 = sop.steps[0];
    expect(s1.stepNumber).toBe(1);
    expect(s1.instruction).toContain('Identify a frustration you personally quit a product over');
    expect(s1.instruction).not.toContain('[T=');
    expect(s1.timestampStart).toBe('00:02:14');
    expect(s1.timestampEnd).toBe('00:02:20');
    // last step: "Decide: on a clear positive signal, commit fully" [T=00:02:44–00:02:45]
    const s7 = sop.steps[6];
    expect(s7.stepNumber).toBe(7);
    expect(s7.timestampStart).toBe('00:02:44');
    expect(s7.timestampEnd).toBe('00:02:45');
  });

  it('parses SOP 01 goal, prerequisites, and expected outcome', () => {
    const sop = pkg.processes[0].sop!;
    expect(sop.goal).toContain('repeated personal frustration');
    expect(sop.prerequisites.length).toBe(3);
    expect(sop.prerequisites[0]).toContain('personally-felt problem');
    expect(sop.prerequisites[0]).not.toContain('[T=');
    expect(sop.expectedOutcome).toContain('launched MVP');
  });

  it('parses SOP troubleshooting table into mistake/consequence/fix', () => {
    const sop = pkg.processes[0].sop!;
    expect(sop.troubleshooting).toHaveLength(2);
    expect(sop.troubleshooting[0]).toEqual({
      mistake: 'No early reaction at launch',
      consequence: "Wedge isn't sharp / problem not widely shared",
      fix: 'Re-test the one-sentence wedge against more users before building more',
    });
    expect(sop.commonMistakes.length).toBeGreaterThanOrEqual(2);
  });

  it('parses SOP decision points', () => {
    const sop = pkg.processes[0].sop!;
    expect(sop.decisionPoints).toHaveLength(1);
    expect(sop.decisionPoints[0].name).toBe('Is the response immediately positive?');
    expect(sop.decisionPoints[0].description).toContain('commit and move to SOP 02');
  });

  it('parses the withheld register from 20-gaps-and-gatekeeping.md with exact enums', () => {
    expect(pkg.withheld).toHaveLength(4);

    const g1 = pkg.withheld.find((w) => w.id === 'G1')!;
    expect(g1.affects).toEqual([3]);
    expect(g1.artifact).toContain('The actual method');
    expect(g1.types).toEqual(['verbal_withhold', 'undemonstrated_claim']);
    expect(g1.impact).toBe('blocking');
    expect(g1.recommendation).toBe('seek_elsewhere');
    expect(g1.evidenceTimestamp).toBe('00:04:26');
    expect(g1.evidenceQuote).toContain('Our special sauce');
    expect(g1.evidenceQuote).not.toContain('[T=');
    expect(g1.whereToLook).toContain('UA practitioners');

    const g2 = pkg.withheld.find((w) => w.id === 'G2')!;
    expect(g2.affects).toEqual([2]);
    expect(g2.types).toEqual(['undemonstrated_claim']);
    expect(g2.impact).toBe('degraded');
    expect(g2.recommendation).toBe('treat_as_incomplete');

    const g4 = pkg.withheld.find((w) => w.id === 'G4')!;
    expect(g4.affects).toEqual([1]);
    expect(g4.impact).toBe('cosmetic');
    expect(g4.recommendation).toBe('safe_to_skip');
  });

  it('parses assumptions with process tags and timestamps', () => {
    expect(pkg.assumptions).toHaveLength(4);
    const a1 = pkg.assumptions[0];
    expect(a1.id).toBe('A1');
    expect(a1.processNumbers).toEqual([1]);
    expect(a1.text).toContain('manual calorie tracker');
    expect(a1.timestamp).toBe('00:02:14');
    const a3 = pkg.assumptions[2];
    expect(a3.processNumbers).toEqual([2]);
  });

  it('parses open questions with process tags', () => {
    expect(pkg.openQuestions).toHaveLength(5);
    const q3 = pkg.openQuestions.find((q) => q.id === 'Q3')!;
    expect(q3.processNumbers).toEqual([3]);
    expect(q3.text).toContain('influencer-marketing playbook');
  });

  it('classifies every process into a valid step category', () => {
    for (const p of pkg.processes) {
      expect(STEP_CATEGORY_IDS).toContain(classifyCategory(p.name, p.purpose));
    }
  });

  it('throws when manifest.md or process-map.md is missing', () => {
    expect(() => parsePackage(path.join(__dirname, 'fixtures', 'nope'))).toThrow(/manifest\.md missing/);
  });
});

describe('mapping helpers', () => {
  it('confidenceToScore', () => {
    expect(confidenceToScore('High')).toBe(0.9);
    expect(confidenceToScore('Medium')).toBe(0.6);
    expect(confidenceToScore('Low')).toBe(0.3);
  });

  it('mapWithheldType covers observed variants', () => {
    expect(mapWithheldType('verbal-withhold')).toBe('verbal_withhold');
    expect(mapWithheldType('verbal-withhold (proprietary)')).toBe('verbal_withhold');
    expect(mapWithheldType('visual-redaction')).toBe('visual_redaction');
    expect(mapWithheldType('visual-edit')).toBe('visual_redaction');
    expect(mapWithheldType('undemonstrated-claim')).toBe('undemonstrated_claim');
    expect(mapWithheldType('pointer-to-paid')).toBe('pointer_to_paid');
    expect(mapWithheldType('pointer-to-paid (free opt-in)')).toBe('pointer_to_paid');
    expect(mapWithheldType('pointer-to-community')).toBe('pointer_to_paid');
    expect(mapWithheldType('pointer-to-external')).toBe('pointer_to_paid');
    expect(mapWithheldType('pointer-to-prior')).toBe('pointer_to_paid');
    expect(mapWithheldType('mystery')).toBeNull();
  });

  it('mapWithheldTypes splits combos and dedupes', () => {
    expect(mapWithheldTypes('verbal-withhold / undemonstrated-claim')).toEqual([
      'verbal_withhold',
      'undemonstrated_claim',
    ]);
    expect(mapWithheldTypes('pointer-to-paid / undemonstrated-claim')).toEqual([
      'pointer_to_paid',
      'undemonstrated_claim',
    ]);
    expect(mapWithheldTypes('verbal-withhold / verbal-withhold')).toEqual(['verbal_withhold']);
    expect(mapWithheldTypes('')).toEqual([]);
  });

  it('mapImpact + impactToSeverity', () => {
    expect(mapImpact('Blocking')).toBe('blocking');
    expect(mapImpact('**Blocking**')).toBe('blocking');
    expect(mapImpact('Degraded (Blocking for Windows/Linux users)')).toBe('degraded');
    expect(mapImpact('Cosmetic')).toBe('cosmetic');
    expect(mapImpact('???')).toBeNull();
    expect(impactToSeverity('blocking')).toBe(5);
    expect(impactToSeverity('degraded')).toBe(3);
    expect(impactToSeverity('cosmetic')).toBe(1);
  });

  it('mapRecommendation + researchability', () => {
    expect(mapRecommendation('SEEK ELSEWHERE')).toBe('seek_elsewhere');
    expect(mapRecommendation('SEEK ELSEWHERE — use the linked guide')).toBe('seek_elsewhere');
    expect(mapRecommendation('TREAT AS INCOMPLETE — recreate from SOP 02 steps')).toBe('treat_as_incomplete');
    expect(mapRecommendation('SAFE TO SKIP for building; verify if used in a pitch')).toBe('safe_to_skip');
    expect(mapRecommendation('unknown')).toBeNull();
    expect(recommendationToResearchability('seek_elsewhere')).toBe('high');
    expect(recommendationToResearchability('treat_as_incomplete')).toBe('medium');
    expect(recommendationToResearchability('safe_to_skip')).toBe('low');
  });

  it('classifyCategory returns valid ids and falls back to other', () => {
    expect(classifyCategory('Optimize freemium limits & paywall', 'raise paid conversion')).toBe('pricing');
    expect(classifyCategory('Keyword & market research', 'validate demand')).toBe('market_research');
    expect(classifyCategory('zzz', 'qqq')).toBe('other');
    expect(STEP_CATEGORY_IDS).toContain(classifyCategory('Acquire users through influencer marketing', ''));
  });
});

describe('text utilities', () => {
  it('deriveStepTitle takes the first clause capped at 80 chars', () => {
    expect(deriveStepTitle('Launch it publicly and watch the immediate response. [T=00:02:36–00:02:39]')).toBe(
      'Launch it publicly and watch the immediate response',
    );
    expect(deriveStepTitle('Read the signal: if the response is positive, treat it as validation.')).toBe(
      'Read the signal',
    );
    expect(deriveStepTitle('State the wedge as one sentence (what if the painful step disappeared)')).toBe(
      'State the wedge as one sentence',
    );
    // '.' inside prices does not split
    expect(deriveStepTitle('Structure tiers e.g. $9.99 base vs $14.99 premium')).toBe(
      'Structure tiers e.g. $9.99 base vs $14.99 premium',
    );
    const long = 'x'.repeat(200);
    expect(deriveStepTitle(long).length).toBeLessThanOrEqual(80);
  });

  it('stripTimestampTags removes [T=…] tags', () => {
    expect(stripTimestampTags('Do the thing [T=00:01:00–00:02:00] now [T=00:03:00]')).toBe('Do the thing now');
  });

  it('parseSpan tolerates en-dash, hyphen, and bare timestamps', () => {
    expect(parseSpan('[T=00:01:51–00:02:45]')).toEqual({ start: '00:01:51', end: '00:02:45' });
    expect(parseSpan('[T=00:01:51-00:02:45]')).toEqual({ start: '00:01:51', end: '00:02:45' });
    expect(parseSpan('00:20:40–00:22:33; 00:33:12–00:36:26')).toEqual({
      start: '00:20:40',
      end: '00:36:26',
    });
    expect(parseSpan('[T=00:02:42]')).toEqual({ start: '00:02:42' });
    expect(parseSpan('no times here')).toEqual({});
  });

  it('parseProcessRefs handles P refs, ranges, Process lists, SOP refs, and "all"', () => {
    expect(parseProcessRefs('P3', 6)).toEqual([3]);
    expect(parseProcessRefs('P1, P4', 6)).toEqual([1, 4]);
    expect(parseProcessRefs('P3–P5 (build)', 8)).toEqual([3, 4, 5]);
    expect(parseProcessRefs('P3-P5', 8)).toEqual([3, 4, 5]);
    expect(parseProcessRefs('Process 5/6', 6)).toEqual([5, 6]);
    expect(parseProcessRefs('Processes 2 and 4', 6)).toEqual([2, 4]);
    expect(parseProcessRefs('SOP 04 (Monetize)', 4)).toEqual([4]);
    expect(parseProcessRefs('affects all processes', 3)).toEqual([1, 2, 3]);
    expect(parseProcessRefs('Headline claim', 6)).toEqual([]);
    expect(parseProcessRefs('P9', 5)).toEqual([]); // out of range
  });

  it('extractVideoId handles v= and youtu.be', () => {
    expect(extractVideoId('https://www.youtube.com/watch?v=OsN_MJopMxc')).toBe('OsN_MJopMxc');
    expect(extractVideoId('https://youtu.be/OsN_MJopMxc')).toBe('OsN_MJopMxc');
    expect(extractVideoId('https://cowork.local/some-slug')).toBeNull();
  });

  it('truncate500 caps at 500 chars', () => {
    expect(truncate500('short')).toBe('short');
    expect(truncate500('y'.repeat(600))).toHaveLength(500);
  });
});
