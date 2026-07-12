# Phases 3-8 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the complete autonomous business idea testing loop — RESEARCH, SYNTHESIZE, EXECUTE, MONITOR, DIAGNOSE, ITERATE — extending the working INGEST + ANALYZE pipeline.

**Architecture:** Next.js API routes (App Router) + n8n workflows (webhook trigger → SSH → Claude CLI → callback). Deterministic TypeScript state machine orchestrator in Next.js. Drizzle ORM + Postgres. All external services gated by env vars.

**Tech Stack:** Next.js 16, TypeScript, Drizzle ORM, Zod 4, n8n (webhook + SSH), Claude CLI (`claude-sonnet-4-6`), shadcn/ui, vitest

**Design doc:** `docs/plans/2026-03-05-phases-3-8-full-pipeline-design.md`

---

## Milestone Overview

| # | Milestone | Tasks | What it delivers |
|---|-----------|-------|-----------------|
| M1 | Foundation: Schema + State Machine + Orchestrator | 1-6 | New tables, extended enums, orchestrator core, approval gates API |
| M2 | Phase 3 RESEARCH | 7-11 | Research workflow: API routes, n8n trigger, Zod schemas, callback, UI |
| M3 | Phase 4 SYNTHESIZE | 12-16 | Playbook generation, MVT, versioning, experiments, approval UI |
| M4 | Phase 5 EXECUTE | 17-22 | Execution engine, budget controller, service adapters, action tracking |
| M5 | Phase 6 MONITOR | 23-27 | Metrics collection, observation windows, performance reports |
| M6 | Phase 7 DIAGNOSE | 28-32 | Hypothesis generation, regression detection, change requests |
| M7 | Phase 8 ITERATE + Integration | 33-37 | Full loop wiring, auto-advance, approval gates UI, timeline view |
| M8 | Dashboard + Polish | 38-41 | Enhanced dashboard, budget page, approvals page, pipeline stepper |

---

## Existing Patterns Reference

**Before implementing, study these files — they are the canonical patterns:**

| Pattern | File |
|---------|------|
| DB schema definition | `web/src/lib/db/schema.ts` |
| API route handler | `web/src/app/api/submissions/[id]/callback/route.ts` |
| Error responses | `web/src/lib/api/errors.ts` — `apiError(code, message, status, details?)` |
| Audit logging | `web/src/lib/audit/log.ts` — `logAudit({eventType, entityType, entityId, stage, ...})` |
| API cost logging | `web/src/lib/audit/api-cost.ts` — `logApiCall({stage, serviceName, ...})` |
| n8n trigger | `web/src/lib/n8n/trigger.ts` — POST to `N8N_WEBHOOK_BASE_URL/webhook/{name}` with `X-Webhook-Secret` |
| Processing limits | `web/src/lib/api/processing-limit.ts` — `checkProcessingLimit(stage)`, `claimAndTrigger()`, `drainIngestQueue()` |
| Zod schemas | `web/src/lib/schemas/extraction.ts`, `web/src/lib/schemas/gap-analysis.ts` |
| Connection | `web/src/lib/db/connection.ts` — `postgres` driver, `drizzle(client, { schema })` |
| Drizzle config | `web/drizzle.config.ts` — schema at `./src/lib/db/schema.ts`, migrations at `./drizzle/migrations` |

---

## M1: Foundation — Schema + State Machine + Orchestrator

### Task 1: Extend submission_status enum and add new enums

**Files:**
- Modify: `web/src/lib/db/schema.ts`

**Step 1: Add new enum values to submissionStatusEnum**

The Postgres `submission_status` enum needs new values. Drizzle pgEnum doesn't support ALTER TYPE, so we add them via a custom migration SQL. First, update the schema.ts to reflect the full set:

```typescript
// In schema.ts, replace the submissionStatusEnum definition:
export const submissionStatusEnum = pgEnum('submission_status', [
  'pending_validation',
  'queued',
  'processing',
  'ingested',
  'pending_review',
  'approved',
  'rejected',
  'unprocessable',
  'failed',
  // New pipeline states
  'researched',
  'synthesized',
  'executing',
  'monitoring',
  'diagnosed',
  'succeeded',
  'abandoned',
]);
```

**Step 2: Add new enums for phases 3-8**

Add after the existing `gapAddedByEnum`:

```typescript
export const playbookStatusEnum = pgEnum('playbook_status', [
  'draft',
  'pending_approval',
  'approved',
  'rejected',
  'superseded',
]);

export const executionStatusEnum = pgEnum('execution_status', [
  'pending',
  'running',
  'completed',
  'failed',
  'blocked',
  'cancelled',
]);

export const actionResultEnum = pgEnum('action_result', [
  'success',
  'partial',
  'failed',
  'skipped',
  'blocked',
]);

export const automationTierEnum = pgEnum('automation_tier', [
  'full',
  'semi',
  'manual',
]);

export const dataHandlingEnum = pgEnum('data_handling', [
  'none',
  'public_only',
  'pii_involved',
]);

export const gateTypeEnum = pgEnum('gate_type', [
  'playbook_approval',
  'budget_authorization',
  'iteration_continuation',
  'abandon_confirmation',
  'threshold_extension',
]);

export const gateStatusEnum = pgEnum('gate_status', [
  'pending',
  'approved',
  'rejected',
  'modified',
  'expired',
]);

export const experimentStatusEnum = pgEnum('experiment_status', [
  'running',
  'completed',
  'inconclusive',
]);

export const coverageLevelEnum = pgEnum('coverage_level', [
  'full',
  'partial',
  'tangential',
  'none',
]);

export const conflictResolutionEnum = pgEnum('conflict_resolution', [
  'a_b_test',
  'context_dependent',
  'unresolved',
]);

export const diagnosisClassificationEnum = pgEnum('diagnosis_classification', [
  'working',
  'partial',
  'not_working',
  'insufficient_data',
]);

export const diagnosisRecommendationEnum = pgEnum('diagnosis_recommendation', [
  'tweak',
  'pivot',
  'research',
  'abandon',
]);

export const trendDirectionEnum = pgEnum('trend_direction', [
  'up',
  'flat',
  'down',
  'insufficient_data',
]);
```

**Step 3: Commit**

```bash
cd web && git add src/lib/db/schema.ts && git commit -m "schema: add enums for phases 3-8 pipeline states"
```

---

### Task 2: Add Phase 3 RESEARCH tables to schema

**Files:**
- Modify: `web/src/lib/db/schema.ts`

**Step 1: Add research_dossiers table**

Add after the gap_dependencies table definition (after the Phase 02 ANALYZE section):

```typescript
// ============================================================================
// Phase 03 RESEARCH Tables
// ============================================================================

export const researchDossiers = pgTable(
  'research_dossiers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gapId: uuid('gap_id')
      .notNull()
      .references(() => gaps.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('open'), // open, researching, completed, failed
    timeSpentSeconds: integer('time_spent_seconds'),
    synthesisNotes: text('synthesis_notes'),
    overallCoverage: coverageLevelEnum('overall_coverage'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_research_dossiers_gap').on(table.gapId),
    check('rd_synthesis_notes_length',
      sql`${table.synthesisNotes} IS NULL OR char_length(${table.synthesisNotes}) <= 2000`),
  ],
);

export const researchSources = pgTable(
  'research_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dossierId: uuid('dossier_id')
      .notNull()
      .references(() => researchDossiers.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    creator: text('creator'),
    platform: text('platform').notNull(), // youtube, reddit, blog, forum, other
    relevantExcerpt: text('relevant_excerpt'),
    credibilityScore: numeric('credibility_score', { precision: 3, scale: 2 }),
    credibilityBreakdown: jsonb('credibility_breakdown'),
    gapCoverage: coverageLevelEnum('gap_coverage'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_research_sources_dossier').on(table.dossierId),
    check('rs_credibility_range',
      sql`${table.credibilityScore} IS NULL OR ${table.credibilityScore} BETWEEN 0.0 AND 1.0`),
    check('rs_excerpt_length',
      sql`${table.relevantExcerpt} IS NULL OR char_length(${table.relevantExcerpt}) <= 1000`),
  ],
);

export const sourceConflicts = pgTable(
  'source_conflicts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dossierId: uuid('dossier_id')
      .notNull()
      .references(() => researchDossiers.id, { onDelete: 'cascade' }),
    sourceAId: uuid('source_a_id')
      .notNull()
      .references(() => researchSources.id, { onDelete: 'cascade' }),
    sourceBId: uuid('source_b_id')
      .notNull()
      .references(() => researchSources.id, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    resolution: conflictResolutionEnum('resolution'),
  },
  (table) => [
    index('idx_source_conflicts_dossier').on(table.dossierId),
  ],
);
```

**Step 2: Add TypeScript types at bottom of schema.ts**

```typescript
export type ResearchDossier = typeof researchDossiers.$inferSelect;
export type ResearchDossierInsert = typeof researchDossiers.$inferInsert;
export type ResearchSource = typeof researchSources.$inferSelect;
export type ResearchSourceInsert = typeof researchSources.$inferInsert;
export type SourceConflict = typeof sourceConflicts.$inferSelect;
export type SourceConflictInsert = typeof sourceConflicts.$inferInsert;
```

**Step 3: Commit**

```bash
cd web && git add src/lib/db/schema.ts && git commit -m "schema: add Phase 3 RESEARCH tables"
```

---

### Task 3: Add Phase 4-5 tables (Playbooks, Execution, Budget)

**Files:**
- Modify: `web/src/lib/db/schema.ts`

**Step 1: Add Phase 4 SYNTHESIZE tables**

```typescript
// ============================================================================
// Phase 04 SYNTHESIZE Tables
// ============================================================================

export const playbookExperiments = pgTable(
  'playbook_experiments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    iterationNumber: integer('iteration_number').notNull(),
    testVariable: text('test_variable').notNull(),
    hypothesis: text('hypothesis'),
    status: experimentStatusEnum('status').notNull().default('running'),
    winnerPlaybookId: uuid('winner_playbook_id'), // FK added after executionPlaybooks defined
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_experiments_submission').on(table.submissionId),
  ],
);

export const executionPlaybooks = pgTable(
  'execution_playbooks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    experimentId: uuid('experiment_id')
      .references(() => playbookExperiments.id),
    variantLabel: text('variant_label'),
    variantDiff: text('variant_diff'),
    version: integer('version').notNull().default(1),
    previousVersionId: uuid('previous_version_id'),
    changeSummary: text('change_summary'),
    mvt: jsonb('mvt'), // {core_assumption, test_type, success_threshold, failure_threshold, ...}
    budgetCapUsd: numeric('budget_cap_usd', { precision: 10, scale: 2 }),
    timeBudgetDays: integer('time_budget_days'),
    abandonCriteria: jsonb('abandon_criteria'), // {max_iterations, max_total_spend_usd, ...}
    status: playbookStatusEnum('status').notNull().default('draft'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: text('approved_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_playbooks_submission').on(table.submissionId),
    index('idx_playbooks_experiment').on(table.experimentId),
    index('idx_playbooks_status').on(table.status),
  ],
);

export const playbookSteps = pgTable(
  'playbook_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    playbookId: uuid('playbook_id')
      .notNull()
      .references(() => executionPlaybooks.id, { onDelete: 'cascade' }),
    stepNumber: integer('step_number').notNull(),
    action: text('action').notNull(),
    toolsRequired: jsonb('tools_required').$type<string[]>().default([]),
    automationTier: automationTierEnum('automation_tier').notNull().default('manual'),
    successCriteria: text('success_criteria'),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 10, scale: 2 }).default('0'),
    estimatedHours: numeric('estimated_hours', { precision: 6, scale: 2 }),
    fallback: text('fallback'),
    dependencies: jsonb('dependencies').$type<string[]>().default([]),
    dataHandling: dataHandlingEnum('data_handling').notNull().default('none'),
  },
  (table) => [
    unique('playbook_steps_playbook_step_unique').on(table.playbookId, table.stepNumber),
    index('idx_playbook_steps_playbook').on(table.playbookId),
    check('ps_step_number_positive', sql`${table.stepNumber} >= 1`),
  ],
);
```

**Step 2: Add Phase 5 EXECUTE tables**

```typescript
// ============================================================================
// Phase 05 EXECUTE Tables
// ============================================================================

export const budgetAuthorizations = pgTable(
  'budget_authorizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    playbookId: uuid('playbook_id')
      .notNull()
      .references(() => executionPlaybooks.id),
    stepId: uuid('step_id')
      .references(() => playbookSteps.id),
    requestedAmountUsd: numeric('requested_amount_usd', { precision: 10, scale: 2 }).notNull(),
    authorized: boolean('authorized'),
    authorizedBy: text('authorized_by'),
    actualSpendUsd: numeric('actual_spend_usd', { precision: 10, scale: 2 }),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_budget_auth_playbook').on(table.playbookId),
  ],
);

export const executionLogs = pgTable(
  'execution_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    playbookId: uuid('playbook_id')
      .notNull()
      .references(() => executionPlaybooks.id),
    iterationNumber: integer('iteration_number').notNull().default(1),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    totalSpendUsd: numeric('total_spend_usd', { precision: 10, scale: 2 }).default('0'),
    cumulativeSpendUsd: numeric('cumulative_spend_usd', { precision: 10, scale: 2 }).default('0'),
    status: executionStatusEnum('status').notNull().default('pending'),
  },
  (table) => [
    index('idx_execution_logs_playbook').on(table.playbookId),
    index('idx_execution_logs_status').on(table.status),
  ],
);

export const executionActions = pgTable(
  'execution_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    executionLogId: uuid('execution_log_id')
      .notNull()
      .references(() => executionLogs.id, { onDelete: 'cascade' }),
    stepId: uuid('step_id')
      .references(() => playbookSteps.id),
    timestamp: timestamp('timestamp', { withTimezone: true }).notNull().defaultNow(),
    actionTaken: text('action_taken').notNull(),
    parameters: jsonb('parameters'),
    artifacts: jsonb('artifacts'), // [{type, url_or_path, created_at}]
    result: actionResultEnum('result').notNull(),
    errorDetail: text('error_detail'),
    costUsd: numeric('cost_usd', { precision: 10, scale: 2 }).default('0'),
    durationSeconds: integer('duration_seconds'),
    piiHandled: boolean('pii_handled').notNull().default(false),
    budgetAuthorizationId: uuid('budget_authorization_id')
      .references(() => budgetAuthorizations.id),
  },
  (table) => [
    index('idx_execution_actions_log').on(table.executionLogId),
    index('idx_execution_actions_step').on(table.stepId),
  ],
);
```

**Step 3: Add types**

```typescript
export type PlaybookExperiment = typeof playbookExperiments.$inferSelect;
export type PlaybookExperimentInsert = typeof playbookExperiments.$inferInsert;
export type ExecutionPlaybook = typeof executionPlaybooks.$inferSelect;
export type ExecutionPlaybookInsert = typeof executionPlaybooks.$inferInsert;
export type PlaybookStep = typeof playbookSteps.$inferSelect;
export type PlaybookStepInsert = typeof playbookSteps.$inferInsert;
export type BudgetAuthorization = typeof budgetAuthorizations.$inferSelect;
export type BudgetAuthorizationInsert = typeof budgetAuthorizations.$inferInsert;
export type ExecutionLog = typeof executionLogs.$inferSelect;
export type ExecutionLogInsert = typeof executionLogs.$inferInsert;
export type ExecutionAction = typeof executionActions.$inferSelect;
export type ExecutionActionInsert = typeof executionActions.$inferInsert;
```

**Step 4: Commit**

```bash
cd web && git add src/lib/db/schema.ts && git commit -m "schema: add Phase 4 SYNTHESIZE and Phase 5 EXECUTE tables"
```

---

### Task 4: Add Phase 6-7-8 tables (Monitor, Diagnose, Iterate)

**Files:**
- Modify: `web/src/lib/db/schema.ts`

**Step 1: Add Phase 6 MONITOR tables**

```typescript
// ============================================================================
// Phase 06 MONITOR Tables
// ============================================================================

export const performanceReports = pgTable(
  'performance_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    executionLogId: uuid('execution_log_id')
      .notNull()
      .references(() => executionLogs.id),
    observationWindow: jsonb('observation_window'), // {start, end, sufficient}
    dataCompleteness: text('data_completeness').notNull().default('minimal'), // full, partial, minimal
    classification: text('classification'), // not_enough_data, not_working, ambiguous, working
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_perf_reports_execution_log').on(table.executionLogId),
  ],
);

export const performanceMetrics = pgTable(
  'performance_metrics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => performanceReports.id, { onDelete: 'cascade' }),
    metricName: text('metric_name').notNull(),
    value: numeric('value').notNull(),
    expectedValue: numeric('expected_value'),
    unit: text('unit').notNull(), // percent, count, usd, ratio
    sampleSize: integer('sample_size').notNull().default(0),
    statisticallySignificant: boolean('statistically_significant').notNull().default(false),
  },
  (table) => [
    index('idx_perf_metrics_report').on(table.reportId),
  ],
);

export const qualitativeSignals = pgTable(
  'qualitative_signals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => performanceReports.id, { onDelete: 'cascade' }),
    source: text('source').notNull(), // email_reply, comment, dm, survey
    content: text('content').notNull(),
    sentiment: text('sentiment').notNull(), // positive, neutral, negative
    objectionType: text('objection_type'),
  },
  (table) => [
    index('idx_qual_signals_report').on(table.reportId),
  ],
);

export const slowBurnIndicators = pgTable(
  'slow_burn_indicators',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => performanceReports.id, { onDelete: 'cascade' }),
    indicatorName: text('indicator_name').notNull(),
    currentValue: numeric('current_value').notNull(),
    previousValue: numeric('previous_value'),
    trend: trendDirectionEnum('trend').notNull().default('insufficient_data'),
  },
  (table) => [
    index('idx_slow_burn_report').on(table.reportId),
  ],
);
```

**Step 2: Add Phase 7 DIAGNOSE tables**

```typescript
// ============================================================================
// Phase 07 DIAGNOSE Tables
// ============================================================================

export const diagnosisReports = pgTable(
  'diagnosis_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    performanceReportId: uuid('performance_report_id')
      .notNull()
      .references(() => performanceReports.id),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    iterationNumber: integer('iteration_number').notNull(),
    classification: diagnosisClassificationEnum('classification').notNull(),
    regressionDetected: boolean('regression_detected').notNull().default(false),
    regressionVsIteration: integer('regression_vs_iteration'),
    recommendation: diagnosisRecommendationEnum('recommendation').notNull(),
    abandonCriteriaTriggered: text('abandon_criteria_triggered'),
    isFinal: boolean('is_final').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_diagnosis_reports_submission').on(table.submissionId),
    index('idx_diagnosis_reports_perf_report').on(table.performanceReportId),
  ],
);

export const hypotheses = pgTable(
  'hypotheses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    diagnosisId: uuid('diagnosis_id')
      .notNull()
      .references(() => diagnosisReports.id, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    confidence: numeric('confidence', { precision: 3, scale: 2 }).notNull(),
    testCostUsd: numeric('test_cost_usd', { precision: 10, scale: 2 }),
    testTimeHours: numeric('test_time_hours', { precision: 6, scale: 2 }),
    evidenceFor: jsonb('evidence_for').$type<string[]>().default([]),
    evidenceAgainst: jsonb('evidence_against').$type<string[]>().default([]),
  },
  (table) => [
    index('idx_hypotheses_diagnosis').on(table.diagnosisId),
    check('hypothesis_confidence_range',
      sql`${table.confidence} BETWEEN 0.0 AND 1.0`),
  ],
);

export const changeRequests = pgTable(
  'change_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    diagnosisId: uuid('diagnosis_id')
      .notNull()
      .references(() => diagnosisReports.id, { onDelete: 'cascade' }),
    changes: jsonb('changes').notNull(), // [{step_id, change_type, description, rationale}]
    status: text('status').notNull().default('pending'), // pending, approved, rejected, modified
    approvedBy: text('approved_by'),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_change_requests_diagnosis').on(table.diagnosisId),
  ],
);

export const gapAddendums = pgTable(
  'gap_addendums',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    diagnosisId: uuid('diagnosis_id')
      .notNull()
      .references(() => diagnosisReports.id, { onDelete: 'cascade' }),
    gaps: jsonb('gaps').notNull(), // [{stage, description, severity, researchability}]
    status: text('status').notNull().default('pending'), // pending, applied
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_gap_addendums_diagnosis').on(table.diagnosisId),
  ],
);
```

**Step 3: Add Phase 8 ITERATE tables**

```typescript
// ============================================================================
// Phase 08 ITERATE Tables (State Machine)
// ============================================================================

export const ideaIterations = pgTable(
  'idea_iterations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    iterationNumber: integer('iteration_number').notNull(),
    state: text('state').notNull(), // INGESTED, ANALYZED, RESEARCHED, SYNTHESIZED, EXECUTING, MONITORING, DIAGNOSED, SUCCEEDED, ABANDONED, ERRORED
    enteredAt: timestamp('entered_at', { withTimezone: true }).notNull().defaultNow(),
    exitedAt: timestamp('exited_at', { withTimezone: true }),
    trigger: text('trigger').notNull(),
    metadata: jsonb('metadata'),
  },
  (table) => [
    index('idx_iterations_submission').on(table.submissionId),
    index('idx_iterations_state').on(table.state),
  ],
);

export const approvalGates = pgTable(
  'approval_gates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    gateType: gateTypeEnum('gate_type').notNull(),
    payload: jsonb('payload').notNull(), // {what, why, cost, risk, reversibility, context}
    status: gateStatusEnum('status').notNull().default('pending'),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    response: jsonb('response'),
    respondedBy: text('responded_by'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_approval_gates_submission').on(table.submissionId),
    index('idx_approval_gates_status').on(table.status),
    index('idx_approval_gates_expires').on(table.expiresAt),
  ],
);
```

**Step 4: Add types for all Phase 6-8 tables**

```typescript
export type PerformanceReport = typeof performanceReports.$inferSelect;
export type PerformanceReportInsert = typeof performanceReports.$inferInsert;
export type PerformanceMetric = typeof performanceMetrics.$inferSelect;
export type PerformanceMetricInsert = typeof performanceMetrics.$inferInsert;
export type QualitativeSignal = typeof qualitativeSignals.$inferSelect;
export type QualitativeSignalInsert = typeof qualitativeSignals.$inferInsert;
export type SlowBurnIndicator = typeof slowBurnIndicators.$inferSelect;
export type SlowBurnIndicatorInsert = typeof slowBurnIndicators.$inferInsert;
export type DiagnosisReport = typeof diagnosisReports.$inferSelect;
export type DiagnosisReportInsert = typeof diagnosisReports.$inferInsert;
export type Hypothesis = typeof hypotheses.$inferSelect;
export type HypothesisInsert = typeof hypotheses.$inferInsert;
export type ChangeRequest = typeof changeRequests.$inferSelect;
export type ChangeRequestInsert = typeof changeRequests.$inferInsert;
export type GapAddendum = typeof gapAddendums.$inferSelect;
export type GapAddendumInsert = typeof gapAddendums.$inferInsert;
export type IdeaIteration = typeof ideaIterations.$inferSelect;
export type IdeaIterationInsert = typeof ideaIterations.$inferInsert;
export type ApprovalGate = typeof approvalGates.$inferSelect;
export type ApprovalGateInsert = typeof approvalGates.$inferInsert;
```

**Step 5: Commit**

```bash
cd web && git add src/lib/db/schema.ts && git commit -m "schema: add Phase 6 MONITOR, Phase 7 DIAGNOSE, Phase 8 ITERATE tables"
```

---

### Task 5: Generate and run migration

**Files:**
- Creates: `web/drizzle/migrations/0004_*.sql` (auto-generated)

**Step 1: Generate migration**

```bash
cd web && npx drizzle-kit generate
```

Review the generated SQL. It should contain:
- ALTER TYPE submission_status ADD VALUE for each new status
- CREATE TYPE for each new enum
- CREATE TABLE for all ~20 new tables
- CREATE INDEX for all indexes

**Step 2: Run migration**

```bash
cd web && npx drizzle-kit migrate
```

**Step 3: Verify tables exist**

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "\dt" | grep -E "research_dossiers|execution_playbooks|idea_iterations|approval_gates"
```

Expected: All 4 table names appear.

**Step 4: Seed processing_limits for new stages**

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "
INSERT INTO processing_limits (stage, max_concurrent) VALUES
  ('research', 4),
  ('synthesize', 4),
  ('execute', 2),
  ('monitor', 4),
  ('diagnose', 4)
ON CONFLICT DO NOTHING;
"
```

**Step 5: Commit**

```bash
cd web && git add drizzle/ && git commit -m "migration: add phases 3-8 tables and enums"
```

---

### Task 6: Implement orchestrator state machine

**Files:**
- Create: `web/src/lib/orchestrator/state-machine.ts`
- Create: `web/src/lib/orchestrator/transitions.ts`
- Create: `web/src/lib/orchestrator/safety-checks.ts`
- Test: `web/src/lib/orchestrator/__tests__/state-machine.test.ts`

**Step 1: Write state machine test**

```typescript
// web/src/lib/orchestrator/__tests__/state-machine.test.ts
import { describe, it, expect } from 'vitest';
import { evaluateTransition, PipelineState, TransitionTrigger } from '../state-machine';

describe('evaluateTransition', () => {
  it('transitions INGESTED → ANALYZED on ingest_complete', () => {
    const result = evaluateTransition('INGESTED', 'ingest_complete', {
      iterationNumber: 1,
      cumulativeSpendUsd: 0,
      maxIterations: 5,
      budgetCapUsd: 500,
      timeBudgetDeadline: null,
    });
    expect(result.nextState).toBe('ANALYZED');
    expect(result.action).toBe('trigger_research');
    expect(result.approvalRequired).toBe(false);
  });

  it('transitions SYNTHESIZED → EXECUTING requires approval', () => {
    const result = evaluateTransition('SYNTHESIZED', 'playbook_ready', {
      iterationNumber: 1,
      cumulativeSpendUsd: 0,
      maxIterations: 5,
      budgetCapUsd: 500,
      timeBudgetDeadline: null,
    });
    expect(result.nextState).toBe('SYNTHESIZED'); // stays until approved
    expect(result.approvalRequired).toBe(true);
    expect(result.gateType).toBe('playbook_approval');
  });

  it('blocks execution when iteration cap exceeded', () => {
    const result = evaluateTransition('DIAGNOSED', 'tweak_approved', {
      iterationNumber: 5,
      cumulativeSpendUsd: 100,
      maxIterations: 5,
      budgetCapUsd: 500,
      timeBudgetDeadline: null,
    });
    expect(result.nextState).toBe('ABANDONED');
    expect(result.reason).toContain('iteration cap');
  });

  it('blocks execution when budget exceeded', () => {
    const result = evaluateTransition('DIAGNOSED', 'tweak_approved', {
      iterationNumber: 2,
      cumulativeSpendUsd: 501,
      maxIterations: 5,
      budgetCapUsd: 500,
      timeBudgetDeadline: null,
    });
    expect(result.nextState).toBe('ABANDONED');
    expect(result.reason).toContain('budget');
  });
});
```

**Step 2: Run test to verify it fails**

```bash
cd web && npx vitest run src/lib/orchestrator/__tests__/state-machine.test.ts
```

Expected: FAIL — module not found.

**Step 3: Implement state machine**

```typescript
// web/src/lib/orchestrator/state-machine.ts
export type PipelineState =
  | 'INGESTED'
  | 'ANALYZED'
  | 'RESEARCHED'
  | 'SYNTHESIZED'
  | 'EXECUTING'
  | 'MONITORING'
  | 'DIAGNOSED'
  | 'SUCCEEDED'
  | 'ABANDONED'
  | 'ERRORED';

export type TransitionTrigger =
  | 'submission_created'
  | 'ingest_complete'
  | 'analyze_complete'
  | 'research_complete'
  | 'synthesize_complete'
  | 'playbook_ready'
  | 'playbook_approved'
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

export interface IdeaContext {
  iterationNumber: number;
  cumulativeSpendUsd: number;
  maxIterations: number;
  budgetCapUsd: number;
  timeBudgetDeadline: Date | null;
}

export interface TransitionResult {
  nextState: PipelineState;
  action: string; // trigger_analyze, trigger_research, create_gate, etc.
  approvalRequired: boolean;
  gateType?: string;
  reason?: string;
}

export function evaluateTransition(
  currentState: PipelineState,
  trigger: TransitionTrigger,
  context: IdeaContext,
): TransitionResult {
  // Safety checks first
  if (trigger === 'error') {
    return { nextState: 'ERRORED', action: 'log_error', approvalRequired: false };
  }

  // Budget check for any forward movement past DIAGNOSED
  if (
    (trigger === 'tweak_approved' || trigger === 'pivot_approved') &&
    context.cumulativeSpendUsd > context.budgetCapUsd
  ) {
    return {
      nextState: 'ABANDONED',
      action: 'create_gate',
      approvalRequired: true,
      gateType: 'abandon_confirmation',
      reason: `Cumulative spend ($${context.cumulativeSpendUsd}) exceeds budget cap ($${context.budgetCapUsd})`,
    };
  }

  // Iteration cap check
  if (
    (trigger === 'tweak_approved' || trigger === 'pivot_approved') &&
    context.iterationNumber >= context.maxIterations
  ) {
    return {
      nextState: 'ABANDONED',
      action: 'create_gate',
      approvalRequired: true,
      gateType: 'abandon_confirmation',
      reason: `Iteration cap reached (${context.iterationNumber}/${context.maxIterations})`,
    };
  }

  // Time budget check
  if (
    context.timeBudgetDeadline &&
    new Date() > context.timeBudgetDeadline &&
    !['SUCCEEDED', 'ABANDONED', 'ERRORED'].includes(currentState)
  ) {
    return {
      nextState: 'ABANDONED',
      action: 'create_gate',
      approvalRequired: true,
      gateType: 'abandon_confirmation',
      reason: 'Time budget deadline exceeded',
    };
  }

  // State transition rules
  switch (currentState) {
    case 'INGESTED':
      if (trigger === 'ingest_complete')
        return { nextState: 'ANALYZED', action: 'trigger_research', approvalRequired: false };
      break;

    case 'ANALYZED':
      if (trigger === 'analyze_complete')
        return { nextState: 'RESEARCHED', action: 'trigger_research_workflow', approvalRequired: false };
      break;

    case 'RESEARCHED':
      if (trigger === 'research_complete')
        return { nextState: 'SYNTHESIZED', action: 'trigger_synthesize', approvalRequired: false };
      break;

    case 'SYNTHESIZED':
      if (trigger === 'playbook_ready')
        return { nextState: 'SYNTHESIZED', action: 'create_gate', approvalRequired: true, gateType: 'playbook_approval' };
      if (trigger === 'playbook_approved')
        return { nextState: 'EXECUTING', action: 'trigger_execute', approvalRequired: false };
      break;

    case 'EXECUTING':
      if (trigger === 'execution_complete')
        return { nextState: 'MONITORING', action: 'trigger_monitor', approvalRequired: false };
      break;

    case 'MONITORING':
      if (trigger === 'monitoring_complete')
        return { nextState: 'DIAGNOSED', action: 'trigger_diagnose', approvalRequired: false };
      if (trigger === 'extend_observation')
        return { nextState: 'MONITORING', action: 'extend_observation_window', approvalRequired: false };
      break;

    case 'DIAGNOSED':
      if (trigger === 'tweak_approved')
        return { nextState: 'SYNTHESIZED', action: 'trigger_synthesize', approvalRequired: false };
      if (trigger === 'pivot_approved')
        return { nextState: 'SYNTHESIZED', action: 'trigger_synthesize', approvalRequired: false };
      if (trigger === 'research_recommended')
        return { nextState: 'ANALYZED', action: 'trigger_analyze', approvalRequired: false };
      if (trigger === 'abandon_confirmed')
        return { nextState: 'ABANDONED', action: 'finalize', approvalRequired: false };
      if (trigger === 'success_confirmed')
        return { nextState: 'SUCCEEDED', action: 'finalize', approvalRequired: false };
      break;
  }

  // No valid transition
  return {
    nextState: currentState,
    action: 'no_op',
    approvalRequired: false,
    reason: `No valid transition from ${currentState} on trigger ${trigger}`,
  };
}
```

**Step 4: Run tests**

```bash
cd web && npx vitest run src/lib/orchestrator/__tests__/state-machine.test.ts
```

Expected: PASS

**Step 5: Implement orchestrator evaluate function (DB-integrated)**

```typescript
// web/src/lib/orchestrator/transitions.ts
import { db } from '@/lib/db/connection';
import { ideaIterations, submissions, executionPlaybooks, executionLogs, approvalGates } from '@/lib/db/schema';
import { eq, and, desc, sql } from 'drizzle-orm';
import { evaluateTransition, type PipelineState, type TransitionTrigger, type IdeaContext } from './state-machine';
import { logAudit } from '@/lib/audit/log';

export async function recordTransition(
  submissionId: string,
  iterationNumber: number,
  state: PipelineState,
  trigger: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  // Close previous state
  const [prev] = await db
    .select()
    .from(ideaIterations)
    .where(
      and(
        eq(ideaIterations.submissionId, submissionId),
        sql`${ideaIterations.exitedAt} IS NULL`,
      ),
    )
    .orderBy(desc(ideaIterations.enteredAt))
    .limit(1);

  if (prev) {
    await db
      .update(ideaIterations)
      .set({ exitedAt: new Date() })
      .where(eq(ideaIterations.id, prev.id));
  }

  // Record new state
  await db.insert(ideaIterations).values({
    submissionId,
    iterationNumber,
    state,
    trigger,
    metadata,
  });

  await logAudit({
    eventType: 'state_transition',
    entityType: 'submission',
    entityId: submissionId,
    actor: 'orchestrator',
    oldValue: prev ? { state: prev.state, iteration: prev.iterationNumber } : undefined,
    newValue: { state, iteration: iterationNumber },
    metadata: { trigger },
  });
}

export async function getIdeaContext(submissionId: string): Promise<IdeaContext> {
  // Get current iteration number
  const [latestIteration] = await db
    .select()
    .from(ideaIterations)
    .where(eq(ideaIterations.submissionId, submissionId))
    .orderBy(desc(ideaIterations.iterationNumber))
    .limit(1);

  // Get latest playbook for budget/iteration caps
  const [latestPlaybook] = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.submissionId, submissionId))
    .orderBy(desc(executionPlaybooks.version))
    .limit(1);

  // Get cumulative spend
  const [spendResult] = await db
    .select({ total: sql<string>`COALESCE(SUM(total_spend_usd), 0)` })
    .from(executionLogs)
    .where(eq(executionLogs.playbookId, latestPlaybook?.id ?? '00000000-0000-0000-0000-000000000000'));

  const abandonCriteria = (latestPlaybook?.abandonCriteria as Record<string, unknown>) ?? {};

  return {
    iterationNumber: latestIteration?.iterationNumber ?? 1,
    cumulativeSpendUsd: parseFloat(spendResult?.total ?? '0'),
    maxIterations: (abandonCriteria.max_iterations as number) ?? 5,
    budgetCapUsd: parseFloat(String(latestPlaybook?.budgetCapUsd ?? '500')),
    timeBudgetDeadline: abandonCriteria.max_wall_clock_days
      ? new Date(Date.now() + (abandonCriteria.max_wall_clock_days as number) * 86400000)
      : null,
  };
}

export async function getCurrentState(submissionId: string): Promise<{ state: PipelineState; iterationNumber: number } | null> {
  const [latest] = await db
    .select()
    .from(ideaIterations)
    .where(
      and(
        eq(ideaIterations.submissionId, submissionId),
        sql`${ideaIterations.exitedAt} IS NULL`,
      ),
    )
    .orderBy(desc(ideaIterations.enteredAt))
    .limit(1);

  if (!latest) return null;
  return { state: latest.state as PipelineState, iterationNumber: latest.iterationNumber };
}

export async function createApprovalGate(
  submissionId: string,
  gateType: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72 hours
  const [gate] = await db
    .insert(approvalGates)
    .values({
      submissionId,
      gateType: gateType as 'playbook_approval' | 'budget_authorization' | 'iteration_continuation' | 'abandon_confirmation' | 'threshold_extension',
      payload,
      expiresAt,
    })
    .returning();

  await logAudit({
    eventType: 'gate_created',
    entityType: 'approval_gate',
    entityId: gate.id,
    actor: 'orchestrator',
    newValue: { gateType, submissionId },
  });

  return gate.id;
}
```

**Step 6: Commit**

```bash
cd web && git add src/lib/orchestrator/ && git commit -m "feat: implement orchestrator state machine with safety checks and DB transitions"
```

---

## M2: Phase 3 — RESEARCH

### Task 7: Create RESEARCH Zod schemas

**Files:**
- Create: `web/src/lib/schemas/research.ts`
- Test: `web/src/lib/schemas/__tests__/research.test.ts`

**Step 1: Write test**

```typescript
// web/src/lib/schemas/__tests__/research.test.ts
import { describe, it, expect } from 'vitest';
import { researchCallbackPayloadSchema, researchSourceSchema } from '../research';

describe('researchCallbackPayloadSchema', () => {
  it('validates a complete callback payload', () => {
    const result = researchCallbackPayloadSchema.safeParse({
      submission_id: '550e8400-e29b-41d4-a716-446655440000',
      dossiers: [{
        gap_id: '550e8400-e29b-41d4-a716-446655440001',
        sources: [{
          url: 'https://youtube.com/watch?v=test',
          creator: 'Test Creator',
          platform: 'youtube',
          relevant_excerpt: 'This is the relevant part...',
          credibility_score: 0.75,
          credibility_breakdown: {
            verifiable_outcomes: 0.8,
            practitioner_indicators: 0.7,
            cross_source_corroboration: 0.6,
            recency: 0.9,
            engagement_quality: 0.5,
          },
          gap_coverage: 'full',
        }],
        conflicts: [],
        synthesis_notes: 'The gap is well covered by this source.',
        overall_coverage: 'full',
        time_spent_seconds: 120,
      }],
    });
    expect(result.success).toBe(true);
  });

  it('rejects missing submission_id', () => {
    const result = researchCallbackPayloadSchema.safeParse({
      dossiers: [],
    });
    expect(result.success).toBe(false);
  });
});
```

**Step 2: Run test to verify it fails**

```bash
cd web && npx vitest run src/lib/schemas/__tests__/research.test.ts
```

**Step 3: Implement schema**

```typescript
// web/src/lib/schemas/research.ts
import { z } from 'zod';

export const credibilityBreakdownSchema = z.object({
  verifiable_outcomes: z.number().min(0).max(1),
  practitioner_indicators: z.number().min(0).max(1),
  cross_source_corroboration: z.number().min(0).max(1),
  recency: z.number().min(0).max(1),
  engagement_quality: z.number().min(0).max(1),
});

export const researchSourceSchema = z.object({
  url: z.string().url(),
  creator: z.string().optional(),
  platform: z.enum(['youtube', 'reddit', 'blog', 'forum', 'other']),
  relevant_excerpt: z.string().max(1000).optional(),
  credibility_score: z.number().min(0).max(1),
  credibility_breakdown: credibilityBreakdownSchema,
  gap_coverage: z.enum(['full', 'partial', 'tangential', 'none']),
});

export const sourceConflictSchema = z.object({
  source_a_index: z.number().int().min(0),
  source_b_index: z.number().int().min(0),
  description: z.string(),
  resolution: z.enum(['a_b_test', 'context_dependent', 'unresolved']),
});

export const researchDossierSchema = z.object({
  gap_id: z.string().uuid(),
  sources: z.array(researchSourceSchema),
  conflicts: z.array(sourceConflictSchema).default([]),
  synthesis_notes: z.string().max(2000).optional(),
  overall_coverage: z.enum(['full', 'partial', 'minimal', 'none']),
  time_spent_seconds: z.number().int().min(0).optional(),
});

export const researchCallbackPayloadSchema = z.object({
  submission_id: z.string().uuid(),
  dossiers: z.array(researchDossierSchema),
  metadata: z.object({
    extraction_duration_ms: z.number().optional(),
    model_version: z.string().optional(),
    input_tokens: z.number().optional(),
    output_tokens: z.number().optional(),
  }).optional(),
  error: z.boolean().optional(),
  error_message: z.string().optional(),
});

export type ResearchSource = z.infer<typeof researchSourceSchema>;
export type ResearchDossier = z.infer<typeof researchDossierSchema>;
export type ResearchCallbackPayload = z.infer<typeof researchCallbackPayloadSchema>;
```

**Step 4: Run test**

```bash
cd web && npx vitest run src/lib/schemas/__tests__/research.test.ts
```

**Step 5: Commit**

```bash
cd web && git add src/lib/schemas/research.ts src/lib/schemas/__tests__/research.test.ts && git commit -m "feat: add Phase 3 RESEARCH Zod schemas"
```

---

### Task 8: Create n8n trigger for RESEARCH workflow

**Files:**
- Create: `web/src/lib/n8n/trigger-research.ts`

**Step 1: Implement trigger**

```typescript
// web/src/lib/n8n/trigger-research.ts
export async function triggerResearchWorkflow(params: {
  submissionId: string;
  gaps: Array<{
    id: string;
    stage: string;
    description: string;
    severity: number;
    researchability: string;
  }>;
}): Promise<boolean> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/research`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({
        submission_id: params.submissionId,
        gaps: params.gaps,
      }),
    });
    if (!res.ok) {
      console.error(`n8n research webhook returned ${res.status} for submission ${params.submissionId}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`n8n research webhook call failed for submission ${params.submissionId}:`, err);
    return false;
  }
}
```

**Step 2: Commit**

```bash
cd web && git add src/lib/n8n/trigger-research.ts && git commit -m "feat: add n8n trigger for RESEARCH workflow"
```

---

### Task 9: Create RESEARCH API routes

**Files:**
- Create: `web/src/app/api/submissions/[id]/research/route.ts`
- Create: `web/src/app/api/submissions/[id]/research/callback/route.ts`

**Step 1: Implement POST trigger route**

```typescript
// web/src/app/api/submissions/[id]/research/route.ts
import { NextRequest } from 'next/server';
import { eq, and, ne } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, gapReports, gaps } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { triggerResearchWorkflow } from '@/lib/n8n/trigger-research';
import { recordTransition } from '@/lib/orchestrator/transitions';

// POST — trigger research for all open gaps
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // Get the latest gap report for this submission (via idea_models or direct)
  // Find gap reports linked to this submission's idea_models
  const openGaps = await db
    .select({
      id: gaps.id,
      stage: gaps.stage,
      description: gaps.description,
      severity: gaps.severity,
      researchability: gaps.researchability,
    })
    .from(gaps)
    .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
    .where(
      and(
        eq(gaps.status, 'open'),
        ne(gaps.researchability, 'experiment_only'),
      ),
    );

  if (openGaps.length === 0) {
    return apiError('NO_GAPS', 'No researchable open gaps found', 400);
  }

  await db
    .update(submissions)
    .set({ status: 'processing' })
    .where(eq(submissions.id, id));

  const triggered = await triggerResearchWorkflow({
    submissionId: id,
    gaps: openGaps,
  });

  if (!triggered) {
    await db
      .update(submissions)
      .set({ status: 'approved' }) // revert
      .where(eq(submissions.id, id));
    return apiError('WORKFLOW_FAILED', 'Failed to trigger research workflow', 502);
  }

  await logAudit({
    eventType: 'research_triggered',
    entityType: 'submission',
    entityId: id,
    stage: 'research',
    actor: 'api',
    metadata: { gapCount: openGaps.length },
  });

  return Response.json({ id, status: 'processing', gapCount: openGaps.length });
}

// GET — return research dossiers for this submission
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // Import research tables
  const { researchDossiers, researchSources, sourceConflicts } = await import('@/lib/db/schema');

  const dossiers = await db
    .select()
    .from(researchDossiers)
    .innerJoin(gaps, eq(researchDossiers.gapId, gaps.id))
    .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id));

  // Fetch sources and conflicts for each dossier
  const result = await Promise.all(
    dossiers.map(async (d) => {
      const sources = await db
        .select()
        .from(researchSources)
        .where(eq(researchSources.dossierId, d.research_dossiers.id));

      const conflicts = await db
        .select()
        .from(sourceConflicts)
        .where(eq(sourceConflicts.dossierId, d.research_dossiers.id));

      return {
        ...d.research_dossiers,
        gap: d.gaps,
        sources,
        conflicts,
      };
    }),
  );

  return Response.json({ data: result });
}
```

**Step 2: Implement callback route**

```typescript
// web/src/app/api/submissions/[id]/research/callback/route.ts
import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  gaps,
  researchDossiers,
  researchSources,
  sourceConflicts,
} from '@/lib/db/schema';
import { researchCallbackPayloadSchema } from '@/lib/schemas/research';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition } from '@/lib/orchestrator/transitions';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = researchCallbackPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // Handle error case
  if (payload.error) {
    await db
      .update(submissions)
      .set({ status: 'failed', statusReason: payload.error_message ?? 'Research workflow error' })
      .where(eq(submissions.id, id));

    await logAudit({
      eventType: 'status_change',
      entityType: 'submission',
      entityId: id,
      stage: 'research',
      actor: 'n8n',
      oldValue: { status: submission.status },
      newValue: { status: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  // Persist dossiers in transaction
  await db.transaction(async (tx) => {
    for (const dossier of payload.dossiers) {
      const [insertedDossier] = await tx
        .insert(researchDossiers)
        .values({
          gapId: dossier.gap_id,
          status: 'completed',
          timeSpentSeconds: dossier.time_spent_seconds,
          synthesisNotes: dossier.synthesis_notes,
          overallCoverage: dossier.overall_coverage as 'full' | 'partial' | 'tangential' | 'none',
        })
        .returning();

      // Insert sources
      const insertedSources: Array<{ id: string }> = [];
      for (const source of dossier.sources) {
        const [s] = await tx
          .insert(researchSources)
          .values({
            dossierId: insertedDossier.id,
            url: source.url,
            creator: source.creator,
            platform: source.platform,
            relevantExcerpt: source.relevant_excerpt,
            credibilityScore: String(source.credibility_score),
            credibilityBreakdown: source.credibility_breakdown,
            gapCoverage: source.gap_coverage as 'full' | 'partial' | 'tangential' | 'none',
          })
          .returning();
        insertedSources.push(s);
      }

      // Insert conflicts
      for (const conflict of dossier.conflicts) {
        await tx.insert(sourceConflicts).values({
          dossierId: insertedDossier.id,
          sourceAId: insertedSources[conflict.source_a_index]?.id ?? insertedSources[0]?.id,
          sourceBId: insertedSources[conflict.source_b_index]?.id ?? insertedSources[1]?.id,
          description: conflict.description,
          resolution: conflict.resolution as 'a_b_test' | 'context_dependent' | 'unresolved',
        });
      }

      // Update gap status
      const coverage = dossier.overall_coverage;
      const gapStatus = coverage === 'full' ? 'researched'
        : coverage === 'partial' ? 'partially_researched'
        : coverage === 'none' ? 'open'
        : 'partially_researched';

      await tx
        .update(gaps)
        .set({ status: gapStatus as 'open' | 'researched' | 'partially_researched' })
        .where(eq(gaps.id, dossier.gap_id));
    }
  });

  // Update submission status
  await db
    .update(submissions)
    .set({ status: 'researched', processingCompletedAt: new Date() })
    .where(eq(submissions.id, id));

  // Log API cost if metadata provided
  if (payload.metadata) {
    await logApiCall({
      submissionId: id,
      stage: 'research',
      serviceName: 'claude',
      operation: 'research_credibility_scoring',
      modelVersion: payload.metadata.model_version,
      inputTokens: payload.metadata.input_tokens,
      outputTokens: payload.metadata.output_tokens,
      requestDurationMs: payload.metadata.extraction_duration_ms,
    });
  }

  await logAudit({
    eventType: 'status_change',
    entityType: 'submission',
    entityId: id,
    stage: 'research',
    actor: 'n8n',
    oldValue: { status: submission.status },
    newValue: { status: 'researched' },
    metadata: { dossierCount: payload.dossiers.length },
  });

  // Record state transition
  await recordTransition(id, 1, 'RESEARCHED', 'research_complete', {
    dossierCount: payload.dossiers.length,
  });

  return Response.json({ ok: true, status: 'researched' });
}
```

**Step 3: Commit**

```bash
cd web && git add src/app/api/submissions/\[id\]/research/ && git commit -m "feat: add RESEARCH API routes (trigger + callback)"
```

---

### Task 10: Create RESEARCH Claude prompt template

**Files:**
- Create: `Autonomous-Business-Idea/03-Research/research-credibility-prompt.md`

**Step 1: Write prompt template**

```markdown
# Research & Credibility Scoring

You are a research agent. For each gap below, find and evaluate sources that address it.

## Gaps to Research

{{gaps_list}}

## For Each Gap, Return:

1. **Search queries** you would use to find relevant content
2. **Sources found** — evaluate each on the 5-signal credibility model:
   - **Verifiable outcomes** (0.0-1.0): Does the source show receipts/dashboards/specific numbers?
   - **Practitioner indicators** (0.0-1.0): Does the source describe failure modes and edge cases?
   - **Cross-source corroboration** (0.0-1.0): Do other sources confirm the same approach?
   - **Recency** (0.0-1.0): Published within 12 months? Tools/platforms still current?
   - **Engagement quality** (0.0-1.0): Substantive comments vs. generic praise?

3. **Composite score**: (outcomes * 0.30) + (practitioner * 0.25) + (corroboration * 0.20) + (recency * 0.15) + (engagement * 0.10)

4. **Gap coverage**: full | partial | tangential | none

5. **Conflicts**: If sources contradict, record both positions with context

6. **Synthesis**: How well is this gap covered overall?

## Output Format

Return ONLY valid JSON matching this structure:

```json
{
  "dossiers": [
    {
      "gap_id": "uuid",
      "sources": [
        {
          "url": "https://...",
          "creator": "Name",
          "platform": "youtube",
          "relevant_excerpt": "The key insight is...",
          "credibility_score": 0.75,
          "credibility_breakdown": {
            "verifiable_outcomes": 0.8,
            "practitioner_indicators": 0.7,
            "cross_source_corroboration": 0.6,
            "recency": 0.9,
            "engagement_quality": 0.5
          },
          "gap_coverage": "full"
        }
      ],
      "conflicts": [],
      "synthesis_notes": "This gap is well addressed by...",
      "overall_coverage": "full",
      "time_spent_seconds": 120
    }
  ]
}
```

Constraints:
- Maximum 5 sources per gap
- Maximum 30 minutes per gap
- Require 2+ sources for "full" coverage
- Excerpt max 1000 characters
- Synthesis notes max 2000 characters
```

**Step 2: Commit**

```bash
git add Autonomous-Business-Idea/03-Research/ && git commit -m "feat: add RESEARCH credibility scoring prompt template"
```

---

### Task 11: Integrate RESEARCH auto-advance in ANALYZE callback

**Files:**
- Modify: `web/src/app/api/idea-models/[id]/analyze/callback/route.ts`

After the analyze callback persists the gap report and sets status, add auto-trigger for RESEARCH:

**Step 1: Read current callback to understand structure**

Check the analyze callback route for the success path where it sets status to 'completed'.

**Step 2: Add auto-advance after successful analysis**

After the gap report is persisted and the idea_model status is set to 'completed', add:

```typescript
// After setting analyze status to 'completed' and submission status update:
// Auto-trigger RESEARCH for open, researchable gaps
const openGaps = await db
  .select({
    id: gaps.id,
    stage: gaps.stage,
    description: gaps.description,
    severity: gaps.severity,
    researchability: gaps.researchability,
  })
  .from(gaps)
  .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
  .where(
    and(
      eq(gapReports.ideaModelId, payload.idea_model_id),
      eq(gaps.status, 'open'),
      ne(gaps.researchability, 'experiment_only'),
    ),
  );

if (openGaps.length > 0) {
  const { triggerResearchWorkflow } = await import('@/lib/n8n/trigger-research');
  triggerResearchWorkflow({
    submissionId: submission.id,
    gaps: openGaps,
  }).catch((err) =>
    console.error('Auto-trigger research failed:', err),
  );
}
```

**Step 3: Commit**

```bash
cd web && git add src/app/api/idea-models/\[id\]/analyze/callback/route.ts && git commit -m "feat: auto-trigger RESEARCH after successful ANALYZE"
```

---

## M3: Phase 4 — SYNTHESIZE

### Task 12: Create SYNTHESIZE Zod schemas

**Files:**
- Create: `web/src/lib/schemas/synthesize.ts`
- Test: `web/src/lib/schemas/__tests__/synthesize.test.ts`

Follow same pattern as Task 7: define `playbookStepSchema`, `mvtSchema`, `abandonCriteriaSchema`, `playbookSchema`, `synthesizeCallbackPayloadSchema`. Write test first, implement, verify.

---

### Task 13: Create n8n trigger + prompt for SYNTHESIZE

**Files:**
- Create: `web/src/lib/n8n/trigger-synthesize.ts`
- Create: `Autonomous-Business-Idea/04-Synthesize/playbook-generation-prompt.md`

Follow trigger pattern from Task 8. Prompt instructs Claude to merge idea model + gap report + research dossiers into a versioned playbook with MVT.

---

### Task 14: Create SYNTHESIZE API routes

**Files:**
- Create: `web/src/app/api/submissions/[id]/synthesize/route.ts` (POST trigger + GET playbooks)
- Create: `web/src/app/api/submissions/[id]/synthesize/callback/route.ts`
- Create: `web/src/app/api/playbooks/[id]/route.ts` (GET specific playbook)
- Create: `web/src/app/api/playbooks/[id]/approve/route.ts`
- Create: `web/src/app/api/playbooks/[id]/reject/route.ts`

Follow callback pattern from Task 9. Approval route creates approval gate + records state transition.

---

### Task 15: Wire RESEARCH → SYNTHESIZE auto-advance

**Files:**
- Modify: `web/src/app/api/submissions/[id]/research/callback/route.ts`

After research callback sets status to 'researched', auto-trigger SYNTHESIZE workflow.

---

### Task 16: Add playbook experiment support

**Files:**
- Create: `web/src/app/api/experiments/[id]/route.ts` (GET experiment with variants)
- Modify: `web/src/app/api/submissions/[id]/synthesize/callback/route.ts` to handle experiment creation when conflicts detected

---

## M4: Phase 5 — EXECUTE

### Task 17: Create service adapter infrastructure

**Files:**
- Create: `web/src/lib/services/adapter.ts` (base interface)
- Create: `web/src/lib/services/webflow.ts`
- Create: `web/src/lib/services/instantly.ts`
- Create: `web/src/lib/services/stripe-service.ts`
- Create: `web/src/lib/services/meta-ads.ts`
- Create: `web/src/lib/services/google-ads.ts`
- Create: `web/src/lib/services/posthog.ts`
- Create: `web/src/lib/services/youtube-data.ts`
- Create: `web/src/lib/services/brave-search.ts`
- Test: `web/src/lib/services/__tests__/adapter.test.ts`

Each adapter implements:
```typescript
export interface ServiceAdapter {
  name: string;
  isConfigured(): boolean;
  healthCheck(): Promise<boolean>;
}
```

---

### Task 18: Create budget controller

**Files:**
- Create: `web/src/lib/budget/controller.ts`
- Test: `web/src/lib/budget/__tests__/controller.test.ts`

Implements: `checkBudget(playbookId, stepId, requestedAmount)` → returns `{ authorized, reason, authorizationId }`.

---

### Task 19: Create EXECUTE API routes

**Files:**
- Create: `web/src/app/api/playbooks/[id]/execute/route.ts`
- Create: `web/src/app/api/executions/[id]/route.ts` (GET execution log)
- Create: `web/src/app/api/executions/[id]/callback/route.ts`
- Create: `web/src/app/api/budget-authorizations/[id]/approve/route.ts`
- Create: `web/src/app/api/budget-authorizations/[id]/deny/route.ts`

---

### Task 20: Create n8n trigger for EXECUTE

**Files:**
- Create: `web/src/lib/n8n/trigger-execute.ts`

---

### Task 21: Wire SYNTHESIZE → EXECUTE (via approval gate)

**Files:**
- Modify synthesize callback to create playbook_approval gate
- Modify playbook approve route to trigger execution

---

### Task 22: Create EXECUTE Zod schemas

**Files:**
- Create: `web/src/lib/schemas/execute.ts`
- Test: `web/src/lib/schemas/__tests__/execute.test.ts`

---

## M5: Phase 6 — MONITOR

### Task 23: Create MONITOR Zod schemas

**Files:**
- Create: `web/src/lib/schemas/monitor.ts`
- Test: `web/src/lib/schemas/__tests__/monitor.test.ts`

---

### Task 24: Create n8n trigger for MONITOR

**Files:**
- Create: `web/src/lib/n8n/trigger-monitor.ts`

---

### Task 25: Create MONITOR API routes

**Files:**
- Create: `web/src/app/api/executions/[id]/monitor/route.ts`
- Create: `web/src/app/api/executions/[id]/monitor/callback/route.ts`
- Create: `web/src/app/api/executions/[id]/performance/route.ts`

---

### Task 26: Implement observation window validation

**Files:**
- Create: `web/src/lib/monitor/observation-windows.ts`
- Test: `web/src/lib/monitor/__tests__/observation-windows.test.ts`

Enforces minimum observation windows per channel (cold email: 72h, landing page: 7d, organic: 14d, DMs: 5d).

---

### Task 27: Wire EXECUTE → MONITOR auto-advance

**Files:**
- Modify execution callback to auto-trigger MONITOR when all steps complete

---

## M6: Phase 7 — DIAGNOSE

### Task 28: Create DIAGNOSE Zod schemas

**Files:**
- Create: `web/src/lib/schemas/diagnose.ts`
- Test: `web/src/lib/schemas/__tests__/diagnose.test.ts`

---

### Task 29: Create diagnosis prompt + n8n trigger

**Files:**
- Create: `web/src/lib/n8n/trigger-diagnose.ts`
- Create: `Autonomous-Business-Idea/07-Diagnose/diagnosis-prompt.md`

---

### Task 30: Create DIAGNOSE API routes

**Files:**
- Create: `web/src/app/api/executions/[id]/diagnose/route.ts`
- Create: `web/src/app/api/executions/[id]/diagnose/callback/route.ts`
- Create: `web/src/app/api/submissions/[id]/diagnosis/route.ts`

---

### Task 31: Implement regression + oscillation detection

**Files:**
- Create: `web/src/lib/diagnose/regression.ts`
- Test: `web/src/lib/diagnose/__tests__/regression.test.ts`

Compares current performance metrics against all prior iterations. Flags regression if current < prior by >10%. Flags oscillation if alternating approaches for 3+ iterations.

---

### Task 32: Wire MONITOR → DIAGNOSE auto-advance

**Files:**
- Modify monitor callback to auto-trigger DIAGNOSE when observation window met

---

## M7: Phase 8 — ITERATE + Integration

### Task 33: Create iteration decision endpoint

**Files:**
- Create: `web/src/app/api/submissions/[id]/iterate/route.ts`

POST endpoint: reads latest diagnosis report → applies decision tree → creates approval gate or auto-advances.

---

### Task 34: Create approval gate API routes

**Files:**
- Create: `web/src/app/api/approval-gates/route.ts` (GET pending)
- Create: `web/src/app/api/approval-gates/[id]/respond/route.ts` (POST)

---

### Task 35: Create state + timeline endpoints

**Files:**
- Create: `web/src/app/api/submissions/[id]/state/route.ts`
- Create: `web/src/app/api/submissions/[id]/timeline/route.ts`
- Create: `web/src/app/api/submissions/[id]/budget/route.ts`

---

### Task 36: Wire DIAGNOSE → ITERATE decision loop

**Files:**
- Modify diagnose callback to call iterate endpoint
- Handle tweak/pivot → SYNTHESIZE, research → ANALYZE, abandon → gate, success → gate

---

### Task 37: Implement gate expiration checker

**Files:**
- Create: `web/src/lib/orchestrator/gate-expiration.ts`

Checks for gates past 72h and auto-pauses them. Can be called from a cron n8n workflow.

---

## M8: Dashboard + Polish

### Task 38: Enhanced dashboard with pipeline stepper

**Files:**
- Modify: `web/src/app/dashboard/page.tsx`

Add pipeline progress indicator, new status tabs, iteration badge, pending approvals banner.

---

### Task 39: Submission detail — new phase sections

**Files:**
- Modify: `web/src/app/submissions/[id]/page.tsx`

Add collapsible sections: Research Dossiers, Execution Playbook (with approve/reject), Execution Progress, Performance Report, Diagnosis, Iteration Timeline.

---

### Task 40: Approvals page

**Files:**
- Create: `web/src/app/approvals/page.tsx`

Lists all pending approval gates with 6-point protocol, approve/reject/modify actions, 72h countdown.

---

### Task 41: Budget overview page

**Files:**
- Create: `web/src/app/budget/page.tsx`

Per-submission spend summary, global spend total, recent authorizations.

---

## Running Tests

After each milestone:

```bash
cd web && npx vitest run
```

All existing tests should continue to pass. New tests should pass.

## Environment Variables (for future)

Add these to `.env.local` when API keys are available:

```
# Phase 3 RESEARCH
YOUTUBE_API_KEY=
BRAVE_API_KEY=

# Phase 5 EXECUTE
WEBFLOW_API_TOKEN=
WEBFLOW_SITE_ID=
INSTANTLY_API_KEY=
STRIPE_SECRET_KEY=
META_ACCESS_TOKEN=
META_AD_ACCOUNT_ID=
GOOGLE_ADS_DEVELOPER_TOKEN=
GOOGLE_ADS_CLIENT_ID=
GOOGLE_ADS_CLIENT_SECRET=
GOOGLE_ADS_REFRESH_TOKEN=
GOOGLE_ADS_CUSTOMER_ID=

# Phase 6 MONITOR
POSTHOG_API_KEY=
POSTHOG_HOST=
```
