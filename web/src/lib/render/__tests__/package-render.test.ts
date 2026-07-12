import { describe, it, expect } from 'vitest';
import { makeFixture } from './fixture';
import { renderPackageFiles, packageSlug } from '../package-renderer';
import { renderOverview } from '../overview';
import { renderSop, sopFileName } from '../sop-template';
import { renderGapsReport } from '../gaps-report';
import { renderPlaybook } from '../playbook-md';
import { padTimestamp, tTag, slugify, verificationBadge, confidenceLabel } from '../util';

// ─── util helpers ─────────────────────────────────────────────────────────────

describe('render/util', () => {
  it('pads MM:SS timestamps to HH:MM:SS', () => {
    expect(padTimestamp('2:14')).toBe('00:02:14');
    expect(padTimestamp('02:20')).toBe('00:02:20');
    expect(padTimestamp('1:23:45')).toBe('01:23:45');
    expect(padTimestamp('00:04:26')).toBe('00:04:26');
  });

  it('returns null for non-clock-shaped timestamps', () => {
    expect(padTimestamp('~2 min')).toBeNull();
    expect(padTimestamp(null)).toBeNull();
    expect(padTimestamp('')).toBeNull();
  });

  it('renders [T=…] tags with ranges', () => {
    expect(tTag('2:14', '2:20')).toBe('[T=00:02:14–00:02:20]');
    expect(tTag('2:30')).toBe('[T=00:02:30]');
    expect(tTag('2:30', '2:30')).toBe('[T=00:02:30]');
    expect(tTag(null)).toBe('');
  });

  it('slugifies titles', () => {
    expect(slugify('Validate a Pain-Driven App Idea with AI!')).toBe(
      'validate-a-pain-driven-app-idea-with-ai',
    );
    expect(slugify('   ')).toBe('untitled');
  });

  it('renders verification badges', () => {
    expect(verificationBadge(true, '0.93')).toBe('✓ verified (0.93)');
    expect(verificationBadge(false, '0.12')).toBe('⚠ UNVERIFIED');
    expect(verificationBadge(null, null)).toBe('');
  });

  it('maps depth score to confidence labels', () => {
    expect(confidenceLabel('0.85')).toBe('High');
    expect(confidenceLabel('0.50')).toBe('Medium');
    expect(confidenceLabel('0.30')).toBe('Low');
  });
});

// ─── package assembly ────────────────────────────────────────────────────────

describe('renderPackageFiles', () => {
  const files = renderPackageFiles(makeFixture());
  const paths = files.map((f) => f.path);

  it('emits overview, one SOP per process, playbook, and gaps report', () => {
    expect(paths).toEqual([
      '00-overview.md',
      'sops/01-validate-a-pain-driven-app-idea-with-ai.md',
      'sops/02-acquire-users-through-influencer-marketing.md',
      '10-playbook.md',
      '20-gaps-and-gatekeeping.md',
    ]);
  });

  it('omits 10-playbook.md when no playbook exists', () => {
    const data = makeFixture();
    data.playbook = null;
    const noPlaybook = renderPackageFiles(data).map((f) => f.path);
    expect(noPlaybook).not.toContain('10-playbook.md');
    expect(noPlaybook).toContain('00-overview.md');
    expect(noPlaybook).toContain('20-gaps-and-gatekeeping.md');
  });

  it('derives the zip slug from the source title', () => {
    expect(packageSlug(makeFixture())).toBe('cal-ai-founder-zach-yadegari');
  });
});

// ─── 00-overview.md ──────────────────────────────────────────────────────────

describe('renderOverview', () => {
  const md = renderOverview(makeFixture());

  it('titles the doc from source_documents.title with a metadata blockquote', () => {
    expect(md).toContain('# Cal AI founder Zach Yadegari');
    expect(md).toContain('> Source URL: https://www.youtube.com/watch?v=OsN_MJopMxc');
    expect(md).toContain('> Channel: Test Channel');
    expect(md).toContain('> Documented: 2026-06-25');
    expect(md).toContain('> Pipeline:');
  });

  it('contains the executive summary and process table', () => {
    expect(md).toContain('## Executive summary');
    expect(md).toContain('A student founder builds and scales');
    expect(md).toContain('## High-level processes');
    expect(md).toContain('| # | Process | Purpose | Confidence | Complete? |');
  });

  it('marks processes with withheld gaps as ⚠ withheld and clean ones ✅', () => {
    // both fixture processes have withheld gaps (g1→P2 blocking, g2→P1 cosmetic)
    expect(md).toContain('⚠ withheld');
    const data = makeFixture();
    data.gaps = data.gaps.filter((g) => g.gapType !== 'withheld');
    const clean = renderOverview(data);
    expect(clean).toContain('✅');
    expect(clean).not.toContain('⚠ withheld');
  });

  it('renders tools and assumptions sections', () => {
    expect(md).toContain('## Tools, systems, or resources mentioned');
    expect(md).toContain('App Store');
    expect(md).toContain('## Assumptions');
    expect(md).toContain('Go all in followed informal qualitative signal');
  });

  it('derives the completeness verdict from withheld gaps', () => {
    expect(md).toContain('## Completeness & gatekeeping');
    expect(md).toContain('**Partially gatekept.**');
    // blocking gap is listed
    expect(md).toContain('The actual influencer-marketing method');

    const data = makeFixture();
    data.gaps = data.gaps.filter((g) => g.gapType !== 'withheld');
    expect(renderOverview(data)).toContain('**Fully documented.**');
  });
});

// ─── sops/NN-<slug>.md ───────────────────────────────────────────────────────

const SOP_SECTIONS = [
  '## Purpose',
  '## Trigger / starting condition',
  '## Required inputs',
  '## Required tools or systems',
  '## Roles and responsibilities',
  '## Step-by-step instructions',
  '## Decision points',
  '## Expected outputs',
  '## Quality checks',
  '## Common mistakes',
  '## Troubleshooting',
  '## Completion criteria',
  '## Related processes',
  '## Notes from the source video',
  '## Withheld or incomplete in the source',
];

describe('renderSop', () => {
  const data = makeFixture();
  const sopCtx = (n: number) => ({
    source: data.source,
    siblingProcesses: data.processes,
    withheldGaps: data.gaps.filter((g) => g.gapType === 'withheld' && g.processNumber === n),
  });
  const sop1 = renderSop(data.processes[0], sopCtx(1));
  const sop2 = renderSop(data.processes[1], sopCtx(2));

  it('emits all 15 Cowork sections in order (rich process)', () => {
    let lastIndex = -1;
    for (const section of SOP_SECTIONS) {
      const idx = sop1.indexOf(section);
      expect(idx, `missing section ${section}`).toBeGreaterThan(lastIndex);
      lastIndex = idx;
    }
  });

  it('emits all 15 sections even for a sparse process', () => {
    for (const section of SOP_SECTIONS) {
      expect(sop2).toContain(section);
    }
    expect(sop2).toContain('None extracted.');
  });

  it('names files sops/NN-<slug>.md', () => {
    expect(sopFileName(data.processes[0])).toBe(
      'sops/01-validate-a-pain-driven-app-idea-with-ai.md',
    );
  });

  it('renders numbered steps with padded [T=] tags and verification badges', () => {
    expect(sop1).toContain(
      '1. Identify a frustration you personally quit a product over. [T=00:02:14–00:02:20] — ✓ verified (0.93)',
    );
    expect(sop1).toContain('2. State the wedge as one sentence. [T=00:02:30] — ⚠ UNVERIFIED');
    // step without citation gets neither tag nor badge
    expect(sop1).toContain('3. Launch it publicly and watch the immediate response.\n');
  });

  it('renders tips and gotchas as sub-bullets', () => {
    expect(sop1).toContain('   - Tip: Name exactly why you quit');
    expect(sop1).toContain('   - Gotcha: Do not use hypothetical problems');
  });

  it('renders the single-Operator roles table', () => {
    expect(sop1).toContain('| Role | Responsibility |');
    expect(sop1).toContain('| Operator |');
  });

  it('renders decision points from decision frameworks', () => {
    expect(sop1).toContain('**Is the response immediately positive?**');
    expect(sop1).toContain('Option: Go all in — best when: signal is clearly positive');
    expect(sop1).toContain('Recommendation: Commit only on a clear positive signal.');
  });

  it('renders the troubleshooting table from mistakes with a fix', () => {
    expect(sop1).toContain('| Symptom | Likely cause | Fix |');
    expect(sop1).toContain('Ship only the friction-removing wedge first');
    // mistake without a fix stays out of the table but in Common mistakes
    expect(sop1).toContain('- Treating an existing-but-tedious solution as good enough');
  });

  it('renders completion criteria as checkboxes', () => {
    expect(sop1).toContain('- [ ] A launched MVP with a clear go/no-go decision');
    expect(sop1).toContain('- [ ] early_response reaches immediately positive');
  });

  it('cross-links sibling processes', () => {
    expect(sop1).toContain('SOP 02: Acquire users through influencer marketing');
    expect(sop1).toContain('`sops/02-acquire-users-through-influencer-marketing.md`');
  });

  it('quotes the source in Notes from the source video', () => {
    expect(sop1).toContain('> "unsustainable for my lifestyle" [T=00:02:14–00:02:20]');
  });

  it('lands withheld gaps for the process in section 15 with evidence', () => {
    const section15 = sop2.slice(sop2.indexOf('## Withheld or incomplete in the source'));
    expect(section15).toContain('The actual influencer-marketing method');
    expect(section15).toContain('(Blocking)');
    expect(section15).toContain('[T=00:04:26]');
    expect(section15).toContain('20-gaps-and-gatekeeping.md');

    // P1's section 15 has its own cosmetic gap, not P2's blocking one
    const section15a = sop1.slice(sop1.indexOf('## Withheld or incomplete in the source'));
    expect(section15a).toContain('The exact validation metric');
    expect(section15a).not.toContain('influencer-marketing method');
  });
});

// ─── 20-gaps-and-gatekeeping.md ──────────────────────────────────────────────

describe('renderGapsReport', () => {
  const md = renderGapsReport(makeFixture());

  it('derives the completeness verdict', () => {
    expect(md).toContain('## Source completeness verdict');
    expect(md).toContain('**Partially gatekept.**');

    const data = makeFixture();
    data.gaps = data.gaps.filter((g) => g.gapType !== 'withheld');
    expect(renderGapsReport(data)).toContain('**Fully documented.**');
  });

  it('renders the withheld register with all 8 columns', () => {
    expect(md).toContain(
      '| ID | Affects | Withheld artifact | Evidence | Type | Impact | Where to look | Recommendation |',
    );
    expect(md).toContain('| G1 | P2 — Acquire users through influencer marketing |');
    expect(md).toContain('verbal-withhold / undemonstrated-claim');
    expect(md).toContain('| Blocking |');
    expect(md).toContain('SEEK ELSEWHERE');
    expect(md).toContain('SAFE TO SKIP');
    // evidence carries the padded timestamp + quote
    expect(md).toContain('[T=00:04:26] "Our special sauce...');
  });

  it('lists open questions and assumptions with Q#/A# ids', () => {
    expect(md).toContain('- Q1 (P1): What signal volume actually justified going all in?');
    expect(md).toContain('- A1 (P2): Influencer spend is performance/affiliate-style');
  });

  it('groups What to do next by recommendation and notes library resolutions', () => {
    const next = md.slice(md.indexOf('## What to do next'));
    expect(next).toContain('**Seek elsewhere:**');
    expect(next).toContain('**Safe to skip:**');
    expect(next.indexOf('**Seek elsewhere:**')).toBeLessThan(next.indexOf('**Safe to skip:**'));
    // g1 is resolved_by_library with an accepted match
    expect(next).toContain('Resolved by the process library: Influencer UA playbook');
  });
});

// ─── 10-playbook.md ──────────────────────────────────────────────────────────

describe('renderPlaybook', () => {
  const data = makeFixture();
  const md = renderPlaybook(data.playbook!, data.source);

  it('renders the latest version header with budget metadata', () => {
    expect(md).toContain('# Playbook — Cal AI founder Zach Yadegari (v2)');
    expect(md).toContain('Status: approved');
    expect(md).toContain('Budget cap: $500.00');
    expect(md).toContain('Time budget: 30 days');
  });

  it('renders the MVT and abandon criteria', () => {
    expect(md).toContain('## Minimum viable test');
    expect(md).toContain('Photo-based tracking converts');
    expect(md).toContain('**Abandon when:**');
    expect(md).toContain('CAC exceeds $50 for 2 consecutive weeks');
  });

  it('renders the steps table with the origin provenance column', () => {
    expect(md).toContain('| # | Action | Origin | Automation |');
    expect(md).toContain('| source_video |');
    expect(md).toContain('| library:Influencer UA playbook |');
    expect(md).toContain('| research |');
  });
});
