import { readFileSync } from 'fs';
import { join } from 'path';
import type { IdeaModel, ClaimedProcessStep, ClaimedMetric, ToolMentioned, Assumption, CategoryTag } from '@/lib/db/schema';
import type { FrameworkVariant } from '@/lib/frameworks/variants';

const TEMPLATE_PATH = join(
  process.cwd(),
  '..',
  'Autonomous-Business-Idea',
  '02-Analyze',
  'gap-analysis-extraction-prompt.md',
);

let cachedTemplate: string | null = null;

function loadTemplate(): string {
  if (!cachedTemplate) {
    cachedTemplate = readFileSync(TEMPLATE_PATH, 'utf-8');
  }
  return cachedTemplate;
}

function formatSteps(steps: ClaimedProcessStep[]): string {
  if (steps.length === 0) return 'No process steps were extracted from the source.';
  return steps
    .sort((a, b) => a.stepNumber - b.stepNumber)
    .map(
      (s) =>
        `${s.stepNumber}. [${s.category}] ${s.description} (confidence: ${s.confidence})`,
    )
    .join('\n');
}

function formatMetrics(metrics: ClaimedMetric[]): string {
  if (metrics.length === 0) return 'No metrics were extracted from the source.';
  return metrics
    .map((m) => `- **${m.metricName}**: ${m.value} — "${m.citation}"`)
    .join('\n');
}

function formatTools(tools: ToolMentioned[]): string {
  if (tools.length === 0) return 'No specific tools were mentioned.';
  return tools.map((t) => t.toolName).join(', ');
}

function formatAssumptions(assumptions: Assumption[]): string {
  if (assumptions.length === 0) return 'No assumptions were flagged during extraction.';
  return assumptions
    .map(
      (a) =>
        `- [${a.riskLevel.toUpperCase()}] ${a.statement} — Context: ${a.yourContext}`,
    )
    .join('\n');
}

function formatTags(tags: CategoryTag[]): string {
  if (tags.length === 0) return 'No tags assigned.';
  return tags.map((t) => t.tag).join(', ');
}

function formatFrameworkStages(variant: FrameworkVariant): string {
  return variant.stages
    .map((stage, i) => {
      const questions = stage.keyQuestions
        .map((q) => `   - ${q}`)
        .join('\n');
      return `### Stage ${i + 1}: ${stage.name}\n\n${stage.description}\n\n**Key questions to evaluate:**\n${questions}`;
    })
    .join('\n\n');
}

export function buildAnalyzePrompt(params: {
  ideaModel: IdeaModel;
  claimedSteps: ClaimedProcessStep[];
  claimedMetrics: ClaimedMetric[];
  tools: ToolMentioned[];
  assumptions: Assumption[];
  tags: CategoryTag[];
  frameworkVariant: FrameworkVariant;
}): string {
  const {
    ideaModel,
    claimedSteps,
    claimedMetrics,
    tools,
    assumptions,
    tags,
    frameworkVariant,
  } = params;

  const template = loadTemplate();

  return template
    .replace('{{idea_model_summary}}', ideaModel.summary)
    .replace(/\{\{business_model_type\}\}/g, ideaModel.businessModelType)
    .replace(/\{\{framework_variant\}\}/g, frameworkVariant.key)
    .replace('{{claimed_process_steps}}', formatSteps(claimedSteps))
    .replace('{{claimed_metrics}}', formatMetrics(claimedMetrics))
    .replace('{{tools_mentioned}}', formatTools(tools))
    .replace('{{assumptions}}', formatAssumptions(assumptions))
    .replace('{{category_tags}}', formatTags(tags))
    .replace('{{framework_stages}}', formatFrameworkStages(frameworkVariant));
}

/** Clear the cached template (useful for testing). */
export function clearTemplateCache(): void {
  cachedTemplate = null;
}
