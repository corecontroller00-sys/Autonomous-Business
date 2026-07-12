/**
 * LLM fit assessment for gap → library matches (M6 gap filling).
 *
 * Vector similarity is a recall tool; this adds a cheap precision pass. For
 * each suggested match, a small Anthropic model judges whether the library
 * process actually fills the gap and writes verdict/score/rationale onto the
 * match row.
 *
 * Entirely optional: when ANTHROPIC_API_KEY is unset this is a no-op —
 * vector-only matching is fine. Never throws out of the top-level function.
 */

import { eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { gaps, gapLibraryMatches, libraryProcesses } from '@/lib/db/schema';
import { logApiCall } from '@/lib/audit/api-cost';
import type { ContentSnapshot } from './snapshot';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-haiku-4-5';
// claude-haiku-4-5 pricing: $1 / MTok input, $5 / MTok output.
const INPUT_USD_PER_TOKEN = 1 / 1_000_000;
const OUTPUT_USD_PER_TOKEN = 5 / 1_000_000;

export interface FitAssessment {
  verdict: 'strong' | 'partial' | 'poor';
  fit_score: number;
  rationale: string;
}

const VERDICTS = new Set(['strong', 'partial', 'poor']);

/**
 * Defensively parse the model output into a FitAssessment.
 * Accepts bare JSON, fenced JSON, or JSON embedded in prose. Returns null
 * when nothing usable can be extracted.
 */
export function parseFitAssessment(text: string): FitAssessment | null {
  const attempts: string[] = [text.trim()];

  // Fence-strip fallback: ```json ... ``` or ``` ... ```
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) attempts.push(fenced[1].trim());

  // Last resort: first {...} span in the text.
  const braces = text.match(/\{[\s\S]*\}/);
  if (braces) attempts.push(braces[0]);

  for (const candidate of attempts) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      const verdict = parsed.verdict;
      const score = parsed.fit_score;
      if (typeof verdict !== 'string' || !VERDICTS.has(verdict)) continue;
      if (typeof score !== 'number' || Number.isNaN(score)) continue;
      const rationale = typeof parsed.rationale === 'string' ? parsed.rationale : '';
      return {
        verdict: verdict as FitAssessment['verdict'],
        fit_score: Math.min(1, Math.max(0, score)),
        rationale: rationale.slice(0, 300),
      };
    } catch {
      // try the next extraction strategy
    }
  }
  return null;
}

function buildPrompt(input: {
  gapDescription: string;
  gapStage: string;
  processName: string;
  summary: string | null;
  goal: string;
  stepTitles: string[];
}): string {
  return [
    'You are assessing whether a reusable business process can fill a knowledge gap.',
    '',
    '## Gap',
    `Stage: ${input.gapStage}`,
    `Missing capability: ${input.gapDescription}`,
    '',
    '## Candidate library process',
    `Name: ${input.processName}`,
    `Goal: ${input.goal}`,
    input.summary ? `Summary: ${input.summary}` : '',
    input.stepTitles.length > 0 ? `Steps: ${input.stepTitles.join('; ')}` : '',
    '',
    'Does this process fill the gap? Respond with ONLY a JSON object (no markdown fences):',
    '{"verdict": "strong"|"partial"|"poor", "fit_score": <0-1>, "rationale": "<=300 chars"}',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

interface AnthropicMessagesResponse {
  content?: { type: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

/**
 * Assess the fit of suggested gap→library matches. No-op without
 * ANTHROPIC_API_KEY. Never throws.
 */
export async function assessMatchFit(matchIds: string[]): Promise<void> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || matchIds.length === 0) return;

  try {
    const matches = await db
      .select({
        id: gapLibraryMatches.id,
        status: gapLibraryMatches.status,
        gapDescription: gaps.description,
        gapStage: gaps.stage,
        processName: libraryProcesses.name,
        summary: libraryProcesses.summary,
        goal: libraryProcesses.goal,
        contentSnapshot: libraryProcesses.contentSnapshot,
      })
      .from(gapLibraryMatches)
      .innerJoin(gaps, eq(gapLibraryMatches.gapId, gaps.id))
      .innerJoin(
        libraryProcesses,
        eq(gapLibraryMatches.libraryProcessId, libraryProcesses.id),
      )
      .where(inArray(gapLibraryMatches.id, matchIds));

    for (const match of matches) {
      if (match.status !== 'suggested') continue;

      const snapshot = match.contentSnapshot as Partial<ContentSnapshot> | null;
      const stepTitles = Array.isArray(snapshot?.steps)
        ? snapshot.steps.map((s) => s.title).filter((t): t is string => typeof t === 'string')
        : [];

      const startedAt = Date.now();
      try {
        const res = await fetch(ANTHROPIC_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: MODEL,
            max_tokens: 512,
            messages: [
              {
                role: 'user',
                content: buildPrompt({
                  gapDescription: match.gapDescription,
                  gapStage: match.gapStage,
                  processName: match.processName,
                  summary: match.summary,
                  goal: match.goal,
                  stepTitles,
                }),
              },
            ],
          }),
        });

        if (!res.ok) {
          const detail = await res.text().catch(() => '');
          await logFitCall(null, Date.now() - startedAt, false, `HTTP ${res.status}: ${detail.slice(0, 300)}`);
          continue;
        }

        const json = (await res.json()) as AnthropicMessagesResponse;
        const text = json.content?.find((b) => b.type === 'text')?.text ?? '';
        await logFitCall(json.usage ?? null, Date.now() - startedAt, true);

        const assessment = parseFitAssessment(text);
        if (!assessment) {
          console.warn(`Fit assessment for match ${match.id}: unparseable model output — skipping update`);
          continue;
        }

        await db
          .update(gapLibraryMatches)
          .set({
            fitVerdict: assessment.verdict,
            fitScore: assessment.fit_score.toFixed(2),
            fitAssessment: assessment.rationale,
          })
          .where(eq(gapLibraryMatches.id, match.id));
      } catch (err) {
        console.error(`Fit assessment failed for match ${match.id}:`, err);
      }
    }
  } catch (err) {
    console.error('Fit assessment failed:', err);
  }
}

async function logFitCall(
  usage: { input_tokens?: number; output_tokens?: number } | null,
  durationMs: number,
  success: boolean,
  errorMessage?: string,
): Promise<void> {
  const inputTokens = usage?.input_tokens ?? 0;
  const outputTokens = usage?.output_tokens ?? 0;
  try {
    await logApiCall({
      stage: 'analyze',
      serviceName: 'anthropic',
      operation: 'fit_assessment',
      modelVersion: MODEL,
      inputTokens: usage ? inputTokens : undefined,
      outputTokens: usage ? outputTokens : undefined,
      estimatedCostUsd:
        inputTokens * INPUT_USD_PER_TOKEN + outputTokens * OUTPUT_USD_PER_TOKEN,
      requestDurationMs: durationMs,
      success,
      errorMessage,
    });
  } catch (err) {
    console.error('Failed to log fit assessment API call:', err);
  }
}
