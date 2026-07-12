/**
 * sops/NN-<slug>.md renderer — one Cowork-style SOP per extracted process.
 * Pure: rows in, Markdown out. All 15 Cowork sections are always emitted
 * (empty sections say "None extracted." so the structure stays parseable).
 */
import type {
  PackageGap,
  PackageProcess,
  PackageSourceInfo,
} from './types';
import {
  confidenceLabel,
  impactLabel,
  mdCell,
  mdTable,
  padNumber,
  slugify,
  tTag,
  verificationBadge,
} from './util';

export function sopFileName(process: PackageProcess): string {
  return `sops/${padNumber(process.processNumber)}-${slugify(process.name)}.md`;
}

export interface SopContext {
  source: PackageSourceInfo;
  /** All processes in the package (for section 13, Related processes) */
  siblingProcesses: PackageProcess[];
  /** Withheld gaps attached to THIS process (section 15 + completeness note) */
  withheldGaps: PackageGap[];
}

export function renderSop(process: PackageProcess, ctx: SopContext): string {
  const lines: string[] = [];
  const nn = padNumber(process.processNumber);

  lines.push(`# SOP ${nn}: ${process.name}`);
  lines.push(
    `*Detailed Step-by-Step Process* — **Confidence: ${confidenceLabel(process.depthScore)} (${process.depthScore})**`,
  );
  lines.push('');
  const span = tTag(process.citationTimestampStart, process.citationTimestampEnd);
  const sourceBits = [
    ctx.source.channelName ?? ctx.source.url,
    span,
  ].filter(Boolean);
  lines.push(`> Source: ${sourceBits.join(' ')} | Part of: ${ctx.source.title ?? ctx.source.url}`);
  lines.push('');

  // 1 ── Purpose
  lines.push('## Purpose');
  lines.push(process.goal || 'None extracted.');
  lines.push('');

  // 2 ── Trigger / starting condition
  lines.push('## Trigger / starting condition');
  lines.push(
    process.prerequisites && process.prerequisites.length > 0
      ? `The required inputs below are in place and you have decided to run this process.`
      : 'Not explicitly stated in the source.',
  );
  lines.push('');

  // 3 ── Required inputs
  lines.push('## Required inputs');
  if (process.prerequisites && process.prerequisites.length > 0) {
    for (const p of process.prerequisites) lines.push(`- ${p}`);
  } else {
    lines.push('None extracted.');
  }
  lines.push('');

  // 4 ── Required tools or systems
  lines.push('## Required tools or systems');
  if (process.tools.length > 0) {
    for (const t of process.tools) {
      const bits = [t.toolName];
      if (t.purpose) bits.push(`— ${t.purpose}`);
      if (t.isRequired) bits.push('*(required)*');
      if (t.alternatives && t.alternatives.length > 0) {
        bits.push(`(alternatives: ${t.alternatives.join(', ')})`);
      }
      lines.push(`- ${bits.join(' ')}`);
    }
  } else {
    lines.push('None extracted.');
  }
  lines.push('');

  // 5 ── Roles and responsibilities
  lines.push('## Roles and responsibilities');
  lines.push(
    mdTable(
      ['Role', 'Responsibility'],
      [['Operator', 'Executes every step of this process (the source assigns no distinct roles)']],
    ),
  );
  lines.push('');

  // 6 ── Step-by-step instructions
  lines.push('## Step-by-step instructions');
  if (process.steps.length > 0) {
    const ordered = [...process.steps].sort((a, b) => a.stepNumber - b.stepNumber);
    for (const step of ordered) {
      const tag = tTag(step.citationTimestampStart, step.citationTimestampEnd);
      const badge = verificationBadge(step.citationVerified, step.citationMatchScore);
      const suffix = [tag, badge ? `— ${badge}` : ''].filter(Boolean).join(' ');
      lines.push(`${step.stepNumber}. ${step.instruction}${suffix ? ` ${suffix}` : ''}`);
      for (const tip of step.tips ?? []) lines.push(`   - Tip: ${tip}`);
      for (const gotcha of step.gotchas ?? []) lines.push(`   - Gotcha: ${gotcha}`);
      if (step.expectedDuration) lines.push(`   - Expected duration: ${step.expectedDuration}`);
    }
  } else {
    lines.push('None extracted.');
  }
  lines.push('');

  // 7 ── Decision points
  lines.push('## Decision points');
  if (process.decisionFrameworks.length > 0) {
    for (const df of process.decisionFrameworks) {
      lines.push(`- **${df.name}** ${df.description}`);
      for (const opt of df.options ?? []) {
        const when = opt.when_best ? ` — best when: ${opt.when_best}` : '';
        lines.push(`  - Option: ${opt.option}${when}`);
      }
      if (df.recommendation) lines.push(`  - Recommendation: ${df.recommendation}`);
    }
  } else {
    lines.push('None extracted.');
  }
  lines.push('');

  // 8 ── Expected outputs
  lines.push('## Expected outputs');
  const outputs: string[] = [];
  if (process.expectedOutcome) outputs.push(`- ${process.expectedOutcome}`);
  for (const m of process.metrics) {
    outputs.push(`- ${m.metricName}: ${m.value}${m.verified ? ' *(verified)*' : ' *(claimed)*'}`);
  }
  lines.push(outputs.length > 0 ? outputs.join('\n') : 'None extracted.');
  lines.push('');

  // 9 ── Quality checks
  lines.push('## Quality checks');
  const qualityChecks = process.techniques.filter((t) => t.whenToUse);
  if (qualityChecks.length > 0) {
    for (const t of qualityChecks) {
      lines.push(`- ${t.name}: apply when ${t.whenToUse}`);
      if (t.whenNotToUse) lines.push(`  - Skip when ${t.whenNotToUse}`);
    }
  } else {
    lines.push('None extracted.');
  }
  lines.push('');

  // 10 ── Common mistakes
  lines.push('## Common mistakes');
  if (process.commonMistakes.length > 0) {
    for (const m of process.commonMistakes) {
      const consequence = m.consequence ? ` — consequence: ${m.consequence}` : '';
      lines.push(`- ${m.mistake}${consequence}`);
    }
  } else {
    lines.push('None extracted.');
  }
  lines.push('');

  // 11 ── Troubleshooting
  lines.push('## Troubleshooting');
  const fixable = process.commonMistakes.filter((m) => m.fix);
  if (fixable.length > 0) {
    lines.push(
      mdTable(
        ['Symptom', 'Likely cause', 'Fix'],
        fixable.map((m) => [mdCell(m.consequence ?? m.mistake), mdCell(m.mistake), mdCell(m.fix)]),
      ),
    );
  } else {
    lines.push('None extracted.');
  }
  lines.push('');

  // 12 ── Completion criteria
  lines.push('## Completion criteria');
  const criteria: string[] = [];
  if (process.expectedOutcome) criteria.push(`- [ ] ${process.expectedOutcome}`);
  for (const m of process.metrics) criteria.push(`- [ ] ${m.metricName} reaches ${m.value}`);
  lines.push(criteria.length > 0 ? criteria.join('\n') : '- [ ] All steps above completed.');
  lines.push('');

  // 13 ── Related processes
  lines.push('## Related processes');
  const siblings = ctx.siblingProcesses.filter((p) => p.id !== process.id);
  if (siblings.length > 0) {
    for (const sib of siblings) {
      lines.push(`- SOP ${padNumber(sib.processNumber)}: ${sib.name} (\`${sopFileName(sib)}\`)`);
    }
  } else {
    lines.push('None — this is the only process extracted from the source.');
  }
  lines.push('');

  // 14 ── Notes from the source video
  lines.push('## Notes from the source video');
  const quotes: string[] = [];
  for (const step of process.steps) {
    if (step.citationQuote) {
      const tag = tTag(step.citationTimestampStart, step.citationTimestampEnd);
      quotes.push(`> "${step.citationQuote}"${tag ? ` ${tag}` : ''}`);
    }
  }
  for (const t of process.techniques) {
    if (t.citationQuote) quotes.push(`> "${t.citationQuote}"`);
  }
  lines.push(quotes.length > 0 ? quotes.join('\n') : 'None extracted.');
  lines.push('');

  // 15 ── Withheld or incomplete in the source
  lines.push('## Withheld or incomplete in the source');
  if (ctx.withheldGaps.length > 0) {
    for (const g of ctx.withheldGaps) {
      const evidence = [
        g.evidenceQuote ? `"${g.evidenceQuote}"` : '',
        tTag(g.evidenceTimestamp),
      ]
        .filter(Boolean)
        .join(' ');
      lines.push(
        `- ${g.description} (${impactLabel(g.impact)})${evidence ? ` — evidence: ${evidence}` : ''}. See \`20-gaps-and-gatekeeping.md\`.`,
      );
    }
  } else {
    lines.push('Nothing was detected as deliberately withheld for this process.');
  }
  lines.push('');

  return lines.join('\n');
}
