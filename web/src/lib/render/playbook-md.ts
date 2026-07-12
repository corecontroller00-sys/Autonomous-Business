/**
 * 10-playbook.md renderer — latest execution playbook with per-step origin
 * provenance (source_video / library:<name> / research / synthesized).
 * Pure: rows in, Markdown out.
 */
import type { PackagePlaybook, PackagePlaybookStep, PackageSourceInfo } from './types';
import { humanize, mdCell, mdTable } from './util';

export function stepOriginLabel(step: PackagePlaybookStep): string {
  switch (step.sourceType) {
    case 'library':
      return step.libraryProcessName ? `library:${step.libraryProcessName}` : 'library';
    case 'source_video':
    case 'research':
    case 'synthesized':
      return step.sourceType;
    default:
      return '—';
  }
}

function renderJsonish(value: unknown): string[] {
  if (value == null) return ['None specified.'];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) {
    if (value.length === 0) return ['None specified.'];
    return value.map((v) => `- ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return ['None specified.'];
    return entries.map(
      ([k, v]) => `- **${humanize(k)}:** ${typeof v === 'string' ? v : JSON.stringify(v)}`,
    );
  }
  return [String(value)];
}

export function renderPlaybook(playbook: PackagePlaybook, source: PackageSourceInfo): string {
  const title = source.title ?? source.url;
  const lines: string[] = [];

  lines.push(`# Playbook — ${title} (v${playbook.version})`);
  lines.push('');
  const meta: string[] = [];
  if (playbook.status) meta.push(`Status: ${playbook.status}`);
  if (playbook.budgetCapUsd != null) meta.push(`Budget cap: $${playbook.budgetCapUsd}`);
  if (playbook.timeBudgetDays != null) meta.push(`Time budget: ${playbook.timeBudgetDays} days`);
  if (meta.length > 0) lines.push(`> ${meta.join(' | ')}`);
  if (playbook.changeSummary) lines.push(`> Changes in this version: ${playbook.changeSummary}`);
  lines.push('');

  lines.push('## Minimum viable test');
  lines.push(...renderJsonish(playbook.mvt));
  lines.push('');

  lines.push('## Steps');
  if (playbook.steps.length > 0) {
    const ordered = [...playbook.steps].sort((a, b) => a.stepNumber - b.stepNumber);
    lines.push(
      mdTable(
        ['#', 'Action', 'Origin', 'Automation', 'Est. cost', 'Est. hours', 'Success criteria'],
        ordered.map((s) => [
          String(s.stepNumber),
          mdCell(s.action),
          mdCell(stepOriginLabel(s)),
          mdCell(s.automationTier),
          s.estimatedCostUsd != null ? `$${s.estimatedCostUsd}` : '—',
          s.estimatedHours != null ? String(s.estimatedHours) : '—',
          mdCell(s.successCriteria),
        ]),
      ),
    );
  } else {
    lines.push('No steps recorded for this playbook version.');
  }
  lines.push('');

  lines.push('## Budget & abandon criteria');
  const budgetBits: string[] = [];
  budgetBits.push(
    `- Budget cap: ${playbook.budgetCapUsd != null ? `$${playbook.budgetCapUsd}` : 'not set'}`,
  );
  budgetBits.push(
    `- Time budget: ${playbook.timeBudgetDays != null ? `${playbook.timeBudgetDays} days` : 'not set'}`,
  );
  lines.push(...budgetBits);
  lines.push('');
  lines.push('**Abandon when:**');
  lines.push(...renderJsonish(playbook.abandonCriteria));
  lines.push('');

  return lines.join('\n');
}
