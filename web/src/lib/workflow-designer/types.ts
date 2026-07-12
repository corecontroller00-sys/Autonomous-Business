import { z } from 'zod';

// ============================================================================
// Workflow Process Designer — spec types
//
// A WorkflowSpec is the structured, human-editable design for turning a
// library process into an n8n workflow. It is NOT the workflow itself: the
// spec compiles into a generation prompt (lib/workflow-designer/prompt.ts)
// and Claude produces the import-ready n8n workflow JSON.
// ============================================================================

export const triggerTypeSchema = z.enum(['webhook', 'schedule', 'manual']);
export const stepModeSchema = z.enum(['automate', 'human_gate', 'skip']);
export const errorPolicySchema = z.enum(['stop', 'continue_and_flag']);

export const workflowSpecTriggerSchema = z.object({
  type: triggerTypeSchema,
  config: z
    .object({
      /** Webhook path (trigger type 'webhook'). */
      path: z.string().optional(),
      /** Cron expression (trigger type 'schedule'). */
      cron: z.string().optional(),
    })
    .optional(),
});

export const workflowSpecInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
  example: z.string().optional(),
});

export const workflowSpecOutputSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
});

export const workflowSpecStepSchema = z.object({
  stepNumber: z.number().int().min(1),
  title: z.string().min(1),
  instruction: z.string().min(1),
  /**
   * automate    — becomes real n8n node(s)
   * human_gate  — becomes an explicit Wait/manual-approval node
   * skip        — omitted from the workflow, listed in a sticky note
   */
  mode: stepModeSchema,
  /** Tool/service suggestion for the implementing node (e.g. "App Radar"). */
  toolHint: z.string().optional(),
  /** Credential placeholder key → REPLACE_WITH_<CREDENTIAL_KEY> in the JSON. */
  credentialKey: z.string().optional(),
  notes: z.string().optional(),
});

/**
 * Parsing strips unknown keys (zod default), which also removes the
 * `_lastCompiledPrompt` stash written at generate time.
 */
export const workflowSpecSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
  trigger: workflowSpecTriggerSchema,
  inputs: z.array(workflowSpecInputSchema).default([]),
  steps: z.array(workflowSpecStepSchema).min(1),
  outputs: z.array(workflowSpecOutputSchema).default([]),
  errorPolicy: errorPolicySchema.default('stop'),
  /** true → sub-workflow (Execute Workflow Trigger); false → standalone. */
  reusable: z.boolean().default(false),
});

export type TriggerType = z.infer<typeof triggerTypeSchema>;
export type StepMode = z.infer<typeof stepModeSchema>;
export type ErrorPolicy = z.infer<typeof errorPolicySchema>;
export type WorkflowSpecTrigger = z.infer<typeof workflowSpecTriggerSchema>;
export type WorkflowSpecInput = z.infer<typeof workflowSpecInputSchema>;
export type WorkflowSpecOutput = z.infer<typeof workflowSpecOutputSchema>;
export type WorkflowSpecStep = z.infer<typeof workflowSpecStepSchema>;
export type WorkflowSpec = z.infer<typeof workflowSpecSchema>;

/** Key under which the compiled prompt is stashed in workflow_specs.spec. */
export const LAST_COMPILED_PROMPT_KEY = '_lastCompiledPrompt';
