/**
 * Citation verification (phase 1.5) — deterministic, no LLM, no n8n.
 *
 * INGEST stores a citation quote + timestamp for every extracted process
 * step, but nothing ever re-checked them against the transcript ("verified:
 * always false" was the biggest quality hole in the automated pipeline).
 * This module mechanically fuzzy-matches each quote against the stored
 * transcript near its claimed timestamp and records the outcome on the step.
 */

import { and, eq, isNotNull, desc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { sourceDocuments, processes, processSteps } from '@/lib/db/schema';
import { logAudit } from '@/lib/audit/log';

// ---------------------------------------------------------------------------
// Pure parsing/matching core (exported for tests)
// ---------------------------------------------------------------------------

export interface TranscriptSegment {
  startSec: number;
  endSec: number;
  text: string;
}

/** "HH:MM:SS,mmm" | "HH:MM:SS" | "MM:SS" → seconds (null if unparseable) */
export function timestampToSeconds(ts: string | null | undefined): number | null {
  if (!ts) return null;
  const clean = ts.trim().replace(',', '.');
  const m = clean.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (!m) return null;
  const hours = m[1] ? parseInt(m[1], 10) : 0;
  return hours * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

/** Parse an SRT/VTT-style transcript into timed segments. */
export function parseTranscript(raw: string, format: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  const timeLine =
    /(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}:\d{2})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}:\d{2})/;

  if (format === 'srt' || format === 'vtt' || raw.includes('-->')) {
    const blocks = raw.split(/\r?\n\r?\n/);
    for (const block of blocks) {
      const lines = block.split(/\r?\n/).filter((l) => l.trim() !== '');
      const timeIdx = lines.findIndex((l) => timeLine.test(l));
      if (timeIdx === -1) continue;
      const tm = lines[timeIdx].match(timeLine)!;
      const start = timestampToSeconds(tm[1]);
      const end = timestampToSeconds(tm[2]);
      const text = lines
        .slice(timeIdx + 1)
        .join(' ')
        .replace(/<[^>]+>/g, '') // strip inline vtt tags
        .trim();
      if (start === null || text === '') continue;
      segments.push({ startSec: start, endSec: end ?? start, text });
    }
    return segments;
  }

  // Plain text — one untimed segment; only global matching is possible.
  return [{ startSec: 0, endSec: Number.MAX_SAFE_INTEGER, text: raw }];
}

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’“”]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Dice coefficient over character bigrams of the normalized strings (0..1). */
export function similarity(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (na === '' || nb === '') return 0;
  if (na === nb) return 1;
  if (nb.includes(na) || na.includes(nb)) return 1;

  const bigrams = (s: string) => {
    const map = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const bg = s.slice(i, i + 2);
      map.set(bg, (map.get(bg) ?? 0) + 1);
    }
    return map;
  };
  const ba = bigrams(na);
  const bb = bigrams(nb);
  let overlap = 0;
  for (const [bg, count] of ba) {
    overlap += Math.min(count, bb.get(bg) ?? 0);
  }
  return (2 * overlap) / (na.length - 1 + nb.length - 1);
}

export interface QuoteMatch {
  score: number;
  matchedText: string | null;
  withinWindow: boolean;
}

export const VERIFY_THRESHOLD = 0.8;
/** How far (seconds) from the claimed timestamp we search before going global. */
export const TIME_WINDOW_SECONDS = 90;
/** Confidence cap applied to steps whose citation fails verification. */
export const FAILED_CONFIDENCE_CAP = 0.4;

/**
 * Find the best match for a quote: first within ±TIME_WINDOW_SECONDS of the
 * claimed timestamp, then globally as a fallback (a good global match with a
 * wrong timestamp still means the quote is real — score is kept, but
 * withinWindow=false is recorded via the matched text).
 */
export function matchQuote(
  segments: TranscriptSegment[],
  quote: string,
  claimedStartSec: number | null,
): QuoteMatch {
  if (segments.length === 0 || normalizeText(quote) === '') {
    return { score: 0, matchedText: null, withinWindow: false };
  }

  // Candidate windows: each segment alone plus joins of up to 3 consecutive
  // segments (quotes often span segment boundaries). Joins stop at temporal
  // gaps — captions that aren't contiguous in time aren't one utterance.
  const MAX_JOIN_GAP_SECONDS = 5;
  const candidates: { text: string; startSec: number }[] = [];
  for (let i = 0; i < segments.length; i++) {
    let joined = segments[i].text;
    candidates.push({ text: joined, startSec: segments[i].startSec });
    for (let j = i + 1; j < Math.min(i + 3, segments.length); j++) {
      if (segments[j].startSec - segments[j - 1].endSec > MAX_JOIN_GAP_SECONDS) break;
      joined += ' ' + segments[j].text;
      candidates.push({ text: joined, startSec: segments[i].startSec });
    }
  }

  const best = (pool: { text: string; startSec: number }[]): QuoteMatch => {
    let top: QuoteMatch = { score: 0, matchedText: null, withinWindow: false };
    for (const c of pool) {
      const s = similarity(quote, c.text);
      if (s > top.score) {
        top = {
          score: s,
          matchedText: c.text.slice(0, 300),
          withinWindow:
            claimedStartSec !== null &&
            Math.abs(c.startSec - claimedStartSec) <= TIME_WINDOW_SECONDS,
        };
      }
    }
    return top;
  };

  if (claimedStartSec !== null) {
    const windowed = candidates.filter(
      (c) => Math.abs(c.startSec - claimedStartSec) <= TIME_WINDOW_SECONDS,
    );
    const inWindow = best(windowed);
    if (inWindow.score >= VERIFY_THRESHOLD) {
      return { ...inWindow, withinWindow: true };
    }
  }
  return best(candidates);
}

// ---------------------------------------------------------------------------
// DB integration
// ---------------------------------------------------------------------------

export interface VerificationSummary {
  submissionId: string;
  stepsChecked: number;
  verified: number;
  failed: number;
  skippedNoCitation: number;
}

/**
 * Verify every process step citation for a submission against its stored
 * transcript. Failed verifications downgrade the step's confidence (capped
 * at FAILED_CONFIDENCE_CAP). Re-runnable: results are overwritten each run.
 */
export async function verifySubmissionCitations(
  submissionId: string,
): Promise<VerificationSummary> {
  const summary: VerificationSummary = {
    submissionId,
    stepsChecked: 0,
    verified: 0,
    failed: 0,
    skippedNoCitation: 0,
  };

  const [doc] = await db
    .select({
      rawContent: sourceDocuments.rawContent,
      contentFormat: sourceDocuments.contentFormat,
    })
    .from(sourceDocuments)
    .where(eq(sourceDocuments.submissionId, submissionId))
    .orderBy(desc(sourceDocuments.createdAt))
    .limit(1);

  if (!doc || !doc.rawContent) {
    throw new Error(`No source document with content for submission ${submissionId}`);
  }

  const segments = parseTranscript(doc.rawContent, doc.contentFormat);

  const steps = await db
    .select({
      id: processSteps.id,
      citationQuote: processSteps.citationQuote,
      citationTimestampStart: processSteps.citationTimestampStart,
      confidence: processSteps.confidence,
    })
    .from(processSteps)
    .innerJoin(processes, eq(processSteps.processId, processes.id))
    .where(eq(processes.submissionId, submissionId));

  const now = new Date();

  for (const step of steps) {
    if (!step.citationQuote) {
      summary.skippedNoCitation++;
      continue;
    }
    summary.stepsChecked++;

    const claimed = timestampToSeconds(step.citationTimestampStart);
    const match = matchQuote(segments, step.citationQuote, claimed);
    const verified = match.score >= VERIFY_THRESHOLD;

    const currentConfidence =
      step.confidence != null ? Number(step.confidence) : null;
    const downgradedConfidence =
      !verified && currentConfidence != null
        ? Math.min(currentConfidence, FAILED_CONFIDENCE_CAP)
        : currentConfidence;

    await db
      .update(processSteps)
      .set({
        citationVerified: verified,
        citationMatchScore: match.score.toFixed(2),
        citationMatchedLine: match.matchedText,
        citationVerifiedAt: now,
        ...(downgradedConfidence !== currentConfidence
          ? { confidence: downgradedConfidence!.toFixed(2) }
          : {}),
      })
      .where(eq(processSteps.id, step.id));

    if (verified) summary.verified++;
    else summary.failed++;
  }

  await logAudit({
    eventType: 'citations_verified',
    entityType: 'submission',
    entityId: submissionId,
    stage: 'ingest',
    actor: 'verifier',
    newValue: { ...summary },
  });

  return summary;
}

/** Verification rate for quality signals (M4 library uses this). */
export async function getCitationVerificationRate(
  processId: string,
): Promise<number | null> {
  const steps = await db
    .select({ citationVerified: processSteps.citationVerified })
    .from(processSteps)
    .where(
      and(eq(processSteps.processId, processId), isNotNull(processSteps.citationVerified)),
    );
  if (steps.length === 0) return null;
  return steps.filter((s) => s.citationVerified).length / steps.length;
}
