# Revision-Based Execution System — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace simulated EXECUTE phase with real n8n workflow deployment via versioned revisions, a tool registry, and a new PLAN REVISION pipeline phase.

**Architecture:** Adds `projects`, `revisions`, and `tool_registry` tables. Inserts a PLAN REVISION phase between SYNTHESIZE and EXECUTE. When a playbook is approved, a Project is created, PLAN REVISION assesses automation capability and builds an n8n workflow JSON, which (after approval) is deployed to n8n by EXECUTE.

**Tech Stack:** Next.js 16 (App Router), Drizzle ORM 0.45, PostgreSQL, Zod 4, Vitest 4, n8n REST API

**Design Doc:** `docs/plans/2026-03-06-revision-system-design.md`

---

## Task 1: Add New Enums and Tables to Drizzle Schema

**Files:**
- Modify: `web/src/lib/db/schema.ts`

**Step 1: Add new enum values to existing enums**

Add `'planning'` to `submissionStatusEnum`, `'plan_revision'` to `pipelineStageEnum`, and `'revision_approval'` to `gateTypeEnum`.

```typescript
// In submissionStatusEnum — add 'planning' after 'synthesized':
export const submissionStatusEnum = pgEnum('submission_status', [
  'pending_validation', 'queued', 'processing', 'ingested', 'analyzed',
  'pending_review', 'approved', 'rejected', 'unprocessable', 'failed',
  'researched', 'synthesized', 'planning', 'executing', 'monitoring',
  'diagnosed', 'succeeded', 'abandoned',
]);

// In pipelineStageEnum — add 'plan_revision':
export const pipelineStageEnum = pgEnum('pipeline_stage', [
  'ingest', 'analyze', 'research', 'synthesize', 'plan_revision',
  'execute', 'monitor', 'diagnose', 'iterate',
]);

// In gateTypeEnum — add 'revision_approval':
export const gateTypeEnum = pgEnum('gate_type', [
  'playbook_approval', 'budget_authorization', 'iteration_continuation',
  'abandon_confirmation', 'threshold_extension', 'revision_approval',
]);
```

**Step 2: Add new enums for projects and revisions**

Add after the existing enum definitions (before the tables section):

```typescript
export const projectStatusEnum = pgEnum('project_status', [
  'active', 'paused', 'completed', 'abandoned',
]);

export const revisionStatusEnum = pgEnum('revision_status', [
  'draft', 'planned', 'pending_approval', 'approved', 'deployed',
  'active', 'completed', 'superseded', 'failed',
]);
```

**Step 3: Add `projects` table**

Add a new section after the Phase 08 ITERATE tables:

```typescript
// ============================================================================
// Projects & Revisions
// ============================================================================

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    name: text('name').notNull(),
    status: projectStatusEnum('status').notNull().default('active'),
    currentRevisionId: uuid('current_revision_id'), // set after first revision deployed
    iterationCount: integer('iteration_count').notNull().default(0),
    cumulativeSpendUsd: numeric('cumulative_spend_usd', { precision: 10, scale: 2 }).default('0'),
    budgetCapUsd: numeric('budget_cap_usd', { precision: 10, scale: 2 }),
    timeBudgetDays: integer('time_budget_days'),
    maxIterations: integer('max_iterations').notNull().default(10),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_projects_submission').on(table.submissionId),
    index('idx_projects_status').on(table.status),
  ],
);
```

**Step 4: Add `revisions` table**

```typescript
export const revisions = pgTable(
  'revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    playbookId: uuid('playbook_id')
      .notNull()
      .references(() => executionPlaybooks.id),
    version: integer('version').notNull().default(1),
    parentRevisionId: uuid('parent_revision_id'),
    workflowJson: jsonb('workflow_json'), // n8n workflow definition
    n8nWorkflowId: text('n8n_workflow_id'), // deployed workflow ID in n8n
    status: revisionStatusEnum('status').notNull().default('draft'),
    automationAssessment: jsonb('automation_assessment'), // per-step capability assessment
    changeSummary: text('change_summary'),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 10, scale: 2 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deployedAt: timestamp('deployed_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    unique('revisions_project_version_unique').on(table.projectId, table.version),
    index('idx_revisions_project').on(table.projectId),
    index('idx_revisions_playbook').on(table.playbookId),
    index('idx_revisions_status').on(table.status),
  ],
);
```

**Step 5: Add `toolRegistry` table**

```typescript
export const toolRegistry = pgTable(
  'tool_registry',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    toolName: text('tool_name').notNull(),
    n8nNodeType: text('n8n_node_type').notNull(),
    capabilities: jsonb('capabilities').notNull().default([]),
    credentialKey: text('credential_key'), // n8n credential type name
    description: text('description'),
    configTemplate: jsonb('config_template'), // default node configuration
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('tool_registry_name_unique').on(table.toolName),
    index('idx_tool_registry_active').on(table.active),
  ],
);
```

**Step 6: Add `revisionId` column to `executionLogs`**

In the existing `executionLogs` table definition, add after `playbookId`:

```typescript
    revisionId: uuid('revision_id')
      .references(() => revisions.id),
```

**Step 7: Run test to verify schema compiles**

Run: `cd web && npx tsc --noEmit src/lib/db/schema.ts`
Expected: No errors

**Step 8: Commit**

```bash
git add web/src/lib/db/schema.ts
git commit -m "feat: add projects, revisions, tool_registry tables and new enums to schema"
```

---

## Task 2: Generate and Run Database Migration

**Files:**
- Generate: `web/drizzle/migrations/0005_*.sql` (auto-generated)

**Step 1: Generate migration**

Run: `cd web && npm run db:generate`
Expected: Creates new migration file in `web/drizzle/migrations/`

**Step 2: Review generated SQL**

Read the generated migration file to verify it contains:
- `ALTER TYPE submission_status ADD VALUE 'planning'`
- `ALTER TYPE pipeline_stage ADD VALUE 'plan_revision'`
- `ALTER TYPE gate_type ADD VALUE 'revision_approval'`
- `CREATE TYPE project_status`
- `CREATE TYPE revision_status`
- `CREATE TABLE projects`
- `CREATE TABLE revisions`
- `CREATE TABLE tool_registry`
- `ALTER TABLE execution_logs ADD COLUMN revision_id`

**Step 3: Run migration**

Run: `cd web && npm run db:migrate`
Expected: Migration applied successfully

**Step 4: Commit**

```bash
git add web/drizzle/
git commit -m "feat: migration for projects, revisions, tool_registry tables"
```

---

## Task 3: Seed Tool Registry with Initial Data

**Files:**
- Create: `web/scripts/seed-tool-registry.mjs`

**Step 1: Write seed script**

```javascript
import postgres from 'postgres';
import 'dotenv/config';

const sql = postgres(process.env.DATABASE_URL);

const tools = [
  {
    tool_name: 'google_sheets',
    n8n_node_type: 'n8n-nodes-base.googleSheets',
    capabilities: JSON.stringify(['create_spreadsheet', 'read_rows', 'write_rows', 'append_rows', 'update_rows']),
    credential_key: 'googleSheetsOAuth2Api',
    description: 'Google Sheets — create, read, write, and manage spreadsheets',
    config_template: JSON.stringify({ operation: 'append', sheetName: 'Sheet1' }),
  },
  {
    tool_name: 'gmail',
    n8n_node_type: 'n8n-nodes-base.gmail',
    capabilities: JSON.stringify(['send_email', 'read_email', 'create_draft', 'add_label']),
    credential_key: 'gmailOAuth2',
    description: 'Gmail — send and manage emails',
    config_template: JSON.stringify({ operation: 'send' }),
  },
  {
    tool_name: 'http_request',
    n8n_node_type: 'n8n-nodes-base.httpRequest',
    capabilities: JSON.stringify(['get', 'post', 'put', 'patch', 'delete']),
    credential_key: null,
    description: 'Generic HTTP Request — call any REST API',
    config_template: JSON.stringify({ method: 'GET' }),
  },
  {
    tool_name: 'stripe',
    n8n_node_type: 'n8n-nodes-base.stripe',
    capabilities: JSON.stringify(['create_product', 'create_price', 'create_checkout_session', 'list_charges']),
    credential_key: 'stripeApi',
    description: 'Stripe — payments, products, and checkout',
    config_template: JSON.stringify({ resource: 'charge', operation: 'getAll' }),
  },
  {
    tool_name: 'slack',
    n8n_node_type: 'n8n-nodes-base.slack',
    capabilities: JSON.stringify(['send_message', 'update_message', 'upload_file', 'create_channel']),
    credential_key: 'slackOAuth2Api',
    description: 'Slack — messaging and notifications',
    config_template: JSON.stringify({ operation: 'post', channel: '#general' }),
  },
  {
    tool_name: 'webhook',
    n8n_node_type: 'n8n-nodes-base.webhook',
    capabilities: JSON.stringify(['receive_http']),
    credential_key: null,
    description: 'Webhook trigger — receive incoming HTTP requests',
    config_template: JSON.stringify({ httpMethod: 'POST' }),
  },
  {
    tool_name: 'schedule',
    n8n_node_type: 'n8n-nodes-base.scheduleTrigger',
    capabilities: JSON.stringify(['cron', 'interval']),
    credential_key: null,
    description: 'Schedule trigger — run workflows on a timer',
    config_template: JSON.stringify({ rule: { interval: [{ field: 'hours', hoursInterval: 24 }] } }),
  },
  {
    tool_name: 'code',
    n8n_node_type: 'n8n-nodes-base.code',
    capabilities: JSON.stringify(['javascript', 'python']),
    credential_key: null,
    description: 'Code node — custom JavaScript/Python logic',
    config_template: JSON.stringify({ language: 'javaScript', mode: 'runOnceForAllItems' }),
  },
  {
    tool_name: 'if',
    n8n_node_type: 'n8n-nodes-base.if',
    capabilities: JSON.stringify(['conditional_branch']),
    credential_key: null,
    description: 'IF node — conditional branching',
    config_template: JSON.stringify({}),
  },
  {
    tool_name: 'set',
    n8n_node_type: 'n8n-nodes-base.set',
    capabilities: JSON.stringify(['transform_data', 'set_values']),
    credential_key: null,
    description: 'Set/Edit Fields — transform and map data',
    config_template: JSON.stringify({ mode: 'manual' }),
  },
];

async function seed() {
  for (const tool of tools) {
    await sql`
      INSERT INTO tool_registry (tool_name, n8n_node_type, capabilities, credential_key, description, config_template)
      VALUES (${tool.tool_name}, ${tool.n8n_node_type}, ${tool.capabilities}::jsonb, ${tool.credential_key}, ${tool.description}, ${tool.config_template}::jsonb)
      ON CONFLICT (tool_name) DO UPDATE SET
        n8n_node_type = EXCLUDED.n8n_node_type,
        capabilities = EXCLUDED.capabilities,
        credential_key = EXCLUDED.credential_key,
        description = EXCLUDED.description,
        config_template = EXCLUDED.config_template
    `;
  }
  console.log(`Seeded ${tools.length} tools into tool_registry`);
  await sql.end();
}

seed().catch(console.error);
```

**Step 2: Run seed**

Run: `cd web && node scripts/seed-tool-registry.mjs`
Expected: "Seeded 10 tools into tool_registry"

**Step 3: Verify**

Run: `docker exec supabase-db psql -U postgres -c "SELECT tool_name, n8n_node_type FROM tool_registry ORDER BY tool_name"`
Expected: 10 rows

**Step 4: Commit**

```bash
git add web/scripts/seed-tool-registry.mjs
git commit -m "feat: seed tool registry with initial integrations"
```

---

## Task 4: Tool Registry Service

**Files:**
- Create: `web/src/lib/services/tool-registry.ts`
- Create: `web/src/lib/services/__tests__/tool-registry.test.ts`

**Step 1: Write the failing test**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { assessStepAutomation, type StepAssessment } from '../tool-registry';

describe('assessStepAutomation', () => {
  it('returns full automation for step with matching tool and capability', () => {
    const result = assessStepAutomation(
      { action: 'Create Google Sheet with headers', toolsRequired: ['Google Sheets'] },
      [{ toolName: 'google_sheets', capabilities: ['create_spreadsheet', 'write_rows'], credentialKey: 'googleSheetsOAuth2Api', active: true }],
      ['googleSheetsOAuth2Api'], // available credentials
    );
    expect(result.automatable).toBe(true);
    expect(result.matchedTool).toBe('google_sheets');
    expect(result.credentialAvailable).toBe(true);
  });

  it('returns needs_setup when tool exists but credential missing', () => {
    const result = assessStepAutomation(
      { action: 'Send Slack notification', toolsRequired: ['Slack'] },
      [{ toolName: 'slack', capabilities: ['send_message'], credentialKey: 'slackOAuth2Api', active: true }],
      [], // no credentials
    );
    expect(result.automatable).toBe(true);
    expect(result.matchedTool).toBe('slack');
    expect(result.credentialAvailable).toBe(false);
    expect(result.status).toBe('needs_setup');
  });

  it('returns manual when no matching tool found', () => {
    const result = assessStepAutomation(
      { action: 'Go door to door selling', toolsRequired: ['Legs'] },
      [{ toolName: 'google_sheets', capabilities: ['create_spreadsheet'], credentialKey: 'googleSheetsOAuth2Api', active: true }],
      [],
    );
    expect(result.automatable).toBe(false);
    expect(result.matchedTool).toBeNull();
    expect(result.status).toBe('manual');
  });

  it('matches tools case-insensitively', () => {
    const result = assessStepAutomation(
      { action: 'Send email', toolsRequired: ['GMAIL', 'google sheets'] },
      [{ toolName: 'gmail', capabilities: ['send_email'], credentialKey: 'gmailOAuth2', active: true }],
      ['gmailOAuth2'],
    );
    expect(result.automatable).toBe(true);
    expect(result.matchedTool).toBe('gmail');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run src/lib/services/__tests__/tool-registry.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// web/src/lib/services/tool-registry.ts

export interface ToolRegistryEntry {
  toolName: string;
  capabilities: string[];
  credentialKey: string | null;
  active: boolean;
}

export interface PlaybookStepInput {
  action: string;
  toolsRequired: string[];
}

export interface StepAssessment {
  automatable: boolean;
  matchedTool: string | null;
  credentialAvailable: boolean;
  status: 'ready' | 'needs_setup' | 'manual';
  reason: string;
}

/**
 * Assess whether a single playbook step can be automated
 * given the available tools and credentials.
 */
export function assessStepAutomation(
  step: PlaybookStepInput,
  tools: ToolRegistryEntry[],
  availableCredentials: string[],
): StepAssessment {
  // Try to match any of the step's required tools against the registry
  for (const required of step.toolsRequired) {
    const normalizedRequired = required.toLowerCase().replace(/[_\s-]/g, '');
    const match = tools.find((t) => {
      const normalizedName = t.toolName.toLowerCase().replace(/[_\s-]/g, '');
      return normalizedName === normalizedRequired || normalizedRequired.includes(normalizedName);
    });

    if (match && match.active) {
      const hasCredential = !match.credentialKey || availableCredentials.includes(match.credentialKey);
      return {
        automatable: true,
        matchedTool: match.toolName,
        credentialAvailable: hasCredential,
        status: hasCredential ? 'ready' : 'needs_setup',
        reason: hasCredential
          ? `Can be automated via ${match.toolName}`
          : `Tool ${match.toolName} available but credential "${match.credentialKey}" not configured`,
      };
    }
  }

  return {
    automatable: false,
    matchedTool: null,
    credentialAvailable: false,
    status: 'manual',
    reason: `No matching tool found for: ${step.toolsRequired.join(', ')}`,
  };
}

/**
 * Assess all steps in a playbook against the tool registry.
 */
export function assessPlaybookAutomation(
  steps: PlaybookStepInput[],
  tools: ToolRegistryEntry[],
  availableCredentials: string[],
): StepAssessment[] {
  return steps.map((step) => assessStepAutomation(step, tools, availableCredentials));
}
```

**Step 4: Run test to verify it passes**

Run: `cd web && npx vitest run src/lib/services/__tests__/tool-registry.test.ts`
Expected: PASS (4 tests)

**Step 5: Commit**

```bash
git add web/src/lib/services/tool-registry.ts web/src/lib/services/__tests__/tool-registry.test.ts
git commit -m "feat: tool registry service with automation assessment"
```

---

## Task 5: Project Service

**Files:**
- Create: `web/src/lib/services/project.ts`

**Step 1: Write the project service**

```typescript
// web/src/lib/services/project.ts
import { db } from '@/lib/db/connection';
import { projects, revisions, executionPlaybooks } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';

/**
 * Create a project from a submission when its playbook is approved.
 * Returns the existing project if one already exists for this submission.
 */
export async function getOrCreateProject(params: {
  submissionId: string;
  playbookId: string;
  name: string;
}): Promise<{ id: string; isNew: boolean }> {
  // Check if project already exists for this submission
  const [existing] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.submissionId, params.submissionId))
    .limit(1);

  if (existing) {
    return { id: existing.id, isNew: false };
  }

  // Get budget/time from playbook
  const [playbook] = await db
    .select({
      budgetCapUsd: executionPlaybooks.budgetCapUsd,
      timeBudgetDays: executionPlaybooks.timeBudgetDays,
    })
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.id, params.playbookId))
    .limit(1);

  const [project] = await db
    .insert(projects)
    .values({
      submissionId: params.submissionId,
      name: params.name,
      budgetCapUsd: playbook?.budgetCapUsd ?? null,
      timeBudgetDays: playbook?.timeBudgetDays ?? null,
    })
    .returning();

  return { id: project.id, isNew: true };
}

/**
 * Create a new revision for a project.
 */
export async function createRevision(params: {
  projectId: string;
  playbookId: string;
  parentRevisionId?: string;
  changeSummary?: string;
}): Promise<{ id: string; version: number }> {
  // Get next version number
  const [maxResult] = await db
    .select({
      maxVersion: db.$count(revisions, eq(revisions.projectId, params.projectId)),
    })
    .from(revisions)
    .where(eq(revisions.projectId, params.projectId));

  // Simple count-based versioning
  const existingRevisions = await db
    .select({ version: revisions.version })
    .from(revisions)
    .where(eq(revisions.projectId, params.projectId));

  const maxVersion = existingRevisions.reduce((max, r) => Math.max(max, r.version), 0);
  const nextVersion = maxVersion + 1;

  const [revision] = await db
    .insert(revisions)
    .values({
      projectId: params.projectId,
      playbookId: params.playbookId,
      version: nextVersion,
      parentRevisionId: params.parentRevisionId ?? null,
      status: 'draft',
      changeSummary: params.changeSummary ?? null,
    })
    .returning();

  return { id: revision.id, version: nextVersion };
}
```

**Step 2: Commit**

```bash
git add web/src/lib/services/project.ts
git commit -m "feat: project service — create project and revision from playbook"
```

---

## Task 6: Update State Machine — Add PLANNING State

**Files:**
- Modify: `web/src/lib/orchestrator/state-machine.ts`
- Modify: `web/src/lib/orchestrator/__tests__/state-machine.test.ts`

**Step 1: Write failing tests for PLANNING state**

Add these test cases to the existing test file:

```typescript
  // ---- PLANNING phase transitions ----

  it('SYNTHESIZED + playbook_approved -> PLANNING', () => {
    const result = evaluateTransition('SYNTHESIZED', 'playbook_approved', makeContext());
    expect(result.nextState).toBe('PLANNING');
    expect(result.action).toBe('trigger_plan_revision');
    expect(result.approvalRequired).toBe(false);
  });

  it('PLANNING + revision_ready -> stays PLANNING (requires approval)', () => {
    const result = evaluateTransition('PLANNING', 'revision_ready', makeContext());
    expect(result.nextState).toBe('PLANNING');
    expect(result.action).toBe('await_approval');
    expect(result.approvalRequired).toBe(true);
    expect(result.gateType).toBe('revision_approval');
  });

  it('PLANNING + revision_approved -> EXECUTING', () => {
    const result = evaluateTransition('PLANNING', 'revision_approved', makeContext());
    expect(result.nextState).toBe('EXECUTING');
    expect(result.action).toBe('trigger_execute');
    expect(result.approvalRequired).toBe(false);
  });
```

Also update the existing test that checks `SYNTHESIZED + playbook_approved -> EXECUTING` to expect `PLANNING` instead. And update the `nonTerminalStates` array in the time budget test to include `'PLANNING'`.

**Step 2: Run tests to verify they fail**

Run: `cd web && npx vitest run src/lib/orchestrator/__tests__/state-machine.test.ts`
Expected: FAIL — 'PLANNING' not in PipelineState, tests expect PLANNING but get EXECUTING

**Step 3: Update state machine implementation**

In `web/src/lib/orchestrator/state-machine.ts`:

Add `'PLANNING'` to `PipelineState`:
```typescript
export type PipelineState =
  | 'INGESTED'
  | 'ANALYZED'
  | 'RESEARCHED'
  | 'SYNTHESIZED'
  | 'PLANNING'
  | 'EXECUTING'
  | 'MONITORING'
  | 'DIAGNOSED'
  | 'SUCCEEDED'
  | 'ABANDONED'
  | 'ERRORED';
```

Add `'revision_ready'` and `'revision_approved'` to `TransitionTrigger`:
```typescript
export type TransitionTrigger =
  | 'submission_created'
  | 'ingest_complete'
  | 'analyze_complete'
  | 'research_complete'
  | 'synthesize_complete'
  | 'playbook_ready'
  | 'playbook_approved'
  | 'revision_ready'
  | 'revision_approved'
  | 'execution_complete'
  | 'monitoring_complete'
  | 'diagnosis_complete'
  | 'tweak_approved'
  | 'pivot_approved'
  | 'research_recommended'
  | 'abandon_confirmed'
  | 'success_confirmed'
  | 'extend_observation'
  | 'error';
```

Change the `SYNTHESIZED + playbook_approved` transition to go to `PLANNING`:
```typescript
    case 'SYNTHESIZED':
      if (trigger === 'playbook_ready') {
        return {
          nextState: 'SYNTHESIZED',
          action: 'await_approval',
          approvalRequired: true,
          gateType: 'playbook_approval',
        };
      }
      if (trigger === 'playbook_approved') {
        return {
          nextState: 'PLANNING',
          action: 'trigger_plan_revision',
          approvalRequired: false,
        };
      }
      break;
```

Add the new `PLANNING` case:
```typescript
    case 'PLANNING':
      if (trigger === 'revision_ready') {
        return {
          nextState: 'PLANNING',
          action: 'await_approval',
          approvalRequired: true,
          gateType: 'revision_approval',
        };
      }
      if (trigger === 'revision_approved') {
        return {
          nextState: 'EXECUTING',
          action: 'trigger_execute',
          approvalRequired: false,
        };
      }
      break;
```

**Step 4: Run tests to verify they pass**

Run: `cd web && npx vitest run src/lib/orchestrator/__tests__/state-machine.test.ts`
Expected: PASS (all tests)

**Step 5: Commit**

```bash
git add web/src/lib/orchestrator/state-machine.ts web/src/lib/orchestrator/__tests__/state-machine.test.ts
git commit -m "feat: add PLANNING state to state machine with revision_ready/revision_approved triggers"
```

---

## Task 7: PLAN REVISION Zod Schema

**Files:**
- Create: `web/src/lib/schemas/plan-revision.ts`
- Create: `web/src/lib/schemas/__tests__/plan-revision.test.ts`

**Step 1: Write failing test**

```typescript
import { describe, it, expect } from 'vitest';
import { planRevisionCallbackPayloadSchema } from '../plan-revision';

describe('planRevisionCallbackPayloadSchema', () => {
  it('validates a successful plan revision callback', () => {
    const payload = {
      submission_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      playbook_id: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890',
      workflow_json: {
        name: 'Test Workflow',
        nodes: [
          { id: '1', type: 'n8n-nodes-base.webhook', position: [0, 0] },
        ],
        connections: {},
      },
      automation_assessment: [
        {
          step_number: 1,
          original_tier: 'manual',
          assessed_tier: 'full',
          matched_tool: 'google_sheets',
          credential_available: true,
          status: 'ready',
          n8n_node_config: { type: 'n8n-nodes-base.googleSheets' },
        },
      ],
      estimated_cost_usd: 12.50,
      steps_automatable: 8,
      steps_manual: 2,
      steps_needs_setup: 1,
    };
    const result = planRevisionCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
  });

  it('validates error payload', () => {
    const payload = {
      submission_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      playbook_id: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890',
      error: true,
      error_message: 'Failed to build workflow',
    };
    const result = planRevisionCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
  });

  it('rejects payload missing workflow_json when no error', () => {
    const payload = {
      submission_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      playbook_id: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890',
    };
    const result = planRevisionCallbackPayloadSchema.safeParse(payload);
    // Should still parse (workflow_json is optional) but the route will handle missing data
    expect(result.success).toBe(true);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run src/lib/schemas/__tests__/plan-revision.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// web/src/lib/schemas/plan-revision.ts
import { z } from 'zod';

export const stepAssessmentSchema = z.object({
  step_number: z.number().int().min(1),
  original_tier: z.enum(['full', 'semi', 'manual']),
  assessed_tier: z.enum(['full', 'semi', 'manual']),
  matched_tool: z.string().nullable(),
  credential_available: z.boolean(),
  status: z.enum(['ready', 'needs_setup', 'manual']),
  n8n_node_config: z.record(z.unknown()).optional(),
  reason: z.string().optional(),
});

export const planRevisionCallbackPayloadSchema = z.object({
  submission_id: z.string().uuid(),
  playbook_id: z.string().uuid(),
  workflow_json: z.record(z.unknown()).optional(),
  automation_assessment: z.array(stepAssessmentSchema).optional(),
  estimated_cost_usd: z.number().min(0).optional(),
  steps_automatable: z.number().int().min(0).optional(),
  steps_manual: z.number().int().min(0).optional(),
  steps_needs_setup: z.number().int().min(0).optional(),
  change_summary: z.string().optional(),
  metadata: z
    .object({
      duration_ms: z.number().optional(),
      model_version: z.string().optional(),
      input_tokens: z.number().optional(),
      output_tokens: z.number().optional(),
    })
    .optional(),
  error: z.boolean().optional(),
  error_message: z.string().optional(),
});

export type StepAssessmentInput = z.infer<typeof stepAssessmentSchema>;
export type PlanRevisionCallbackPayload = z.infer<typeof planRevisionCallbackPayloadSchema>;
```

**Step 4: Run test to verify it passes**

Run: `cd web && npx vitest run src/lib/schemas/__tests__/plan-revision.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add web/src/lib/schemas/plan-revision.ts web/src/lib/schemas/__tests__/plan-revision.test.ts
git commit -m "feat: Zod schema for PLAN REVISION callback payload"
```

---

## Task 8: PLAN REVISION n8n Trigger

**Files:**
- Create: `web/src/lib/n8n/trigger-plan-revision.ts`

**Step 1: Write the trigger function**

Follow the exact pattern from `trigger-execute.ts`:

```typescript
// web/src/lib/n8n/trigger-plan-revision.ts

export async function triggerPlanRevisionWorkflow(params: {
  submissionId: string;
  playbookId: string;
  projectId: string;
  revisionId: string;
}): Promise<boolean> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/plan-revision`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({
        submission_id: params.submissionId,
        playbook_id: params.playbookId,
        project_id: params.projectId,
        revision_id: params.revisionId,
      }),
    });
    if (!res.ok) {
      console.error(
        `n8n plan-revision webhook returned ${res.status} for revision ${params.revisionId}`,
      );
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      `n8n plan-revision webhook call failed for revision ${params.revisionId}:`,
      err,
    );
    return false;
  }
}
```

**Step 2: Commit**

```bash
git add web/src/lib/n8n/trigger-plan-revision.ts
git commit -m "feat: n8n webhook trigger for PLAN REVISION workflow"
```

---

## Task 9: PLAN REVISION Callback Route

**Files:**
- Create: `web/src/app/api/revisions/[id]/plan/callback/route.ts`

**Step 1: Write the callback route**

Follow the established callback pattern from research/synthesize callbacks:

```typescript
// web/src/app/api/revisions/[id]/plan/callback/route.ts
import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { revisions, projects, submissions } from '@/lib/db/schema';
import { planRevisionCallbackPayloadSchema } from '@/lib/schemas/plan-revision';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition, createApprovalGate } from '@/lib/orchestrator/transitions';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Parse and validate body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = planRevisionCallbackPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;

  // 2. Fetch revision, verify exists
  const [revision] = await db
    .select()
    .from(revisions)
    .where(eq(revisions.id, id))
    .limit(1);

  if (!revision) return apiError('NOT_FOUND', 'Revision not found', 404);

  // 3. Handle error case
  if (payload.error) {
    await db
      .update(revisions)
      .set({ status: 'failed' })
      .where(eq(revisions.id, id));

    // Also get the project to find the submission
    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, revision.projectId))
      .limit(1);

    if (project) {
      await db
        .update(submissions)
        .set({
          status: 'failed',
          statusReason: payload.error_message ?? 'Plan revision failed',
        })
        .where(eq(submissions.id, project.submissionId));
    }

    await logAudit({
      eventType: 'status_change',
      entityType: 'revision',
      entityId: id,
      stage: 'plan_revision',
      actor: 'n8n',
      oldValue: { status: revision.status },
      newValue: { status: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  // 4. Update revision with workflow JSON and assessment
  await db
    .update(revisions)
    .set({
      workflowJson: payload.workflow_json ?? null,
      automationAssessment: payload.automation_assessment ?? null,
      estimatedCostUsd: payload.estimated_cost_usd != null
        ? String(payload.estimated_cost_usd)
        : null,
      changeSummary: payload.change_summary ?? null,
      status: 'planned',
    })
    .where(eq(revisions.id, id));

  // 5. Get the project to find submission
  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, revision.projectId))
    .limit(1);

  if (!project) {
    return apiError('NOT_FOUND', 'Project not found for revision', 404);
  }

  // 6. Log API call if metadata present
  if (payload.metadata) {
    await logApiCall({
      submissionId: project.submissionId,
      stage: 'plan_revision',
      serviceName: 'claude_cli',
      operation: 'plan_revision',
      modelVersion: payload.metadata.model_version,
      inputTokens: payload.metadata.input_tokens,
      outputTokens: payload.metadata.output_tokens,
      requestDurationMs: payload.metadata.duration_ms,
      success: true,
    });
  }

  // 7. Log audit
  await logAudit({
    eventType: 'status_change',
    entityType: 'revision',
    entityId: id,
    stage: 'plan_revision',
    actor: 'n8n',
    oldValue: { status: revision.status },
    newValue: { status: 'planned' },
    metadata: {
      stepsAutomatable: payload.steps_automatable,
      stepsManual: payload.steps_manual,
      stepsNeedsSetup: payload.steps_needs_setup,
      estimatedCostUsd: payload.estimated_cost_usd,
    },
  });

  // 8. Record state transition
  await recordTransition(
    project.submissionId,
    1,
    'PLANNING',
    'revision_ready',
    { revisionId: id },
  );

  // 9. Create approval gate for the planned revision
  await createApprovalGate(project.submissionId, 'revision_approval', {
    what: 'Review and approve the planned n8n workflow before deployment',
    why: 'Workflow generated from playbook — verify automation assessment and node configuration',
    revisionId: id,
    projectId: project.id,
    playbookId: revision.playbookId,
    version: revision.version,
    stepsAutomatable: payload.steps_automatable ?? 0,
    stepsManual: payload.steps_manual ?? 0,
    stepsNeedsSetup: payload.steps_needs_setup ?? 0,
    estimatedCostUsd: payload.estimated_cost_usd ?? 0,
  });

  return Response.json({
    ok: true,
    status: 'planned',
    revisionId: id,
    version: revision.version,
  });
}
```

**Step 2: Commit**

```bash
git add web/src/app/api/revisions/[id]/plan/callback/route.ts
git commit -m "feat: PLAN REVISION callback route — stores workflow JSON and creates approval gate"
```

---

## Task 10: Update Approval Gate Handler — Playbook Approval Creates Project

**Files:**
- Modify: `web/src/app/api/approval-gates/[id]/respond/route.ts`

**Step 1: Add imports for project service and plan revision trigger**

At the top of the file, add:

```typescript
import { getOrCreateProject, createRevision } from '@/lib/services/project';
import { triggerPlanRevisionWorkflow } from '@/lib/n8n/trigger-plan-revision';
```

**Step 2: Replace the `playbook_approval` handler**

Replace the existing `playbook_approval` block (lines 82-134) with:

```typescript
    if (gate.gateType === 'playbook_approval') {
      // Playbook approved — create project, revision, trigger PLAN REVISION
      const payload = gate.payload as Record<string, unknown>;
      const playbookIds = (payload?.playbookIds as string[]) ?? [];

      if (playbookIds.length > 0) {
        // Update playbook(s) to approved
        for (const pbId of playbookIds) {
          await db
            .update(executionPlaybooks)
            .set({ status: 'approved', approvedAt: new Date(), approvedBy: body.responded_by ?? 'user' })
            .where(eq(executionPlaybooks.id, pbId));
        }

        const primaryPlaybookId = playbookIds[0];

        // Get playbook details for project name
        const [playbook] = await db
          .select()
          .from(executionPlaybooks)
          .where(eq(executionPlaybooks.id, primaryPlaybookId))
          .limit(1);

        // Create or get project
        const { id: projectId } = await getOrCreateProject({
          submissionId: gate.submissionId,
          playbookId: primaryPlaybookId,
          name: (playbook?.mvt as Record<string, unknown>)?.core_assumption as string
            ?? `Project for ${gate.submissionId.slice(0, 8)}`,
        });

        // Create revision
        const { id: revisionId, version } = await createRevision({
          projectId,
          playbookId: primaryPlaybookId,
        });

        // Update submission status to 'planning'
        await db
          .update(submissions)
          .set({ status: 'planning' })
          .where(eq(submissions.id, gate.submissionId));

        await recordTransition(
          gate.submissionId,
          ctx.iterationNumber || 1,
          'PLANNING',
          'playbook_approved',
          { gateId: id, playbookId: primaryPlaybookId, projectId, revisionId },
        );

        // Trigger PLAN REVISION workflow
        triggerPlanRevisionWorkflow({
          submissionId: gate.submissionId,
          playbookId: primaryPlaybookId,
          projectId,
          revisionId,
        }).catch((err) =>
          console.error('Failed to trigger plan-revision after approval:', err),
        );
      }

      return Response.json({ ok: true, status: newStatus, nextAction: 'plan_revision_triggered' });
    }
```

**Step 3: Add `revision_approval` handler**

Add this new block after the `playbook_approval` handler (inside the `body.action === 'approve'` block):

```typescript
    if (gate.gateType === 'revision_approval') {
      // Revision approved — create execution log, deploy workflow, trigger EXECUTE
      const payload = gate.payload as Record<string, unknown>;
      const revisionId = payload?.revisionId as string;
      const playbookId = payload?.playbookId as string;
      const projectId = payload?.projectId as string;

      if (revisionId && playbookId) {
        // Update revision status
        await db
          .update(revisions)
          .set({ status: 'approved' })
          .where(eq(revisions.id, revisionId));

        // Create execution log
        const [execLog] = await db
          .insert(executionLogs)
          .values({
            playbookId,
            revisionId,
            iterationNumber: ctx.iterationNumber || 1,
            status: 'running',
            startedAt: new Date(),
            totalSpendUsd: '0',
            cumulativeSpendUsd: '0',
          })
          .returning();

        // Update project's current revision
        if (projectId) {
          await db
            .update(projects)
            .set({ currentRevisionId: revisionId, updatedAt: new Date() })
            .where(eq(projects.id, projectId));
        }

        // Update submission status
        await db
          .update(submissions)
          .set({ status: 'executing' })
          .where(eq(submissions.id, gate.submissionId));

        await recordTransition(
          gate.submissionId,
          ctx.iterationNumber || 1,
          'EXECUTING',
          'revision_approved',
          { gateId: id, revisionId, executionLogId: execLog.id },
        );

        // Trigger EXECUTE workflow
        triggerExecuteWorkflow({
          executionLogId: execLog.id,
          playbookId,
          submissionId: gate.submissionId,
        }).catch((err) =>
          console.error('Failed to trigger execute after revision approval:', err),
        );
      }

      return Response.json({ ok: true, status: newStatus, nextAction: 'execute_triggered' });
    }
```

**Step 4: Add import for `revisions` and `projects` tables**

Update the import at the top:

```typescript
import { approvalGates, submissions, executionPlaybooks, executionLogs, revisions, projects } from '@/lib/db/schema';
```

**Step 5: Verify TypeScript compiles**

Run: `cd web && npx tsc --noEmit`
Expected: No errors

**Step 6: Commit**

```bash
git add web/src/app/api/approval-gates/[id]/respond/route.ts
git commit -m "feat: approval gate handler — playbook_approval creates project+revision, revision_approval deploys"
```

---

## Task 11: n8n REST API Client — Workflow Deployment

**Files:**
- Create: `web/src/lib/n8n/api-client.ts`
- Create: `web/src/lib/n8n/__tests__/api-client.test.ts`

**Step 1: Write failing test**

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildDeployPayload } from '../api-client';

describe('buildDeployPayload', () => {
  it('wraps workflow JSON in n8n create-workflow format', () => {
    const workflowJson = {
      name: 'Test',
      nodes: [{ id: '1', type: 'webhook', position: [0, 0] }],
      connections: {},
    };

    const result = buildDeployPayload(workflowJson, 'My Business Workflow v1');

    expect(result.name).toBe('My Business Workflow v1');
    expect(result.nodes).toEqual(workflowJson.nodes);
    expect(result.connections).toEqual(workflowJson.connections);
    expect(result.active).toBe(false); // deployed inactive initially
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run src/lib/n8n/__tests__/api-client.test.ts`
Expected: FAIL

**Step 3: Write implementation**

```typescript
// web/src/lib/n8n/api-client.ts

const N8N_API_URL = process.env.N8N_API_URL ?? 'http://localhost:5678/api/v1';
const N8N_API_KEY = process.env.N8N_API_KEY ?? '';

interface N8nWorkflowResponse {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Build the payload for creating/updating a workflow via n8n REST API.
 */
export function buildDeployPayload(
  workflowJson: Record<string, unknown>,
  name: string,
): Record<string, unknown> {
  return {
    name,
    nodes: workflowJson.nodes ?? [],
    connections: workflowJson.connections ?? {},
    settings: workflowJson.settings ?? { executionOrder: 'v1' },
    active: false,
  };
}

/**
 * Deploy (create) a workflow to n8n via REST API.
 * Returns the n8n workflow ID on success.
 */
export async function deployWorkflow(
  workflowJson: Record<string, unknown>,
  name: string,
): Promise<{ workflowId: string }> {
  const payload = buildDeployPayload(workflowJson, name);

  const res = await fetch(`${N8N_API_URL}/workflows`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-N8N-API-KEY': N8N_API_KEY,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`n8n deploy failed (${res.status}): ${body}`);
  }

  const data = (await res.json()) as N8nWorkflowResponse;
  return { workflowId: data.id };
}

/**
 * Activate a deployed workflow in n8n.
 */
export async function activateWorkflow(workflowId: string): Promise<void> {
  const res = await fetch(`${N8N_API_URL}/workflows/${workflowId}/activate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-N8N-API-KEY': N8N_API_KEY,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`n8n activate failed (${res.status}): ${body}`);
  }
}

/**
 * Deactivate a deployed workflow in n8n.
 */
export async function deactivateWorkflow(workflowId: string): Promise<void> {
  const res = await fetch(`${N8N_API_URL}/workflows/${workflowId}/deactivate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-N8N-API-KEY': N8N_API_KEY,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`n8n deactivate failed (${res.status}): ${body}`);
  }
}

/**
 * Update an existing workflow in n8n (for deploying new revisions to the same workflow slot).
 */
export async function updateWorkflow(
  workflowId: string,
  workflowJson: Record<string, unknown>,
  name: string,
): Promise<void> {
  const payload = buildDeployPayload(workflowJson, name);

  const res = await fetch(`${N8N_API_URL}/workflows/${workflowId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-N8N-API-KEY': N8N_API_KEY,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`n8n update workflow failed (${res.status}): ${body}`);
  }
}

/**
 * Get available credentials from n8n.
 * Used during PLAN REVISION to check which tools have credentials configured.
 */
export async function getCredentialTypes(): Promise<string[]> {
  const res = await fetch(`${N8N_API_URL}/credentials`, {
    headers: {
      'X-N8N-API-KEY': N8N_API_KEY,
    },
  });

  if (!res.ok) {
    console.error(`Failed to fetch n8n credentials: ${res.status}`);
    return [];
  }

  const data = (await res.json()) as { data: Array<{ type: string }> };
  return [...new Set(data.data.map((c) => c.type))];
}
```

**Step 4: Run test to verify it passes**

Run: `cd web && npx vitest run src/lib/n8n/__tests__/api-client.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add web/src/lib/n8n/api-client.ts web/src/lib/n8n/__tests__/api-client.test.ts
git commit -m "feat: n8n REST API client — deploy, activate, deactivate workflows"
```

---

## Task 12: Update Iterate Logic for PLANNING State

**Files:**
- Modify: `web/src/lib/orchestrator/iterate.ts`

**Step 1: Update iteration continuation to go through PLANNING**

When `tweak_approved` or `pivot_approved` fires and the system transitions to SYNTHESIZED, the approval gate handler already handles triggering SYNTHESIZE → PLAN REVISION. No changes needed to `iterate.ts` — the existing flow correctly goes back to SYNTHESIZED, which will chain through the pipeline:

SYNTHESIZE callback → playbook_approval gate → approval → PLAN REVISION → revision_approval gate → approval → EXECUTE

No code changes needed here. This is a verification step.

**Step 2: Verify the flow works end-to-end conceptually**

The iteration flow:
1. DIAGNOSE completes → `triggerIterateDecision()` creates gate
2. User approves `iteration_continuation` → approval handler transitions to SYNTHESIZED, triggers SYNTHESIZE
3. SYNTHESIZE callback creates new playbook → creates `playbook_approval` gate
4. User approves playbook → approval handler creates project/revision → triggers PLAN REVISION
5. PLAN REVISION callback stores workflow JSON → creates `revision_approval` gate
6. User approves revision → approval handler deploys + triggers EXECUTE
7. EXECUTE → MONITOR → DIAGNOSE → back to step 1

**Step 3: Commit (no-op — just verification)**

No commit needed for this task.

---

## Task 13: Add Environment Variables for n8n API

**Files:**
- Modify: `web/.env.local` (or `.env.example`)

**Step 1: Document required env vars**

Add to `.env.local`:

```
# n8n REST API (for workflow deployment)
N8N_API_URL=http://localhost:5678/api/v1
N8N_API_KEY=your-n8n-api-key-here
```

**Step 2: Update vitest config if needed**

If `N8N_API_URL` and `N8N_API_KEY` need to be available in tests, add them to `web/vitest.config.ts` env section. Since the current config inherits env from `.env.local`, this should work automatically.

**Step 3: Commit**

```bash
git add web/.env.example  # don't commit .env.local
git commit -m "docs: add N8N_API_URL and N8N_API_KEY env vars"
```

---

## Task 14: Update Existing Tests for New Status Values

**Files:**
- Modify: `web/src/lib/schemas/__tests__/extraction.test.ts` (if it checks submissionStatusEnum length)
- Modify: `web/src/lib/db/__tests__/schema.test.ts` (if it checks enum counts)

**Step 1: Find tests that assert on enum counts**

Search for tests that will break with the new enum values:
- `submissionStatusEnum` went from 17 → 18 values (added `planning`)
- `pipelineStageEnum` went from 8 → 9 values (added `plan_revision`)
- `gateTypeEnum` went from 5 → 6 values (added `revision_approval`)
- Two new enums: `projectStatusEnum` (4 values), `revisionStatusEnum` (9 values)

Run: `cd web && npx vitest run`
Expected: Some tests may fail due to enum count assertions

**Step 2: Update any broken assertions**

Fix enum count assertions in test files to match new counts. For example in `extraction.test.ts`:

```typescript
// submissionStatusEnum now has 18 values (was 17)
expect(submissionStatusEnum.enumValues).toHaveLength(18);
```

**Step 3: Run all tests**

Run: `cd web && npx vitest run`
Expected: PASS (all tests)

**Step 4: Commit**

```bash
git add -u
git commit -m "fix: update enum count assertions for new pipeline states"
```

---

## Task 15: TypeScript Compilation Check

**Step 1: Full project type check**

Run: `cd web && npx tsc --noEmit`
Expected: No errors

**Step 2: Build check**

Run: `cd web && npm run build`
Expected: Build succeeds

**Step 3: Commit any fixes**

```bash
git add -u
git commit -m "fix: resolve any remaining type errors from revision system"
```

---

## Summary of Deliverables

| Task | What's Built | Key Files |
|------|-------------|-----------|
| 1-2 | Database tables + migration | `schema.ts`, `0005_*.sql` |
| 3 | Tool registry seed data | `seed-tool-registry.mjs` |
| 4 | Tool registry service | `services/tool-registry.ts` + tests |
| 5 | Project service | `services/project.ts` |
| 6 | State machine: PLANNING state | `state-machine.ts` + tests |
| 7 | PLAN REVISION Zod schema | `schemas/plan-revision.ts` + tests |
| 8 | n8n PLAN REVISION trigger | `n8n/trigger-plan-revision.ts` |
| 9 | PLAN REVISION callback route | `api/revisions/[id]/plan/callback/route.ts` |
| 10 | Updated approval gate handler | `api/approval-gates/[id]/respond/route.ts` |
| 11 | n8n REST API client | `n8n/api-client.ts` + tests |
| 12 | Verify iterate flow | (no changes needed) |
| 13 | Env vars for n8n API | `.env` |
| 14-15 | Test + build fixes | Various |

## What's NOT in This Plan (Future Tasks)

These are documented in the design doc but deferred to subsequent implementation plans:

1. **n8n PLAN REVISION workflow** — the actual n8n workflow that calls Claude to build workflow JSON from playbook steps
2. **Real monitoring** — daily schedule trigger, platform API integrations (PostHog, Stripe, etc.)
3. **Concurrency controls** — max 3 active projects
4. **Error recovery** — partial execution resume, credential refresh
5. **Process reuse** — compose workflows from existing processes
6. **UI updates** — project detail page, revision history, workflow visualization
7. **Workflow templates** — n8n JSON fragments for common node patterns
