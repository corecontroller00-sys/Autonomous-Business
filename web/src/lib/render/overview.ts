/**
 * 00-overview.md renderer — Cowork-style package overview.
 * Pure: rows in, Markdown out.
 */
import type { SubmissionPackageData, PackageGap } from './types';
import {
  mdCell,
  mdTable,
  tTag,
  confidenceLabel,
  impactLabel,
} from './util';

function withheldGapsFor(gaps: PackageGap[], processNumber: number): PackageGap[] {
  return gaps.filter((g) => g.gapType === 'withheld' && g.processNumber === processNumber);
}

export function renderOverview(data: SubmissionPackageData): string {
  const { source, processes, gaps, researchDossierCount, playbook } = data;
  const title = source.title ?? source.url;
  const withheld = gaps.filter((g) => g.gapType === 'withheld');
  const blocking = withheld.filter((g) => g.impact === 'blocking');

  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(`> Source URL: ${source.url}`);
  if (source.channelName) lines.push(`> Channel: ${source.channelName}`);
  if (source.documentedAt) lines.push(`> Documented: ${source.documentedAt}`);
  const provenance = [
    `${processes.length} process${processes.length === 1 ? '' : 'es'} (INGEST v3)`,
    `${gaps.length} gap${gaps.length === 1 ? '' : 's'} (ANALYZE)`,
    `${researchDossierCount} research dossier${researchDossierCount === 1 ? '' : 's'} (RESEARCH)`,
  ];
  if (playbook) provenance.push(`playbook v${playbook.version} (SYNTHESIZE)`);
  lines.push(`> Pipeline: ${provenance.join(' · ')}`);
  lines.push('');

  // ── Executive summary ──────────────────────────────────────────────────
  lines.push('## Executive summary');
  lines.push(source.summary ?? 'No summary was extracted from the source.');
  lines.push('');

  // ── High-level processes ───────────────────────────────────────────────
  lines.push('## High-level processes');
  lines.push(
    mdTable(
      ['#', 'Process', 'Purpose', 'Confidence', 'Complete?'],
      processes.map((p) => [
        String(p.processNumber),
        mdCell(p.name),
        mdCell(p.goal),
        `${confidenceLabel(p.depthScore)} (${p.depthScore})`,
        withheldGapsFor(gaps, p.processNumber).length > 0 ? '⚠ withheld' : '✅',
      ]),
    ),
  );
  lines.push('');

  // ── Tools ──────────────────────────────────────────────────────────────
  lines.push('## Tools, systems, or resources mentioned');
  const toolRows = processes.flatMap((p) =>
    p.tools.map((t) => [
      mdCell(t.toolName),
      `P${p.processNumber} — ${mdCell(p.name)}`,
      mdCell(t.purpose),
      t.isRequired ? 'Required' : 'Optional',
    ]),
  );
  if (toolRows.length > 0) {
    lines.push(mdTable(['Tool', 'Used in', 'Purpose', 'Required?'], toolRows));
  } else {
    lines.push('No specific tools were mentioned in the source.');
  }
  lines.push('');

  // ── Assumptions ────────────────────────────────────────────────────────
  lines.push('## Assumptions');
  const assumptionLines: string[] = [];
  let aIdx = 1;
  for (const p of processes) {
    for (const a of p.assumptions) {
      const ctx = a.yourContext ? ` — Context: ${a.yourContext}` : '';
      assumptionLines.push(
        `- A${aIdx} (P${p.processNumber}): ${a.statement}${ctx} *(risk: ${a.riskLevel})*`,
      );
      aIdx++;
    }
  }
  for (const g of gaps.filter((x) => x.gapType === 'assumption')) {
    const affects = g.processNumber != null ? ` (P${g.processNumber})` : '';
    assumptionLines.push(`- A${aIdx}${affects}: ${g.description}`);
    aIdx++;
  }
  lines.push(
    assumptionLines.length > 0
      ? assumptionLines.join('\n')
      : 'No assumptions were flagged during extraction.',
  );
  lines.push('');

  // ── Completeness & gatekeeping ─────────────────────────────────────────
  lines.push('## Completeness & gatekeeping');
  if (withheld.length === 0) {
    lines.push('**Fully documented.** No deliberately withheld or gatekept material was detected in this source.');
  } else {
    lines.push(
      `**Partially gatekept.** ${withheld.length} withheld item${withheld.length === 1 ? '' : 's'} detected` +
        (blocking.length > 0
          ? `, ${blocking.length} of which ${blocking.length === 1 ? 'is' : 'are'} blocking:`
          : ' (none blocking).'),
    );
    if (blocking.length > 0) {
      lines.push('');
      for (const g of blocking) {
        const affects = g.processNumber != null ? `P${g.processNumber}` : 'unlinked';
        const evidence = [tTag(g.evidenceTimestamp), g.evidenceQuote ? `"${g.evidenceQuote}"` : '']
          .filter(Boolean)
          .join(' ');
        lines.push(
          `- **${affects} — ${g.description}** (${impactLabel(g.impact)})${evidence ? ` — ${evidence}` : ''}`,
        );
      }
    }
    lines.push('');
    lines.push('See `20-gaps-and-gatekeeping.md` for the full register and remediation guidance.');
  }
  lines.push('');

  return lines.join('\n');
}
