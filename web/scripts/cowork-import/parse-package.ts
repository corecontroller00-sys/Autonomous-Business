/**
 * Pure parser for Cowork "video-to-process-docs" Markdown packages.
 *
 * Reads a package directory (manifest.md, analysis/process-map.md, sops/NN-*.md,
 * transcript.txt, optional 20-gaps-and-gatekeeping.md) and returns a normalized
 * ParsedPackage. No DB imports — safe to use in tests and dry runs.
 *
 * Format tolerance (verified against the 20 real packages):
 * - manifest labels vary: `- Title:` / `- **Title:**` / `- URL / file:` / `- **URL:**`
 *   / `- Author/channel:` / `- **Channel / Author:**`; 3 packages have literal
 *   `<…>` placeholders (URL recovered from process-map `Source:` line).
 * - process-map processes come in three shapes:
 *   A) `### P1 — Name` + `- **Purpose:** …` bold-label bullets
 *   B) `### P1. Name — Confidence: High` + `- Purpose: …` plain-label bullets
 *   C) markdown table `| # | Process | Purpose | … | Confidence | … |`
 * - timestamps use en-dash or hyphen: [T=HH:MM:SS–HH:MM:SS] / [T=HH:MM:SS-HH:MM:SS]
 * - withheld register lives in 20-gaps-and-gatekeeping.md (full 8 columns) and/or
 *   the process-map (sometimes a 5-column summary).
 */
import * as fs from 'fs';
import * as path from 'path';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Confidence = 'High' | 'Medium' | 'Low';
export type WithheldTypeId =
  | 'verbal_withhold'
  | 'visual_redaction'
  | 'undemonstrated_claim'
  | 'pointer_to_paid';
export type GapImpactId = 'blocking' | 'degraded' | 'cosmetic';
export type GapRecommendationId = 'seek_elsewhere' | 'treat_as_incomplete' | 'safe_to_skip';
export type ResearchabilityId = 'high' | 'medium' | 'low';

export interface ParsedStep {
  stepNumber: number;
  title: string;
  instruction: string;
  timestampStart?: string;
  timestampEnd?: string;
}

export interface ParsedTool {
  name: string;
  note?: string;
}

export interface ParsedMistake {
  mistake: string;
  consequence?: string;
  fix?: string;
}

export interface ParsedDecisionPoint {
  name: string;
  description: string;
}

export interface ParsedSop {
  goal: string;
  prerequisites: string[];
  expectedOutcome?: string;
  steps: ParsedStep[];
  tools: ParsedTool[];
  commonMistakes: ParsedMistake[];
  troubleshooting: ParsedMistake[];
  decisionPoints: ParsedDecisionPoint[];
  notesFromSource?: string;
}

export interface ParsedProcess {
  number: number;
  name: string;
  purpose: string;
  confidence: Confidence;
  spanStart?: string;
  spanEnd?: string;
  justification?: string;
  sop?: ParsedSop;
}

export interface ParsedAssumption {
  id: string;
  text: string;
  processNumbers: number[];
  timestamp?: string;
}

export interface ParsedOpenQuestion {
  id: string;
  text: string;
  processNumbers: number[];
}

export interface ParsedWithheld {
  id: string;
  affects: number[];
  artifact: string;
  evidenceQuote: string;
  evidenceTimestamp?: string;
  types: WithheldTypeId[];
  impact: GapImpactId;
  whereToLook: string;
  recommendation: GapRecommendationId;
}

export interface ParsedManifest {
  url?: string;
  title?: string;
  channel?: string;
  duration?: string;
}

export interface ParsedPackage {
  slug: string;
  manifest: ParsedManifest;
  transcript: string;
  processes: ParsedProcess[];
  assumptions: ParsedAssumption[];
  openQuestions: ParsedOpenQuestion[];
  withheld: ParsedWithheld[];
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Mapping helpers (exported for the importer + tests)
// ---------------------------------------------------------------------------

/** High 0.9 / Medium 0.6 / Low 0.3 */
export function confidenceToScore(confidence: Confidence): number {
  switch (confidence) {
    case 'High':
      return 0.9;
    case 'Medium':
      return 0.6;
    case 'Low':
      return 0.3;
  }
}

/**
 * Map a single withheld-type token to the DB enum. Tolerant of observed
 * variants: `verbal-withhold (proprietary)`, `visual-edit`, `visual-redaction`,
 * `pointer-to-paid (free opt-in)`, `pointer-to-community`, `pointer-to-external`,
 * `pointer-to-prior`.
 */
export function mapWithheldType(raw: string): WithheldTypeId | null {
  const s = raw.toLowerCase();
  if (s.includes('verbal')) return 'verbal_withhold';
  if (s.includes('visual')) return 'visual_redaction';
  if (s.includes('undemonstrated')) return 'undemonstrated_claim';
  if (s.includes('pointer')) return 'pointer_to_paid';
  return null;
}

/** Split a Type cell (combos use "a / b") and map each token; dedupes. */
export function mapWithheldTypes(cell: string): WithheldTypeId[] {
  const out: WithheldTypeId[] = [];
  for (const token of cell.split(/[/,;]/)) {
    const mapped = mapWithheldType(token.trim());
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  return out;
}

/** Blocking|Degraded|Cosmetic (tolerant of bold + parenthetical suffixes). */
export function mapImpact(cell: string): GapImpactId | null {
  const s = cell.toLowerCase();
  // First match wins; observed "Degraded (Blocking for Windows/Linux…)" should
  // stay degraded — the leading word is the primary rating.
  const m = s.match(/blocking|degraded|cosmetic/);
  if (!m) return null;
  return m[0] as GapImpactId;
}

/** Blocking 5 / Degraded 3 / Cosmetic 1 */
export function impactToSeverity(impact: GapImpactId): number {
  switch (impact) {
    case 'blocking':
      return 5;
    case 'degraded':
      return 3;
    case 'cosmetic':
      return 1;
  }
}

/** SEEK ELSEWHERE / TREAT AS INCOMPLETE / SAFE TO SKIP (with trailing prose). */
export function mapRecommendation(cell: string): GapRecommendationId | null {
  const s = cell.toUpperCase();
  if (s.includes('SEEK ELSEWHERE')) return 'seek_elsewhere';
  if (s.includes('TREAT AS INCOMPLETE')) return 'treat_as_incomplete';
  if (s.includes('SAFE TO SKIP')) return 'safe_to_skip';
  return null;
}

/** SEEK ELSEWHERE→high, TREAT AS INCOMPLETE→medium, SAFE TO SKIP→low */
export function recommendationToResearchability(rec: GapRecommendationId): ResearchabilityId {
  switch (rec) {
    case 'seek_elsewhere':
      return 'high';
    case 'treat_as_incomplete':
      return 'medium';
    case 'safe_to_skip':
      return 'low';
  }
}

// ---------------------------------------------------------------------------
// Category classifier — keyword table over process name + purpose.
// Must return one of the 15 step_categories ids (see stepCategoryEnum in
// web/src/lib/schemas/extraction.ts); falls back to 'other'.
// ---------------------------------------------------------------------------

export const STEP_CATEGORY_IDS = [
  'infrastructure',
  'tooling',
  'market_research',
  'audience_building',
  'content_creation',
  'lead_generation',
  'outreach',
  'conversion',
  'pricing',
  'fulfillment',
  'distribution',
  'retention',
  'analytics',
  'operations',
  'other',
] as const;
export type StepCategoryId = (typeof STEP_CATEGORY_IDS)[number];

const CATEGORY_KEYWORDS: Array<[StepCategoryId, string[]]> = [
  ['market_research', ['validate', 'validation', 'idea', 'niche', 'market research', 'keyword research', 'research', 'competitor', 'demand', 'prospect', 'qualify', 'market']],
  ['pricing', ['pricing', 'price', 'freemium', 'monetize', 'monetization', 'paywall', 'subscription', 'offer stack', 'offer ladder', 'tier']],
  ['conversion', ['conversion', 'convert', 'onboarding', 'trial', 'close', 'checkout', 'sell', 'sales', 'upsell', 'tripwire']],
  ['audience_building', ['audience', 'followers', 'subscriber', 'authority channel', 'youtube channel', 'social', 'platform', 'community', 'brand', 'influencer']],
  ['content_creation', ['content', 'post', 'video', 'publish', 'creative', 'script', 'shorts', 'newsletter']],
  ['lead_generation', ['lead', 'funnel', 'opt-in', 'email list', 'lead magnet', 'capture', 'signup']],
  ['outreach', ['outreach', 'cold email', 'cold dm', 'pitch', 'partnership', 'sponsorship', 'collab']],
  ['distribution', ['launch', 'app store', 'aso', 'ranking', 'localization', 'install', 'distribution', 'store listing', 'google play', 'marketing', 'acquisition', 'acquire', 'ads', 'user acquisition', 'growth channel']],
  ['retention', ['retention', 'churn', 'engagement', 'stickiness', 'nurture', 'friction']],
  ['analytics', ['analytics', 'metric', 'attribution', 'tracking', 'measure', 'audit', 'monitor', 'data', 'diagnose']],
  ['operations', ['cash flow', 'cashflow', 'hiring', 'hire', 'team', 'operating', 'operate', 'schedule', 'delegate', 'payout', 'finance', 'runway', 'sprint', 'workflow', 'prioritization', 'focus']],
  ['infrastructure', ['infrastructure', 'hosting', 'docker', 'deploy', 'server', 'database', 'account', 'api key', 'provision', 'environment', 'setup', 'set up']],
  ['tooling', ['tool', 'ai agent', 'automation', 'automate', 'prompt', 'agent', 'no-code', 'vibe coding', 'coding workflow', 'skill', 'template']],
  ['fulfillment', ['build', 'ship', 'deliver', 'mvp', 'develop', 'implement', 'scaffold', 'create the', 'assistant', 'product']],
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Keyword classifier: scores each category by keyword hits; fallback 'other'. */
export function classifyCategory(name: string, purpose: string): StepCategoryId {
  const text = `${name} ${purpose}`.toLowerCase();
  let best: StepCategoryId = 'other';
  let bestScore = 0;
  for (const [category, keywords] of CATEGORY_KEYWORDS) {
    let score = 0;
    for (const kw of keywords) {
      if (kw.includes(' ')) {
        if (text.includes(kw)) score += 2; // phrases weigh more
      } else if (new RegExp(`\\b${escapeRe(kw)}\\b`).test(text)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = category;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Text utilities
// ---------------------------------------------------------------------------

const TIME_RE = /\b(\d{1,2}:\d{2}:\d{2})\b/g;
const T_TAG_RE = /\s*\[T=[^\]]*\]/g;

/** Remove [T=…] tags. */
export function stripTimestampTags(text: string): string {
  return text.replace(T_TAG_RE, '').replace(/\s{2,}/g, ' ').trim();
}

/** Strip markdown emphasis/backticks (keeps content). */
function stripMd(text: string): string {
  return text
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .replace(/\*([^*]*)\*/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .trim();
}

/** Extract all HH:MM:SS timestamps; returns {start, end} (end only if distinct). */
export function parseSpan(text: string): { start?: string; end?: string } {
  const times = [...text.matchAll(TIME_RE)].map((m) => m[1]);
  if (times.length === 0) return {};
  const start = times[0];
  const end = times[times.length - 1];
  return end !== start ? { start, end } : { start };
}

/**
 * Step title: first clause up to first '.', ':' or '(' — capped at 80 chars.
 * Input should already have [T=] tags stripped; markdown emphasis is removed.
 */
export function deriveStepTitle(text: string): string {
  const clean = stripMd(stripTimestampTags(text));
  // '.' only counts as a clause break when followed by whitespace/end (avoids
  // $9.99 mid-number) and not part of an abbreviation like "e.g." / "i.e." / "etc.".
  let dotIndex = -1;
  for (const m of clean.matchAll(/\.(?=\s|$)/g)) {
    const before = clean.slice(0, m.index);
    if (/\b(?:e\.g|i\.e|etc|vs|approx|cf)$/i.test(before)) continue;
    dotIndex = m.index as number;
    break;
  }
  const candidates = [dotIndex, clean.indexOf(':'), clean.indexOf('(')].filter((i) => i > 0);
  let title = candidates.length > 0 ? clean.slice(0, Math.min(...candidates)) : clean;
  title = title.trim().replace(/[,;—–-]+$/, '').trim();
  if (title.length === 0) title = clean;
  if (title.length > 80) title = title.slice(0, 80).trim();
  return title;
}

/**
 * Extract process numbers from free text ("P3", "P1, P4", "P3–P5", "Process 5/6",
 * "Processes 2 and 4", "SOP 04", "affects all"). `total` bounds range expansion
 * and resolves "all".
 */
export function parseProcessRefs(text: string, total: number): number[] {
  const out = new Set<number>();
  const push = (n: number) => {
    if (n >= 1 && (total === 0 || n <= total)) out.add(n);
  };

  // P3, P3–P5 ranges
  for (const m of text.matchAll(/\bP(\d+)\s*[–—-]\s*P?(\d+)/g)) {
    for (let n = parseInt(m[1], 10); n <= parseInt(m[2], 10); n++) push(n);
  }
  for (const m of text.matchAll(/\bP(\d+)\b/g)) push(parseInt(m[1], 10));

  // SOP 04
  for (const m of text.matchAll(/\bSOPs?\s*0?(\d+)/gi)) push(parseInt(m[1], 10));

  // "Process 5/6", "Processes 2 and 4", "Process 1, 2"
  for (const m of text.matchAll(/\bProcess(?:es)?\s+([\d\s,/&]+(?:and\s+\d+)?)/gi)) {
    for (const numM of m[1].matchAll(/\d+/g)) push(parseInt(numM[0], 10));
  }

  if (out.size === 0 && /\ball\b/i.test(text) && total > 0) {
    for (let n = 1; n <= total; n++) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

function isPlaceholder(value: string): boolean {
  return /^<.*>$/.test(value.trim()) || value.trim() === '';
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max);
}

// ---------------------------------------------------------------------------
// Markdown section + table helpers
// ---------------------------------------------------------------------------

interface Section {
  header: string; // H2 text without '## '
  lines: string[];
}

function splitH2Sections(md: string): Section[] {
  const sections: Section[] = [];
  let current: Section | null = null;
  for (const line of md.split(/\r?\n/)) {
    const m = line.match(/^##\s+(.+)$/);
    if (m && !line.startsWith('###')) {
      current = { header: m[1].trim(), lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return sections;
}

interface MdTable {
  headers: string[];
  rows: string[][];
}

/** Parse the first markdown table found in the given lines. */
function parseFirstTable(lines: string[]): MdTable | null {
  const tableLines: string[] = [];
  let inTable = false;
  for (const line of lines) {
    if (/^\s*\|/.test(line)) {
      inTable = true;
      tableLines.push(line.trim());
    } else if (inTable) {
      break;
    }
  }
  if (tableLines.length < 2) return null;
  const parseRow = (line: string): string[] => {
    const cells = line.split('|').map((c) => c.trim());
    // drop leading/trailing empties from boundary pipes
    if (cells.length > 0 && cells[0] === '') cells.shift();
    if (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
    return cells;
  };
  const headers = parseRow(tableLines[0]);
  const rows: string[][] = [];
  for (const line of tableLines.slice(1)) {
    if (/^\|?\s*:?-{2,}/.test(line.replace(/\|/g, '').trim()) || /^[|\s:-]+$/.test(line)) continue; // separator
    rows.push(parseRow(line));
  }
  return { headers, rows };
}

function findColumn(headers: string[], pattern: RegExp): number {
  return headers.findIndex((h) => pattern.test(stripMd(h)));
}

/** Collect bullet items (top-level `- ` / `* `), merging continuation lines. */
function collectBullets(lines: string[]): string[] {
  const items: string[] = [];
  for (const line of lines) {
    const m = line.match(/^[-*]\s+(.*)$/);
    if (m) {
      items.push(m[1].trim());
    } else if (items.length > 0 && /^\s+\S/.test(line) && !/^\s+[-*]\s/.test(line)) {
      items[items.length - 1] += ' ' + line.trim();
    } else if (items.length > 0 && /^\s+[-*]\s/.test(line)) {
      // nested bullet — fold into parent
      items[items.length - 1] += ' ' + line.trim().replace(/^[-*]\s+/, '');
    }
  }
  return items;
}

// ---------------------------------------------------------------------------
// Manifest parsing
// ---------------------------------------------------------------------------

function parseManifest(md: string, warnings: string[]): ParsedManifest {
  const manifest: ParsedManifest = {};
  const lines = md.split(/\r?\n/);

  const labelValue = (line: string): { label: string; value: string } | null => {
    const m = line.match(/^[-*]\s+(.*)$/);
    if (!m) return null;
    const stripped = stripMd(m[1]);
    const lm = stripped.match(/^([^:]{1,30}):\s*(.*)$/);
    if (!lm) return null;
    return { label: lm[1].trim().toLowerCase(), value: lm[2].trim() };
  };

  for (const line of lines) {
    const lv = labelValue(line);
    if (!lv || isPlaceholder(lv.value)) continue;
    const { label, value } = lv;
    if (!manifest.title && /^title$/.test(label)) manifest.title = value;
    else if (!manifest.url && /^(url|url \/ file|source url)$/.test(label)) {
      const urlMatch = value.match(/https?:\/\/\S+/);
      if (urlMatch) manifest.url = urlMatch[0];
    } else if (!manifest.channel && /(author|channel)/.test(label)) manifest.channel = value;
    else if (!manifest.duration && /^duration$/.test(label)) {
      const d = value.replace(/^~\s*/, '').trim();
      if (!isPlaceholder(d) && /\d/.test(d)) manifest.duration = d;
    } else if (!manifest.channel && /^source$/.test(label) && !/^https?:\/\//.test(value)) {
      // wgtooj style: `- **Source:** My First Million podcast — …`
      manifest.channel = value;
    }
  }

  // Fallback URL: first http(s) URL anywhere in the manifest.
  if (!manifest.url) {
    const m = md.match(/https?:\/\/[^\s)<>]+/);
    if (m) manifest.url = m[0];
  }

  // Fallback title: H1 minus "Run Manifest — " / "Manifest — " prefix.
  if (!manifest.title) {
    const h1 = lines.find((l) => /^#\s+/.test(l));
    if (h1) {
      const t = h1.replace(/^#\s+/, '').replace(/^(Run\s+)?Manifest\s*[—–-]\s*/i, '').trim();
      if (t && !isPlaceholder(t)) manifest.title = t;
    }
  }

  if (!manifest.url) warnings.push('manifest: no URL found');
  if (!manifest.title) warnings.push('manifest: no title found');
  return manifest;
}

// ---------------------------------------------------------------------------
// Process-map parsing
// ---------------------------------------------------------------------------

function parseConfidence(text: string): Confidence | null {
  const m = text.match(/\b(High|Medium|Low)\b/i);
  if (!m) return null;
  const v = m[1].toLowerCase();
  return v === 'high' ? 'High' : v === 'medium' ? 'Medium' : 'Low';
}

/** Strip a `— Confidence: High` suffix off a block heading; returns [name, confidence]. */
function splitHeadingConfidence(name: string): [string, Confidence | null] {
  const m = name.match(/^(.*?)\s*[—–-]\s*Confidence:\s*(High|Medium|Low)\b.*$/i);
  if (m) return [m[1].trim(), parseConfidence(m[2])];
  return [name.trim(), null];
}

function parseProcessBlocks(md: string, warnings: string[]): ParsedProcess[] {
  const lines = md.split(/\r?\n/);
  const processes: ParsedProcess[] = [];
  let current: ParsedProcess | null = null;

  const finish = () => {
    if (current) processes.push(current);
    current = null;
  };

  for (const line of lines) {
    const headM = line.match(/^###\s+P(\d+)\s*[.:—–-]*\s*(.+)$/);
    if (headM) {
      finish();
      const [name, headConfidence] = splitHeadingConfidence(stripMd(headM[2]));
      current = {
        number: parseInt(headM[1], 10),
        name,
        purpose: '',
        confidence: headConfidence ?? 'Medium',
        justification: undefined,
      };
      if (headConfidence) (current as ParsedProcess & { _confSet?: boolean })._confSet = true;
      continue;
    }
    if (/^##\s/.test(line) && !/^###/.test(line)) {
      finish();
      continue;
    }
    if (!current) continue;

    const bullet = line.match(/^[-*]\s+(.*)$/);
    if (!bullet) continue;
    const content = stripMd(bullet[1]);
    const label = content.match(/^([A-Za-z][A-Za-z /-]{1,30}):\s*(.*)$/);
    if (!label) continue;
    const key = label[1].trim().toLowerCase();
    const value = label[2].trim();

    if (key === 'purpose') current.purpose = stripTimestampTags(value);
    else if (key === 'span') {
      const span = parseSpan(value);
      current.spanStart = span.start;
      current.spanEnd = span.end;
    } else if (key === 'confidence') {
      const conf = parseConfidence(value);
      if (conf) {
        current.confidence = conf;
        (current as ParsedProcess & { _confSet?: boolean })._confSet = true;
      }
      // justification often lives after the dash: "High — the lived problem…"
      const justM = value.match(/^(?:High|Medium|Low)\s*[—–-]\s*(.+)$/i);
      if (justM && !current.justification) current.justification = justM[1].trim();
    } else if (key === 'justification' || key === 'confidence rationale') {
      current.justification = stripTimestampTags(value);
    }
  }
  finish();

  for (const p of processes) {
    const marked = p as ParsedProcess & { _confSet?: boolean };
    if (!marked._confSet) {
      warnings.push(`process-map: P${p.number} has no confidence rating — defaulting Medium`);
    }
    delete marked._confSet;
  }
  return processes;
}

function parseProcessTable(md: string, warnings: string[]): ParsedProcess[] {
  const sections = splitH2Sections(md);
  const section = sections.find((s) => /process/i.test(s.header));
  if (!section) return [];
  const table = parseFirstTable(section.lines);
  if (!table) return [];

  const colNum = findColumn(table.headers, /^#$/);
  const colName = findColumn(table.headers, /^process\b/i);
  const colPurpose = findColumn(table.headers, /purpose/i);
  const colConfidence = findColumn(table.headers, /confidence/i);
  const colSpan = findColumn(table.headers, /span|source|timestamp/i);
  const colJust = findColumn(table.headers, /justification/i);
  if (colName < 0) return [];

  const processes: ParsedProcess[] = [];
  for (const row of table.rows) {
    const cell = (i: number) => (i >= 0 && i < row.length ? stripMd(row[i]) : '');
    const numText = cell(colNum);
    const numM = numText.match(/\d+/);
    if (!numM) continue;
    const confidence = parseConfidence(cell(colConfidence));
    if (!confidence) {
      warnings.push(`process-map: table row ${numText} has no confidence — defaulting Medium`);
    }
    const span = parseSpan(cell(colSpan));
    processes.push({
      number: parseInt(numM[0], 10),
      name: cell(colName),
      purpose: stripTimestampTags(cell(colPurpose)),
      confidence: confidence ?? 'Medium',
      spanStart: span.start,
      spanEnd: span.end,
      justification: colJust >= 0 ? stripTimestampTags(cell(colJust)) || undefined : undefined,
    });
  }
  return processes;
}

function parseAssumptions(md: string, total: number): ParsedAssumption[] {
  const sections = splitH2Sections(md);
  const section = sections.find((s) => /assumption/i.test(s.header));
  if (!section) return [];
  const out: ParsedAssumption[] = [];
  const bullets = collectBullets(section.lines);
  bullets.forEach((raw, idx) => {
    const stripped = stripMd(raw);
    const idM = stripped.match(/^A(\d+)\b\s*(?:\(([^)]*)\))?\s*:?\s*/);
    const id = idM ? `A${idM[1]}` : `A${idx + 1}`;
    let text = idM ? stripped.slice(idM[0].length).trim() : stripped;
    // process refs come from id parens (`A1 (P3):`) or trailing markers (`*(P1)*`, `*(affects Process 4)*`)
    const refSource = idM?.[2] ? `${idM[2]} ${stripped}` : stripped;
    const processNumbers = parseProcessRefs(refSource, total);
    const span = parseSpan(text);
    text = stripTimestampTags(text);
    out.push({ id, text, processNumbers, timestamp: span.start });
  });
  return out;
}

function parseOpenQuestions(md: string, total: number): ParsedOpenQuestion[] {
  const sections = splitH2Sections(md);
  const section = sections.find((s) => /open question/i.test(s.header));
  if (!section) return [];
  const out: ParsedOpenQuestion[] = [];
  const bullets = collectBullets(section.lines);
  bullets.forEach((raw, idx) => {
    const stripped = stripMd(raw);
    const idM = stripped.match(/^Q(\d+)\b\s*(?:\(([^)]*)\))?\s*:?\s*/);
    const id = idM ? `Q${idM[1]}` : `Q${idx + 1}`;
    const text = stripTimestampTags(idM ? stripped.slice(idM[0].length).trim() : stripped);
    const refSource = idM?.[2] ? `${idM[2]} ${stripped}` : stripped;
    out.push({ id, text, processNumbers: parseProcessRefs(refSource, total) });
  });
  return out;
}

/** Parse a Withheld/Gatekept register table from the given markdown (if any). */
function parseWithheldRegister(md: string, total: number, warnings: string[], origin: string): ParsedWithheld[] {
  const sections = splitH2Sections(md);
  const section = sections.find((s) => /withheld|gatekept/i.test(s.header) && /register/i.test(s.header));
  if (!section) return [];
  const table = parseFirstTable(section.lines);
  if (!table) return [];

  const colId = findColumn(table.headers, /^id$/i);
  const colAffects = findColumn(table.headers, /affects/i);
  const colArtifact = findColumn(table.headers, /artifact/i);
  const colEvidence = findColumn(table.headers, /evidence/i);
  const colType = findColumn(table.headers, /^type/i);
  const colImpact = findColumn(table.headers, /impact/i);
  const colWhere = findColumn(table.headers, /where/i);
  const colRec = findColumn(table.headers, /recommendation/i);

  const out: ParsedWithheld[] = [];
  table.rows.forEach((row, idx) => {
    const cell = (i: number) => (i >= 0 && i < row.length ? row[i].trim() : '');
    const id = stripMd(cell(colId)) || `G${idx + 1}`;
    const artifact = stripMd(cell(colArtifact));
    if (!artifact) return;

    const affects = parseProcessRefs(cell(colAffects), total);
    if (affects.length === 0) {
      warnings.push(`${origin}: ${id} affects "${cell(colAffects)}" — no process ref, attaching to P1`);
    }

    const evidenceRaw = cell(colEvidence);
    const span = parseSpan(evidenceRaw);
    const evidenceQuote = stripTimestampTags(stripMd(evidenceRaw));

    const types = mapWithheldTypes(cell(colType));
    if (colType >= 0 && cell(colType) && types.length === 0) {
      warnings.push(`${origin}: ${id} unmapped withheld type "${cell(colType)}"`);
    }

    const impact = mapImpact(cell(colImpact));
    if (!impact) warnings.push(`${origin}: ${id} unmapped impact "${cell(colImpact)}" — defaulting degraded`);

    const recommendation = mapRecommendation(cell(colRec));
    if (!recommendation) {
      warnings.push(`${origin}: ${id} unmapped recommendation "${cell(colRec)}" — defaulting treat_as_incomplete`);
    }

    out.push({
      id,
      affects,
      artifact,
      evidenceQuote,
      evidenceTimestamp: span.start,
      types,
      impact: impact ?? 'degraded',
      whereToLook: stripMd(cell(colWhere)),
      recommendation: recommendation ?? 'treat_as_incomplete',
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// SOP parsing
// ---------------------------------------------------------------------------

/** Normalize an H2 header for lookup (lowercase, cut off suffixes like "(Selling)"). */
function normalizeSopHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/[—–(].*$/, '')
    .replace(/[^a-z /-]/g, '')
    .trim();
}

function sectionText(lines: string[]): string {
  return lines
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join('\n')
    .trim();
}

function parseSopSteps(sections: Section[]): ParsedStep[] {
  const steps: ParsedStep[] = [];
  const stepSections = sections.filter((s) => normalizeSopHeader(s.header).startsWith('step-by-step'));
  for (const section of stepSections) {
    let currentRaw: string | null = null;
    const flush = () => {
      if (currentRaw === null) return;
      const span = parseSpan(currentRaw);
      const instruction = stripMd(stripTimestampTags(currentRaw));
      if (instruction) {
        steps.push({
          stepNumber: steps.length + 1,
          title: deriveStepTitle(currentRaw),
          instruction,
          timestampStart: span.start,
          timestampEnd: span.end,
        });
      }
      currentRaw = null;
    };
    for (const line of section.lines) {
      const numbered = line.match(/^\s{0,3}(\d+)[.)]\s+(.*)$/);
      if (numbered) {
        flush();
        currentRaw = numbered[2];
      } else if (currentRaw !== null && line.trim().length > 0 && !/^#|^\|/.test(line.trim())) {
        currentRaw += ' ' + line.trim().replace(/^[-*]\s+/, '');
      } else if (line.trim().length === 0) {
        // blank line ends a step body only when the next content is not a continuation;
        // keep accumulating — flush happens at next numbered line or end.
      }
    }
    flush();
  }
  return steps;
}

function parseSopTools(sections: Section[]): ParsedTool[] {
  const section = sections.find((s) => normalizeSopHeader(s.header).startsWith('required tools'));
  if (!section) return [];
  const tools: ParsedTool[] = [];
  const seen = new Set<string>();
  for (const raw of collectBullets(section.lines)) {
    const text = stripMd(stripTimestampTags(raw));
    if (!text) continue;
    // name = first clause up to '—', '(', ':' or sentence end
    const cutCandidates = [text.indexOf(' — '), text.indexOf(' – '), text.indexOf('('), text.indexOf(':'), (text.match(/\.(?=\s|$)/)?.index ?? -1)].filter((i) => i > 0);
    let name = (cutCandidates.length > 0 ? text.slice(0, Math.min(...cutCandidates)) : text).trim();
    name = name.replace(/[.,;]+$/, '').trim();
    if (name.length > 100) name = name.slice(0, 100).trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const note = text.length > name.length ? text : undefined;
    tools.push({ name, note });
  }
  return tools;
}

function parseSopMistakes(sections: Section[]): ParsedMistake[] {
  const section = sections.find((s) => normalizeSopHeader(s.header).startsWith('common mistakes'));
  if (!section) return [];
  return collectBullets(section.lines)
    .map((raw) => stripMd(stripTimestampTags(raw)))
    .filter((t) => t.length > 0)
    .map((mistake) => ({ mistake }));
}

function parseSopTroubleshooting(sections: Section[]): ParsedMistake[] {
  const section = sections.find((s) => normalizeSopHeader(s.header).startsWith('troubleshooting'));
  if (!section) return [];
  const table = parseFirstTable(section.lines);
  if (!table) return [];
  const colSymptom = findColumn(table.headers, /symptom/i);
  const colCause = findColumn(table.headers, /cause/i);
  const colFix = findColumn(table.headers, /fix/i);
  const out: ParsedMistake[] = [];
  for (const row of table.rows) {
    const cell = (i: number) => (i >= 0 && i < row.length ? stripMd(row[i]) : '');
    const mistake = cell(colSymptom);
    if (!mistake) continue;
    out.push({ mistake, consequence: cell(colCause) || undefined, fix: cell(colFix) || undefined });
  }
  return out;
}

function parseSopDecisionPoints(sections: Section[]): ParsedDecisionPoint[] {
  const section = sections.find((s) => normalizeSopHeader(s.header).startsWith('decision points'));
  if (!section) return [];
  const out: ParsedDecisionPoint[] = [];
  for (const raw of collectBullets(section.lines)) {
    const boldM = raw.match(/^\*\*([^*]+)\*\*\s*(.*)$/);
    const description = stripMd(stripTimestampTags(raw));
    if (!description) continue;
    const name = boldM ? stripMd(boldM[1]).replace(/[:?]+$/, '?').trim() : deriveStepTitle(raw);
    out.push({ name: name.length > 100 ? name.slice(0, 100) : name, description });
  }
  return out;
}

function parseSop(md: string): ParsedSop {
  const sections = splitH2Sections(md);
  const find = (prefix: string) => sections.find((s) => normalizeSopHeader(s.header).startsWith(prefix));

  const purposeSection = find('purpose');
  const goal = purposeSection
    ? stripMd(stripTimestampTags(sectionText(purposeSection.lines).split(/\n/).filter((l) => !/^>/.test(l)).join(' ')))
    : '';

  const inputsSection = find('required inputs');
  const prerequisites = inputsSection
    ? collectBullets(inputsSection.lines)
        .map((b) => stripMd(stripTimestampTags(b)))
        .filter((t) => t.length > 0)
    : [];

  const outputsSection = find('expected outputs');
  const expectedOutcome = outputsSection
    ? collectBullets(outputsSection.lines)
        .map((b) => stripMd(stripTimestampTags(b)))
        .filter((t) => t.length > 0)
        .join('; ') || undefined
    : undefined;

  const notesSection = find('notes from the source');
  const notesFromSource = notesSection ? sectionText(notesSection.lines) || undefined : undefined;

  return {
    goal,
    prerequisites,
    expectedOutcome,
    steps: parseSopSteps(sections),
    tools: parseSopTools(sections),
    commonMistakes: parseSopMistakes(sections),
    troubleshooting: parseSopTroubleshooting(sections),
    decisionPoints: parseSopDecisionPoints(sections),
    notesFromSource,
  };
}

// ---------------------------------------------------------------------------
// Package entry point
// ---------------------------------------------------------------------------

function readFileIfExists(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, 'utf8').replace(/^﻿/, '');
}

export function parsePackage(dir: string): ParsedPackage {
  const warnings: string[] = [];
  const slug = path.basename(path.resolve(dir));

  const manifestMd = readFileIfExists(path.join(dir, 'manifest.md'));
  if (manifestMd === null) throw new Error(`${slug}: manifest.md missing`);
  const processMapMd = readFileIfExists(path.join(dir, 'analysis', 'process-map.md'));
  if (processMapMd === null) throw new Error(`${slug}: analysis/process-map.md missing`);

  const manifest = parseManifest(manifestMd, warnings);

  // URL fallback: process-map "Source: <url>" line (3 packages have <…> placeholders).
  if (!manifest.url) {
    const m = processMapMd.match(/^>?\s*Source:.*?(https?:\/\/[^\s)|]+)/m);
    if (m) {
      manifest.url = m[1];
      warnings.push('manifest URL missing — recovered from process-map Source line');
      // drop the earlier "no URL found" warning; it is now resolved
      const i = warnings.indexOf('manifest: no URL found');
      if (i >= 0) warnings.splice(i, 1);
    }
  }
  // Title fallback: process-map H1.
  if (!manifest.title || /^\d{4}-\d{2}-\d{2}-/.test(manifest.title)) {
    const h1 = processMapMd.match(/^#\s+(.+)$/m);
    if (h1) {
      const t = stripMd(h1[1].replace(/^Process Map\s*[—–-]\s*/i, '')).trim();
      if (t) manifest.title = t;
    }
  }

  const transcript = readFileIfExists(path.join(dir, 'transcript.txt')) ?? '';
  if (!transcript) warnings.push('transcript.txt missing or empty');

  // Processes: block format first, then table format.
  let processes = parseProcessBlocks(processMapMd, warnings);
  if (processes.length === 0) processes = parseProcessTable(processMapMd, warnings);
  if (processes.length === 0) warnings.push('process-map: no processes parsed');
  const total = processes.length;

  // SOPs map to processes by leading file number.
  const sopsDir = path.join(dir, 'sops');
  if (fs.existsSync(sopsDir)) {
    for (const file of fs.readdirSync(sopsDir).sort()) {
      const numM = file.match(/^(\d+)[-_]/);
      if (!numM || !file.endsWith('.md')) continue;
      const n = parseInt(numM[1], 10);
      const proc = processes.find((p) => p.number === n);
      if (!proc) {
        warnings.push(`sops/${file}: no matching process P${n}`);
        continue;
      }
      const sopMd = readFileIfExists(path.join(sopsDir, file));
      if (sopMd === null) continue;
      proc.sop = parseSop(sopMd);
      if (proc.sop.steps.length === 0) warnings.push(`sops/${file}: no steps parsed`);
    }
  }
  for (const p of processes) {
    if (!p.sop) warnings.push(`P${p.number} (${p.name}): no SOP file`);
  }

  const assumptions = parseAssumptions(processMapMd, total);
  const openQuestions = parseOpenQuestions(processMapMd, total);

  // Withheld register: prefer the dedicated gaps file (full 8-column table);
  // fall back to the process-map register (may be a summary with fewer columns).
  const gapsMd = readFileIfExists(path.join(dir, '20-gaps-and-gatekeeping.md'));
  let withheld: ParsedWithheld[] = [];
  if (gapsMd !== null) {
    withheld = parseWithheldRegister(gapsMd, total, warnings, '20-gaps');
  }
  if (withheld.length === 0) {
    withheld = parseWithheldRegister(processMapMd, total, warnings, 'process-map');
  }

  return {
    slug,
    manifest,
    transcript,
    processes,
    assumptions,
    openQuestions,
    withheld,
    warnings,
  };
}

/** Truncation helper shared with the importer (gaps.description/evidence_quote ≤ 500). */
export function truncate500(text: string): string {
  return truncate(text, 500);
}

/** Extract a YouTube video id from a watch/short URL (v= or youtu.be). */
export function extractVideoId(url: string): string | null {
  const vM = url.match(/[?&]v=([\w-]{6,})/);
  if (vM) return vM[1];
  const shortM = url.match(/youtu\.be\/([\w-]{6,})/);
  if (shortM) return shortM[1];
  return null;
}
