/**
 * Shared pure helpers for the Markdown package renderers.
 */

/** URL/file-safe slug from a title: lowercase, dashes, capped at 60 chars. */
export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug || 'untitled';
}

/**
 * Normalize a stored timestamp (`MM:SS` or `H:MM:SS`/`HH:MM:SS`) to padded
 * `HH:MM:SS`. Returns null for anything non-clock-shaped (e.g. "~2 min").
 */
export function padTimestamp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return null;
  const pad = (v: string) => v.padStart(2, '0');
  if (m[3] !== undefined) {
    return `${pad(m[1])}:${pad(m[2])}:${pad(m[3])}`;
  }
  // MM:SS → 00:MM:SS
  return `00:${pad(m[1])}:${pad(m[2])}`;
}

/** Render a `[T=HH:MM:SS]` / `[T=HH:MM:SS–HH:MM:SS]` tag, or '' when unparseable. */
export function tTag(start: string | null | undefined, end?: string | null): string {
  const s = padTimestamp(start);
  if (!s) return '';
  const e = padTimestamp(end);
  return e && e !== s ? `[T=${s}–${e}]` : `[T=${s}]`;
}

/**
 * Verification badge for a step citation (M3 deterministic verification).
 * - verified === true  → `✓ verified (0.93)`
 * - verified === false → `⚠ UNVERIFIED`
 * - verified === null  → '' (not yet checked)
 */
export function verificationBadge(
  verified: boolean | null | undefined,
  matchScore: string | null | undefined,
): string {
  if (verified === true) {
    const score = matchScore != null ? Number(matchScore) : null;
    return score != null && Number.isFinite(score)
      ? `✓ verified (${score.toFixed(2)})`
      : '✓ verified';
  }
  if (verified === false) return '⚠ UNVERIFIED';
  return '';
}

/** Escape a value for a Markdown table cell (pipes + newlines). */
export function mdCell(value: string | null | undefined): string {
  if (!value) return '—';
  return value.replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ').trim() || '—';
}

/** Build a Markdown table from headers + rows (cells pre-escaped via mdCell). */
export function mdTable(headers: string[], rows: string[][]): string {
  const head = `| ${headers.join(' | ')} |`;
  const sep = `|${headers.map(() => '----').join('|')}|`;
  const body = rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
  return rows.length > 0 ? `${head}\n${sep}\n${body}` : `${head}\n${sep}`;
}

/** Zero-pad a process/file number to two digits. */
export function padNumber(n: number): string {
  return String(n).padStart(2, '0');
}

/** Human label for a snake_case enum value. */
export function humanize(value: string | null | undefined): string {
  if (!value) return '—';
  return value.replace(/_/g, ' ');
}

/** Map a 0–1 depth score to the Cowork High/Medium/Low confidence scale. */
export function confidenceLabel(depthScore: string): string {
  const n = Number(depthScore);
  if (!Number.isFinite(n)) return 'Medium';
  if (n >= 0.75) return 'High';
  if (n >= 0.45) return 'Medium';
  return 'Low';
}

/** Cowork withheld-type id → register display token. */
export function withheldTypeLabel(id: string): string {
  switch (id) {
    case 'verbal_withhold':
      return 'verbal-withhold';
    case 'visual_redaction':
      return 'visual-redaction';
    case 'undemonstrated_claim':
      return 'undemonstrated-claim';
    case 'pointer_to_paid':
      return 'pointer-to-paid';
    default:
      return id.replace(/_/g, '-');
  }
}

/** Cowork recommendation id → register display token. */
export function recommendationLabel(
  rec: 'seek_elsewhere' | 'treat_as_incomplete' | 'safe_to_skip' | null,
): string {
  switch (rec) {
    case 'seek_elsewhere':
      return 'SEEK ELSEWHERE';
    case 'treat_as_incomplete':
      return 'TREAT AS INCOMPLETE';
    case 'safe_to_skip':
      return 'SAFE TO SKIP';
    default:
      return '—';
  }
}

/** Capitalize an impact rating for display. */
export function impactLabel(impact: 'blocking' | 'degraded' | 'cosmetic' | null): string {
  if (!impact) return '—';
  return impact.charAt(0).toUpperCase() + impact.slice(1);
}
