import type { WorkflowSpec, WorkflowSpecStep } from './types';

// ============================================================================
// compileSpecToPrompt — turn an editable WorkflowSpec into the generation
// prompt sent through the generic Claude Phase Runner (phase 'workflow_gen').
// Pure string formatting; the hard rules mirror the n8n-process-builder
// discipline (scripts/n8n/node-builders.mjs) and the local validator
// (lib/workflow-designer/validate.ts) enforces them on the way back.
// ============================================================================

function triggerRequirement(spec: WorkflowSpec): string {
  if (spec.reusable) {
    return (
      'This is a REUSABLE SUB-WORKFLOW: the first node MUST be an ' +
      '"n8n-nodes-base.executeWorkflowTrigger" node (Execute Workflow Trigger) ' +
      'so parent workflows can call it with the inputs listed below.'
    );
  }
  switch (spec.trigger.type) {
    case 'webhook':
      return (
        'The first node MUST be an "n8n-nodes-base.webhook" trigger (typeVersion 2, ' +
        `httpMethod POST, responseMode "onReceived") with path "${
          spec.trigger.config?.path ?? 'workflow-' + slugPath(spec.name)
        }".`
      );
    case 'schedule':
      return (
        'The first node MUST be an "n8n-nodes-base.scheduleTrigger" trigger (typeVersion 1.2)' +
        (spec.trigger.config?.cron
          ? ` using the cron expression "${spec.trigger.config.cron}".`
          : ' with a sensible default interval.')
      );
    case 'manual':
    default:
      return 'The first node MUST be an "n8n-nodes-base.manualTrigger" trigger (When clicking Execute).';
  }
}

function slugPath(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function formatStep(step: WorkflowSpecStep): string {
  const lines = [
    `### Step ${step.stepNumber}: ${step.title} [mode: ${step.mode}]`,
    step.instruction,
  ];
  if (step.toolHint) lines.push(`Tool hint: ${step.toolHint}`);
  if (step.credentialKey) {
    lines.push(
      `Credential: use the placeholder REPLACE_WITH_${step.credentialKey
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')} wherever this step needs a credential value.`,
    );
  }
  if (step.notes) lines.push(`Notes: ${step.notes}`);
  return lines.join('\n');
}

export function compileSpecToPrompt(spec: WorkflowSpec): string {
  const automateSteps = spec.steps.filter((s) => s.mode === 'automate');
  const gateSteps = spec.steps.filter((s) => s.mode === 'human_gate');
  const skipSteps = spec.steps.filter((s) => s.mode === 'skip');

  const inputsText =
    spec.inputs.length > 0
      ? spec.inputs
          .map(
            (i) =>
              `- ${i.name}: ${i.description}${i.example ? ` (example: ${i.example})` : ''}`,
          )
          .join('\n')
      : '- (none specified)';

  const outputsText =
    spec.outputs.length > 0
      ? spec.outputs.map((o) => `- ${o.name}: ${o.description}`).join('\n')
      : '- (none specified)';

  const errorPolicyText =
    spec.errorPolicy === 'stop'
      ? 'Error policy: STOP — leave node error handling at the default so any node failure halts the workflow execution.'
      : 'Error policy: CONTINUE AND FLAG — set onError: "continueRegularOutput" on fallible nodes and make the final output include an "errors" field flagging any step that failed, so the run completes with problems surfaced rather than halting.';

  return `You are an expert n8n workflow engineer. Design a complete, import-ready n8n workflow implementing the business process specified below.

## Workflow

Name: ${spec.name}
${spec.description ? `Description: ${spec.description}\n` : ''}
## Trigger

${triggerRequirement(spec)}

## Inputs (provided to the workflow at trigger time)

${inputsText}

## Process Steps

${spec.steps.map(formatStep).join('\n\n')}

## Expected Outputs

${outputsText}

## Error Handling

${errorPolicyText}

## HARD RULES — the output is machine-validated and rejected if any rule is violated

1. Output ONLY one valid JSON object. No markdown fences, no commentary, no text before or after the JSON.
2. The JSON object must have EXACTLY these top-level fields and no others: "name", "nodes", "connections", "settings". Use {"executionOrder": "v1"} for settings.
3. Every node must have ALL of: "id" (unique string), "name" (unique string), "type", "typeVersion" (number), "position" ([x, y] numbers), "parameters" (object).
4. The FIRST node in "nodes" must be the trigger described in the Trigger section, and the workflow must contain exactly one trigger node.
5. Every step with mode "automate" must be implemented by one or more appropriate n8n nodes (httpRequest, code, set, if, etc.) named clearly after the step.
6. Every step with mode "human_gate" must become an explicit manual-approval node — use an "n8n-nodes-base.wait" node (or equivalent explicit approval node) named after the step (e.g. "Human Gate — ${gateSteps[0]?.title ?? '<step title>'}") so a human must resume the workflow there.${gateSteps.length > 0 ? `\n   Human gate steps: ${gateSteps.map((s) => `#${s.stepNumber} ${s.title}`).join('; ')}.` : ''}
7. Steps with mode "skip" must NOT become workflow nodes, but must be listed in a sticky-note node titled "Skipped steps".${skipSteps.length > 0 ? ` Skipped steps: ${skipSteps.map((s) => `#${s.stepNumber} ${s.title}`).join('; ')}.` : ' (No steps are skipped in this spec — omit that sticky note.)'}
8. NEVER include real credentials, API keys, tokens, or passwords. Wherever a credential value is needed, use a placeholder string of the form REPLACE_WITH_<CREDENTIAL_KEY> (e.g. REPLACE_WITH_APP_RADAR_API_KEY). Do not attach n8n "credentials" objects with real ids.
9. Every entry in "connections" must reference existing node names exactly (source keys and every target "node"). Use ONLY the "main" connection key — never an "error" connection key.
10. Include one "n8n-nodes-base.stickyNote" node summarizing the workflow's inputs, outputs, and required setup (credential placeholders to replace, external accounts needed) so a human importing it knows what to configure.
11. Steps that cannot be fully automated by an API (e.g. manual App Store browsing) should become a node that prepares/records the work (e.g. a code node emitting a checklist) rather than being silently dropped.

There are ${automateSteps.length} automate step(s), ${gateSteps.length} human_gate step(s), and ${skipSteps.length} skip step(s) in this spec.

Return the JSON object now.`;
}
