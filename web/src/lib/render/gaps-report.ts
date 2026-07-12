/**
 * 20-gaps-and-gatekeeping.md renderer — the Cowork withheld/gatekept register
 * plus open questions, assumptions, and remediation guidance.
 * Pure: rows in, Markdown out.
 */
import type { PackageGap, SubmissionPackageData } from './types';
import {
  impactLabel,
  mdCell,
  mdTable,
  recommendationLabel,
  tTag,
  withheldTypeLabel,
} from './util';

function affectsLabel(gap: PackageGap, data: SubmissionPackageData): string {
  if (gap.processNumber == null) return '—';
  const proc = data.processes.find((p) => p.processNumber === gap.processNumber);
  return proc ? `P${gap.processNumber} — ${proc.name}` : `P${gap.processNumber}`;
}

function whereToLook(gap: PackageGap): string {
  if (gap.libraryMatchNames.length > 0) {
    return `Process library: ${gap.libraryMatchNames.join('; ')}`;
  }
  switch (gap.researchability) {
    case 'high':
      return 'External research (highly researchable)';
    case 'medium':
      return 'External research / SME';
    case 'low':
      return 'SME or the original creator';
    case 'experiment_only':
      return 'Own experimentation only';
    default:
      return '—';
  }
}

function evidenceCell(gap: PackageGap): string {
  const tag = tTag(gap.evidenceTimestamp);
  const quote = gap.evidenceQuote ? `"${gap.evidenceQuote}"` : '';
  const joined = [tag, quote].filter(Boolean).join(' ');
  return joined || '—';
}

export function renderGapsReport(data: SubmissionPackageData): string {
  const { source, gaps } = data;
  const title = source.title ?? source.url;
  const withheld = gaps.filter((g) => g.gapType === 'withheld');
  const openQuestions = gaps.filter((g) => g.gapType === 'open_question');
  const assumptions = gaps.filter((g) => g.gapType === 'assumption');
  const blocking = withheld.filter((g) => g.impact === 'blocking');

  const lines: string[] = [];
  lines.push(`# Gaps & Gatekeeping — ${title}`);
  lines.push('*What the source has but did not fully give you*');
  lines.push('');
  const based = [source.channelName, source.url].filter(Boolean).join(' — ');
  lines.push(
    `> Based on: ${based}${source.documentedAt ? ` | Documented: ${source.documentedAt}` : ''}`,
  );
  lines.push('> Companion documents: `00-overview.md`, `sops/`' + (data.playbook ? ', `10-playbook.md`' : ''));
  lines.push('');

  // ── Verdict ────────────────────────────────────────────────────────────
  lines.push('## Source completeness verdict');
  if (withheld.length === 0) {
    lines.push('**Fully documented.**');
    lines.push('');
    lines.push(
      'No deliberately withheld or gatekept material was detected. Remaining uncertainty is captured as assumptions and open questions below.',
    );
  } else {
    lines.push('**Partially gatekept.**');
    lines.push('');
    lines.push(
      `${withheld.length} withheld item${withheld.length === 1 ? '' : 's'} detected` +
        (blocking.length > 0
          ? `; ${blocking.length} ${blocking.length === 1 ? 'is' : 'are'} blocking, so the affected process${blocking.length === 1 ? '' : 'es'} cannot be executed from this source alone.`
          : '; none are blocking, so every process remains executable from this source.'),
    );
  }
  lines.push('');

  // ── Register ───────────────────────────────────────────────────────────
  lines.push('## Withheld / gatekept register');
  if (withheld.length > 0) {
    lines.push(
      mdTable(
        ['ID', 'Affects', 'Withheld artifact', 'Evidence', 'Type', 'Impact', 'Where to look', 'Recommendation'],
        withheld.map((g, i) => [
          `G${i + 1}`,
          mdCell(affectsLabel(g, data)),
          mdCell(g.description),
          mdCell(evidenceCell(g)),
          mdCell((g.withheldTypes ?? []).map(withheldTypeLabel).join(' / ')),
          impactLabel(g.impact),
          mdCell(whereToLook(g)),
          recommendationLabel(g.recommendation),
        ]),
      ),
    );
    lines.push('');
    lines.push(
      '*Type key — verbal-withhold: stated as withheld. visual-redaction: hidden/blurred/cut on screen. undemonstrated-claim: result shown, method never demonstrated. pointer-to-paid: directed to a course/community/paywall.*',
    );
    lines.push(
      '*Impact key — Blocking: the SOP cannot be completed without it. Degraded: completable but weaker/slower. Cosmetic: nice-to-have only.*',
    );
  } else {
    lines.push('Empty — nothing was detected as deliberately withheld.');
  }
  lines.push('');

  // ── Open questions ─────────────────────────────────────────────────────
  lines.push('## Open questions');
  if (openQuestions.length > 0) {
    openQuestions.forEach((g, i) => {
      const affects = g.processNumber != null ? ` (P${g.processNumber})` : '';
      lines.push(`- Q${i + 1}${affects}: ${g.description}`);
    });
  } else {
    lines.push('None recorded.');
  }
  lines.push('');

  // ── Assumptions ────────────────────────────────────────────────────────
  lines.push('## Assumptions');
  if (assumptions.length > 0) {
    assumptions.forEach((g, i) => {
      const affects = g.processNumber != null ? ` (P${g.processNumber})` : '';
      lines.push(`- A${i + 1}${affects}: ${g.description}`);
    });
  } else {
    lines.push('None recorded.');
  }
  lines.push('');

  // ── What to do next ────────────────────────────────────────────────────
  lines.push('## What to do next');
  if (withheld.length === 0) {
    lines.push('Nothing to remediate — execute from the SOPs directly.');
  } else {
    const groups: Array<{
      rec: 'seek_elsewhere' | 'treat_as_incomplete' | 'safe_to_skip';
      heading: string;
    }> = [
      { rec: 'seek_elsewhere', heading: 'Seek elsewhere' },
      { rec: 'treat_as_incomplete', heading: 'Treat as incomplete' },
      { rec: 'safe_to_skip', heading: 'Safe to skip' },
    ];
    for (const { rec, heading } of groups) {
      const items = withheld.filter((g) => (g.recommendation ?? 'treat_as_incomplete') === rec);
      if (items.length === 0) continue;
      lines.push(`**${heading}:**`);
      for (const g of items) {
        const idx = withheld.indexOf(g) + 1;
        let note = `- **G${idx} — ${g.description}** (${impactLabel(g.impact)}, ${affectsLabel(g, data)}).`;
        if (g.status === 'resolved_by_library' && g.libraryMatchNames.length > 0) {
          note += ` Resolved by the process library: ${g.libraryMatchNames.join('; ')}.`;
        } else if (g.libraryMatchNames.length > 0) {
          note += ` Library match available: ${g.libraryMatchNames.join('; ')}.`;
        }
        lines.push(note);
      }
      lines.push('');
    }
  }
  lines.push('');

  return lines.join('\n');
}
