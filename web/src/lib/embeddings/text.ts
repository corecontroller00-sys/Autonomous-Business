/**
 * Deterministic embed-text builders (M4 library core).
 *
 * Version tag: bump when the text format changes so stale embeddings can be
 * detected and re-embedded.
 */

export const EMBED_TEXT_VERSION = 'EMBED_TEXT_V1';

const LIBRARY_PROCESS_MAX_CHARS = 1500;

export interface LibraryProcessEmbedInput {
  name: string;
  businessFunction: string;
  category: string;
  goal: string;
  expectedOutcome?: string | null;
  stepTitles: string[];
}

/**
 * "name\nFunction: fn / cat\nGoal: ...\nOutcome: ...\nSteps: t1; t2; ..."
 * truncated to 1500 chars.
 */
export function libraryProcessEmbedText(input: LibraryProcessEmbedInput): string {
  const lines = [
    input.name,
    `Function: ${input.businessFunction} / ${input.category}`,
    `Goal: ${input.goal}`,
  ];
  if (input.expectedOutcome) {
    lines.push(`Outcome: ${input.expectedOutcome}`);
  }
  if (input.stepTitles.length > 0) {
    lines.push(`Steps: ${input.stepTitles.join('; ')}`);
  }
  return lines.join('\n').slice(0, LIBRARY_PROCESS_MAX_CHARS);
}

export interface GapEmbedInput {
  description: string;
  stage: string;
  processName: string;
  processGoal: string;
  processCategory: string;
}

/**
 * "Missing capability: ...\nStage: ...\nBusiness context: name — goal (category)"
 */
export function gapEmbedText(input: GapEmbedInput): string {
  return [
    `Missing capability: ${input.description}`,
    `Stage: ${input.stage}`,
    `Business context: ${input.processName} — ${input.processGoal} (${input.processCategory})`,
  ].join('\n');
}
