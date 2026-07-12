import type { WorkflowSpec, WorkflowSpecInput, WorkflowSpecStep } from './types';

// ============================================================================
// buildDefaultSpec — derive an initial WorkflowSpec from a library process
// contentSnapshot. Pure (no DB); the API layer passes the loaded row fields.
// ============================================================================

interface SnapshotStepLike {
  step_number?: number;
  title?: string;
  instruction?: string;
}

interface SnapshotToolLike {
  tool_name?: string;
  purpose?: string | null;
  is_required?: boolean;
}

export interface LibraryProcessLike {
  name: string;
  summary?: string | null;
  goal?: string | null;
  expectedOutcome?: string | null;
  /** jsonb — expected string[] but treated defensively. */
  prerequisites?: unknown;
  /** jsonb — expected { steps: [...], tools: [...] } but treated defensively. */
  contentSnapshot?: unknown;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** "Access to ASO Mobile (keyword discovery tool)" → "access_to_aso_mobile" */
function slugify(text: string, maxWords = 5): string {
  const words = text
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, maxWords);
  return words.join('_') || 'input';
}

/**
 * A toolHint is only assigned when it is OBVIOUS: the tool's name appears
 * verbatim (case-insensitive) in the step's title or instruction.
 */
function findToolHint(
  step: { title: string; instruction: string },
  tools: SnapshotToolLike[],
): string | undefined {
  const haystack = `${step.title} ${step.instruction}`.toLowerCase();
  for (const tool of tools) {
    const name = typeof tool.tool_name === 'string' ? tool.tool_name.trim() : '';
    if (name.length >= 3 && haystack.includes(name.toLowerCase())) {
      return name;
    }
  }
  return undefined;
}

export function buildDefaultSpec(process: LibraryProcessLike): WorkflowSpec {
  const snapshot =
    process.contentSnapshot && typeof process.contentSnapshot === 'object'
      ? (process.contentSnapshot as Record<string, unknown>)
      : {};

  const tools = asArray(snapshot.tools).filter(
    (t): t is SnapshotToolLike => !!t && typeof t === 'object',
  );

  const rawSteps = asArray(snapshot.steps)
    .filter((s): s is SnapshotStepLike => !!s && typeof s === 'object')
    .filter((s) => typeof s.title === 'string' || typeof s.instruction === 'string');

  const steps: WorkflowSpecStep[] = rawSteps
    .map((s, i) => {
      const title = (typeof s.title === 'string' && s.title) || `Step ${i + 1}`;
      const instruction =
        (typeof s.instruction === 'string' && s.instruction) || title;
      const stepNumber =
        typeof s.step_number === 'number' && s.step_number >= 1
          ? s.step_number
          : i + 1;
      const toolHint = findToolHint({ title, instruction }, tools);
      return {
        stepNumber,
        title,
        instruction,
        mode: 'automate' as const,
        ...(toolHint ? { toolHint } : {}),
      };
    })
    .sort((a, b) => a.stepNumber - b.stepNumber);

  const inputs: WorkflowSpecInput[] = asArray(process.prerequisites)
    .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    .map((p) => ({ name: slugify(p), description: p }));

  const outputs =
    typeof process.expectedOutcome === 'string' && process.expectedOutcome.trim()
      ? [{ name: 'expected_outcome', description: process.expectedOutcome.trim() }]
      : [];

  return {
    name: process.name,
    description: process.summary?.trim() || process.goal?.trim() || '',
    trigger: { type: 'manual' },
    inputs,
    steps:
      steps.length > 0
        ? steps
        : [
            {
              stepNumber: 1,
              title: 'Define the process',
              instruction:
                process.goal?.trim() ||
                'This library process has no snapshot steps — describe the work to automate.',
              mode: 'automate' as const,
            },
          ],
    outputs,
    errorPolicy: 'stop',
    reusable: false,
  };
}
