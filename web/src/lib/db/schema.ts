import {
  pgTable,
  pgEnum,
  text,
  integer,
  boolean,
  timestamp,
  uuid,
  numeric,
  date,
  jsonb,
  check,
  unique,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// ============================================================================
// Enums
// ============================================================================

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
]);

export const timeSensitivityEnum = pgEnum('time_sensitivity', [
  'evergreen',
  'trending',
  'time_boxed',
  'unknown',
]);

export const riskLevelEnum = pgEnum('risk_level', ['high', 'medium', 'low']);

export const sourceTypeEnum = pgEnum('source_type', [
  'youtube_video',
  'blog_post',
  'reddit_post',
  'podcast',
  'other',
]);

export const pipelineStageEnum = pgEnum('pipeline_stage', [
  'ingest',
  'analyze',
  'research',
  'synthesize',
  'execute',
  'monitor',
  'diagnose',
  'iterate',
]);

export const analyzeStatusEnum = pgEnum('analyze_status', [
  'pending',
  'queued',
  'processing',
  'completed',
  'failed',
]);

export const gapResearchabilityEnum = pgEnum('gap_researchability', [
  'high',
  'medium',
  'low',
  'experiment_only',
]);

export const gapStatusEnum = pgEnum('gap_status', [
  'open',
  'researched',
  'partially_researched',
  'resolved',
  'unresolvable',
  'requires_experimentation',
]);

export const gapAddedByEnum = pgEnum('gap_added_by', [
  'agent_2',
  'agent_7',
]);

// ============================================================================
// Lookup Tables (with seed data embedded in migration — see drizzle/migrations)
// ============================================================================

export const businessModelTypes = pgTable('business_model_types', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  frameworkVariant: text('framework_variant').notNull(),
  variantNotes: text('variant_notes'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const submissionSources = pgTable('submission_sources', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  description: text('description'),
  requiresReview: boolean('requires_review').notNull().default(true),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const stepCategories = pgTable('step_categories', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  description: text('description'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// Core Tables
// ============================================================================

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    url: text('url').notNull(),
    source: text('source')
      .notNull()
      .references(() => submissionSources.id),
    submittedBy: text('submitted_by'),
    annotations: text('annotations'),
    status: submissionStatusEnum('status').notNull().default('pending_validation'),
    statusReason: text('status_reason'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    processingStartedAt: timestamp('processing_started_at', { withTimezone: true }),
    processingWorkerId: text('processing_worker_id'),
    processingCompletedAt: timestamp('processing_completed_at', { withTimezone: true }),
    retryCount: integer('retry_count').notNull().default(0),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewedBy: text('reviewed_by'),
  },
  (table) => [
    // Partial unique index: allow re-submission of rejected/failed/unprocessable URLs
    uniqueIndex('idx_submissions_url')
      .on(table.url)
      .where(sql`status NOT IN ('rejected', 'failed', 'unprocessable')`),
    index('idx_submissions_status').on(table.status),
    index('idx_submissions_source').on(table.source),
  ],
);

export const sourceDocuments = pgTable(
  'source_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    videoId: text('video_id'),
    title: text('title'),
    channelName: text('channel_name'),
    sourceType: sourceTypeEnum('source_type').notNull(),
    rawContent: text('raw_content').notNull(),
    contentFormat: text('content_format').notNull().default('plain'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_source_docs_submission').on(table.submissionId),
    index('idx_source_docs_video_id').on(table.videoId),
  ],
);

export const rateLimits = pgTable(
  'rate_limits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: text('source')
      .notNull()
      .references(() => submissionSources.id),
    maxSubmissions: integer('max_submissions').notNull().default(10),
    windowSeconds: integer('window_seconds').notNull().default(3600),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('rate_limits_source_unique').on(table.source)],
);

export const ideaModels = pgTable(
  'idea_models',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    ideaNumber: integer('idea_number').notNull().default(1),
    totalIdeasInSource: integer('total_ideas_in_source').notNull().default(1),
    sourceUrl: text('source_url').notNull(),
    sourceCreator: text('source_creator').notNull(),
    sourcePublishedDate: date('source_published_date'),
    ingestedAt: timestamp('ingested_at', { withTimezone: true }).notNull().defaultNow(),
    videoId: text('video_id'),
    sourceType: sourceTypeEnum('source_type').notNull().default('youtube_video'),
    businessModelType: text('business_model_type')
      .notNull()
      .references(() => businessModelTypes.id),
    classificationConfidence: numeric('classification_confidence', {
      precision: 3,
      scale: 2,
    }).notNull(),
    summary: text('summary').notNull(),
    timeSensitivity: timeSensitivityEnum('time_sensitivity').notNull().default('unknown'),
    marketWindowDeadline: date('market_window_deadline'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // Phase 02 ANALYZE columns
    pipelineStage: pipelineStageEnum('pipeline_stage').notNull().default('ingest'),
    analyzeStatus: analyzeStatusEnum('analyze_status').notNull().default('pending'),
    analyzeStartedAt: timestamp('analyze_started_at', { withTimezone: true }),
    analyzeWorkerId: text('analyze_worker_id'),
    analyzeCompletedAt: timestamp('analyze_completed_at', { withTimezone: true }),
    analyzeRetryCount: integer('analyze_retry_count').notNull().default(0),
    analyzeStatusReason: text('analyze_status_reason'),
  },
  (table) => [
    unique('idea_models_submission_idea_unique').on(table.submissionId, table.ideaNumber),
    index('idx_idea_models_submission').on(table.submissionId),
    index('idx_idea_models_video_id').on(table.videoId),
    index('idx_idea_models_analyze_status').on(table.analyzeStatus),
    index('idx_idea_models_pipeline_stage').on(table.pipelineStage),
    check(
      'classification_confidence_range',
      sql`${table.classificationConfidence} BETWEEN 0.0 AND 1.0`,
    ),
    check('summary_length', sql`char_length(${table.summary}) <= 500`),
  ],
);

export const claimedProcessSteps = pgTable(
  'claimed_process_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ideaModelId: uuid('idea_model_id')
      .notNull()
      .references(() => ideaModels.id, { onDelete: 'cascade' }),
    stepNumber: integer('step_number').notNull(),
    description: text('description').notNull(),
    category: text('category')
      .notNull()
      .references(() => stepCategories.id),
    citationTimestampStart: text('citation_timestamp_start'),
    citationTimestampEnd: text('citation_timestamp_end'),
    citationQuote: text('citation_quote').notNull(),
    confidence: numeric('confidence', { precision: 3, scale: 2 }).notNull(),
  },
  (table) => [
    unique('claimed_steps_idea_step_unique').on(table.ideaModelId, table.stepNumber),
    index('idx_steps_idea_model').on(table.ideaModelId),
    index('idx_steps_category').on(table.category),
    index('idx_steps_confidence').on(table.confidence),
    check('step_number_positive', sql`${table.stepNumber} >= 1`),
    check('step_confidence_range', sql`${table.confidence} BETWEEN 0.0 AND 1.0`),
    check('citation_quote_length', sql`char_length(${table.citationQuote}) <= 300`),
  ],
);

export const claimedMetrics = pgTable(
  'claimed_metrics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ideaModelId: uuid('idea_model_id')
      .notNull()
      .references(() => ideaModels.id, { onDelete: 'cascade' }),
    metricName: text('metric_name').notNull(),
    value: text('value').notNull(),
    citation: text('citation').notNull(),
    verified: boolean('verified').notNull().default(false),
  },
  (table) => [
    unique('claimed_metrics_idea_metric_unique').on(table.ideaModelId, table.metricName),
    index('idx_metrics_idea_model').on(table.ideaModelId),
  ],
);

export const toolsMentioned = pgTable(
  'tools_mentioned',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ideaModelId: uuid('idea_model_id')
      .notNull()
      .references(() => ideaModels.id, { onDelete: 'cascade' }),
    toolName: text('tool_name').notNull(),
  },
  (table) => [
    unique('tools_idea_tool_unique').on(table.ideaModelId, table.toolName),
    index('idx_tools_idea_model').on(table.ideaModelId),
  ],
);

export const assumptions = pgTable(
  'assumptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ideaModelId: uuid('idea_model_id')
      .notNull()
      .references(() => ideaModels.id, { onDelete: 'cascade' }),
    statement: text('statement').notNull(),
    riskLevel: riskLevelEnum('risk_level').notNull(),
    yourContext: text('your_context').notNull(),
  },
  (table) => [
    index('idx_assumptions_idea_model').on(table.ideaModelId),
    index('idx_assumptions_risk').on(table.riskLevel),
  ],
);

export const categoryTags = pgTable(
  'category_tags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ideaModelId: uuid('idea_model_id')
      .notNull()
      .references(() => ideaModels.id, { onDelete: 'cascade' }),
    tag: text('tag').notNull(),
  },
  (table) => [
    unique('category_tags_idea_tag_unique').on(table.ideaModelId, table.tag),
    index('idx_tags_idea_model').on(table.ideaModelId),
  ],
);

// ============================================================================
// Phase 02 ANALYZE Tables
// ============================================================================

export const gapReports = pgTable(
  'gap_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ideaModelId: uuid('idea_model_id')
      .notNull()
      .references(() => ideaModels.id, { onDelete: 'cascade' }),
    frameworkVariant: text('framework_variant').notNull(),
    completenessScore: numeric('completeness_score', {
      precision: 3,
      scale: 2,
    }).notNull(),
    iteration: integer('iteration').notNull().default(1),
    analysisNotes: text('analysis_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_gap_reports_idea_model').on(table.ideaModelId),
    check(
      'completeness_score_range',
      sql`${table.completenessScore} BETWEEN 0.0 AND 1.0`,
    ),
  ],
);

export const gaps = pgTable(
  'gaps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gapReportId: uuid('gap_report_id')
      .notNull()
      .references(() => gapReports.id, { onDelete: 'cascade' }),
    stage: text('stage').notNull(),
    description: text('description').notNull(),
    severity: integer('severity').notNull(),
    researchability: gapResearchabilityEnum('researchability').notNull(),
    status: gapStatusEnum('status').notNull().default('open'),
    addedBy: gapAddedByEnum('added_by').notNull().default('agent_2'),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_gaps_gap_report').on(table.gapReportId),
    index('idx_gaps_severity').on(table.severity),
    index('idx_gaps_status').on(table.status),
    index('idx_gaps_researchability').on(table.researchability),
    check('gap_severity_range', sql`${table.severity} BETWEEN 1 AND 5`),
    check('gap_description_length', sql`char_length(${table.description}) <= 500`),
  ],
);

export const gapDependencies = pgTable(
  'gap_dependencies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gapId: uuid('gap_id')
      .notNull()
      .references(() => gaps.id, { onDelete: 'cascade' }),
    dependsOnGapId: uuid('depends_on_gap_id')
      .notNull()
      .references(() => gaps.id, { onDelete: 'cascade' }),
  },
  (table) => [
    unique('gap_dependencies_unique').on(table.gapId, table.dependsOnGapId),
    index('idx_gap_deps_gap').on(table.gapId),
    index('idx_gap_deps_depends_on').on(table.dependsOnGapId),
  ],
);

// ============================================================================
// System-Wide Tables
// ============================================================================

export const apiCallsLog = pgTable(
  'api_calls_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id').references(() => submissions.id),
    ideaModelId: uuid('idea_model_id').references(() => ideaModels.id),
    stage: pipelineStageEnum('stage').notNull(),
    serviceName: text('service_name').notNull(),
    operation: text('operation').notNull(),
    modelVersion: text('model_version'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    apiUnits: numeric('api_units'),
    apiUnitType: text('api_unit_type'),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 10, scale: 6 })
      .notNull()
      .default('0'),
    requestDurationMs: integer('request_duration_ms'),
    success: boolean('success').notNull().default(true),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_api_calls_submission').on(table.submissionId),
    index('idx_api_calls_idea_model').on(table.ideaModelId),
    index('idx_api_calls_stage').on(table.stage),
    index('idx_api_calls_service').on(table.serviceName),
    index('idx_api_calls_created').on(table.createdAt),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventType: text('event_type').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    stage: pipelineStageEnum('stage'),
    actor: text('actor'),
    oldValue: jsonb('old_value'),
    newValue: jsonb('new_value'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_audit_log_entity').on(table.entityType, table.entityId),
    index('idx_audit_log_event_type').on(table.eventType),
    index('idx_audit_log_stage').on(table.stage),
    index('idx_audit_log_created').on(table.createdAt),
  ],
);

export const n8nWorkflowRuns = pgTable(
  'n8n_workflow_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id').references(() => submissions.id),
    ideaModelId: uuid('idea_model_id').references(() => ideaModels.id),
    stage: pipelineStageEnum('stage').notNull(),
    n8nWorkflowId: text('n8n_workflow_id').notNull(),
    n8nWorkflowName: text('n8n_workflow_name'),
    n8nExecutionId: text('n8n_execution_id').notNull(),
    status: text('status').notNull().default('running'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    errorMessage: text('error_message'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_n8n_runs_submission').on(table.submissionId),
    index('idx_n8n_runs_idea_model').on(table.ideaModelId),
    index('idx_n8n_runs_stage').on(table.stage),
    index('idx_n8n_runs_execution').on(table.n8nExecutionId),
  ],
);

// ============================================================================
// TypeScript types (inferred from Drizzle schema)
// ============================================================================

export type BusinessModelType = typeof businessModelTypes.$inferSelect;
export type SubmissionSource = typeof submissionSources.$inferSelect;
export type StepCategory = typeof stepCategories.$inferSelect;
export type Submission = typeof submissions.$inferSelect;
export type SubmissionInsert = typeof submissions.$inferInsert;
export type SourceDocument = typeof sourceDocuments.$inferSelect;
export type SourceDocumentInsert = typeof sourceDocuments.$inferInsert;
export type RateLimit = typeof rateLimits.$inferSelect;
export type IdeaModel = typeof ideaModels.$inferSelect;
export type IdeaModelInsert = typeof ideaModels.$inferInsert;
export type ClaimedProcessStep = typeof claimedProcessSteps.$inferSelect;
export type ClaimedProcessStepInsert = typeof claimedProcessSteps.$inferInsert;
export type ClaimedMetric = typeof claimedMetrics.$inferSelect;
export type ClaimedMetricInsert = typeof claimedMetrics.$inferInsert;
export type ToolMentioned = typeof toolsMentioned.$inferSelect;
export type ToolMentionedInsert = typeof toolsMentioned.$inferInsert;
export type Assumption = typeof assumptions.$inferSelect;
export type AssumptionInsert = typeof assumptions.$inferInsert;
export type CategoryTag = typeof categoryTags.$inferSelect;
export type CategoryTagInsert = typeof categoryTags.$inferInsert;
export type ApiCallLog = typeof apiCallsLog.$inferSelect;
export type ApiCallLogInsert = typeof apiCallsLog.$inferInsert;
export type AuditLogEntry = typeof auditLog.$inferSelect;
export type AuditLogInsert = typeof auditLog.$inferInsert;
export type N8nWorkflowRun = typeof n8nWorkflowRuns.$inferSelect;
export type N8nWorkflowRunInsert = typeof n8nWorkflowRuns.$inferInsert;
export type GapReport = typeof gapReports.$inferSelect;
export type GapReportInsert = typeof gapReports.$inferInsert;
export type Gap = typeof gaps.$inferSelect;
export type GapInsert = typeof gaps.$inferInsert;
export type GapDependency = typeof gapDependencies.$inferSelect;
export type GapDependencyInsert = typeof gapDependencies.$inferInsert;
