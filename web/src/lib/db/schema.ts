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
  vector,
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
  'analyzed',
  'pending_review',
  'approved',
  'rejected',
  'unprocessable',
  'failed',
  'researched',
  'synthesized',
  'planning',
  'executing',
  'monitoring',
  'diagnosed',
  'succeeded',
  'abandoned',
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
  'plan_revision',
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
  'resolved_by_library',
]);

export const gapAddedByEnum = pgEnum('gap_added_by', [
  'agent_2',
  'agent_7',
  'importer',
]);

// 3-bucket gap taxonomy (M3, ported from the Cowork gap-and-gatekeeping register):
// - assumption: source was silent; we inferred
// - open_question: only an SME/the creator can answer
// - withheld: the source deliberately withheld or hid it (gatekeeping)
export const gapTypeEnum = pgEnum('gap_type', [
  'assumption',
  'open_question',
  'withheld',
]);

export const withheldTypeEnum = pgEnum('withheld_type', [
  'verbal_withhold',
  'visual_redaction',
  'undemonstrated_claim',
  'pointer_to_paid',
]);

export const gapImpactEnum = pgEnum('gap_impact', [
  'blocking',
  'degraded',
  'cosmetic',
]);

export const gapRecommendationEnum = pgEnum('gap_recommendation', [
  'seek_elsewhere',
  'treat_as_incomplete',
  'safe_to_skip',
]);

export const playbookStatusEnum = pgEnum('playbook_status', ['draft', 'pending_approval', 'approved', 'rejected', 'superseded']);
export const executionStatusEnum = pgEnum('execution_status', ['pending', 'running', 'completed', 'failed', 'blocked', 'cancelled']);
export const actionResultEnum = pgEnum('action_result', ['success', 'partial', 'failed', 'skipped', 'blocked']);
export const automationTierEnum = pgEnum('automation_tier', ['full', 'semi', 'manual']);
export const dataHandlingEnum = pgEnum('data_handling', ['none', 'public_only', 'pii_involved']);
export const gateTypeEnum = pgEnum('gate_type', ['playbook_approval', 'budget_authorization', 'iteration_continuation', 'abandon_confirmation', 'threshold_extension', 'revision_approval']);
export const gateStatusEnum = pgEnum('gate_status', ['pending', 'approved', 'rejected', 'modified', 'expired']);
export const experimentStatusEnum = pgEnum('experiment_status', ['running', 'completed', 'inconclusive']);
export const coverageLevelEnum = pgEnum('coverage_level', ['full', 'partial', 'tangential', 'none']);
export const conflictResolutionEnum = pgEnum('conflict_resolution', ['a_b_test', 'context_dependent', 'unresolved']);
export const diagnosisClassificationEnum = pgEnum('diagnosis_classification', ['working', 'partial', 'not_working', 'insufficient_data']);
export const diagnosisRecommendationEnum = pgEnum('diagnosis_recommendation', ['tweak', 'pivot', 'research', 'abandon']);
export const trendDirectionEnum = pgEnum('trend_direction', ['up', 'flat', 'down', 'insufficient_data']);

// M4 Library core enums
export const libraryProcessStatusEnum = pgEnum('library_process_status', [
  'candidate',
  'validated',
  'proven',
  'archived',
]);

export const libraryMatchStatusEnum = pgEnum('library_match_status', [
  'suggested',
  'accepted',
  'rejected',
  'applied',
]);

export const playbookStepSourceEnum = pgEnum('playbook_step_source', [
  'source_video',
  'library',
  'research',
  'synthesized',
]);

export const libraryPromotedByEnum = pgEnum('library_promoted_by', [
  'human',
  'auto',
  'importer',
]);

export const projectStatusEnum = pgEnum('project_status', [
  'active', 'paused', 'completed', 'abandoned',
]);

export const revisionStatusEnum = pgEnum('revision_status', [
  'draft', 'planned', 'pending_approval', 'approved', 'deployed',
  'active', 'completed', 'superseded', 'failed',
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

export const businessFunctions = pgTable('business_functions', {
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
    // Source-level classification metadata (populated by INGEST callback)
    businessModelType: text('business_model_type').references(() => businessModelTypes.id),
    classificationConfidence: numeric('classification_confidence', { precision: 3, scale: 2 }),
    summary: text('summary'),
    categoryTags: jsonb('category_tags'),
    timeSensitivity: timeSensitivityEnum('time_sensitivity'),
    marketWindowDeadline: date('market_window_deadline'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_source_docs_submission').on(table.submissionId),
    index('idx_source_docs_video_id').on(table.videoId),
    check('sd_classification_confidence_range',
      sql`${table.classificationConfidence} IS NULL OR ${table.classificationConfidence} BETWEEN 0.0 AND 1.0`),
    check('sd_summary_length',
      sql`${table.summary} IS NULL OR char_length(${table.summary}) <= 500`),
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

export const processingLimits = pgTable(
  'processing_limits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    stage: pipelineStageEnum('stage').notNull(),
    maxConcurrent: integer('max_concurrent').notNull().default(4),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('processing_limits_stage_unique').on(table.stage)],
);

// ─── v1 INGEST tables (idea-model-centric) ──────────────────────────────────
// The v1 API routes and extraction schema were removed in M8. These tables are
// retained only so historical rows stay queryable until the drop migration.
// Tables in the cluster: ideaModels, claimedProcessSteps, claimedMetrics,
// toolsMentioned, assumptions, categoryTags.

/** @deprecated — dropped after first clean v3 pipeline run (M8 follow-up migration). Superseded by `processes`. */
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

/** @deprecated — dropped after first clean v3 pipeline run (M8 follow-up migration). Superseded by `processSteps`. */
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

/** @deprecated — dropped after first clean v3 pipeline run (M8 follow-up migration). Superseded by `processMetrics`. */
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

/** @deprecated — dropped after first clean v3 pipeline run (M8 follow-up migration). Superseded by `processTools`. */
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

/** @deprecated — dropped after first clean v3 pipeline run (M8 follow-up migration). Superseded by `processAssumptions`. */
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

/** @deprecated — dropped after first clean v3 pipeline run (M8 follow-up migration). Source-level tags now live on `sourceDocuments.categoryTags`. */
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
// Process-Centric INGEST Tables (v2)
// ============================================================================

export const processes = pgTable(
  'processes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    processNumber: integer('process_number').notNull(),
    totalProcessesInSource: integer('total_processes_in_source').notNull(),
    name: text('name').notNull(),
    category: text('category')
      .notNull()
      .references(() => stepCategories.id),
    goal: text('goal').notNull(),
    depthScore: numeric('depth_score', { precision: 3, scale: 2 }).notNull(),
    prerequisites: jsonb('prerequisites'),
    expectedOutcome: text('expected_outcome'),
    sourceUrl: text('source_url'),
    sourceCreator: text('source_creator'),
    sourcePublishedDate: date('source_published_date'),
    videoId: text('video_id'),
    sourceType: sourceTypeEnum('source_type').notNull().default('youtube_video'),
    citationTimestampStart: text('citation_timestamp_start'),
    citationTimestampEnd: text('citation_timestamp_end'),
    // Pipeline tracking
    pipelineStage: pipelineStageEnum('pipeline_stage').notNull().default('ingest'),
    analyzeStatus: analyzeStatusEnum('analyze_status').notNull().default('pending'),
    analyzeStartedAt: timestamp('analyze_started_at', { withTimezone: true }),
    analyzeWorkerId: text('analyze_worker_id'),
    analyzeCompletedAt: timestamp('analyze_completed_at', { withTimezone: true }),
    analyzeRetryCount: integer('analyze_retry_count').notNull().default(0),
    analyzeStatusReason: text('analyze_status_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('processes_submission_number_unique').on(table.submissionId, table.processNumber),
    index('idx_processes_submission').on(table.submissionId),
    index('idx_processes_category').on(table.category),
    index('idx_processes_depth_score').on(table.depthScore),
    index('idx_processes_analyze_status').on(table.analyzeStatus),
    index('idx_processes_pipeline_stage').on(table.pipelineStage),
    check('depth_score_range', sql`${table.depthScore} BETWEEN 0.0 AND 1.0`),
  ],
);

export const processSteps = pgTable(
  'process_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    processId: uuid('process_id')
      .notNull()
      .references(() => processes.id, { onDelete: 'cascade' }),
    stepNumber: integer('step_number').notNull(),
    title: text('title').notNull(),
    instruction: text('instruction').notNull(),
    tips: jsonb('tips'),
    gotchas: jsonb('gotchas'),
    expectedDuration: text('expected_duration'),
    citationTimestampStart: text('citation_timestamp_start'),
    citationTimestampEnd: text('citation_timestamp_end'),
    citationQuote: text('citation_quote'),
    confidence: numeric('confidence', { precision: 3, scale: 2 }),
    // Citation verification (M3, deterministic phase 1.5): the stored quote is
    // mechanically re-checked against the transcript near the claimed
    // timestamp. NULL = not yet verified.
    citationVerified: boolean('citation_verified'),
    citationMatchScore: numeric('citation_match_score', { precision: 3, scale: 2 }),
    citationMatchedLine: text('citation_matched_line'),
    citationVerifiedAt: timestamp('citation_verified_at', { withTimezone: true }),
  },
  (table) => [
    unique('process_steps_process_step_unique').on(table.processId, table.stepNumber),
    index('idx_process_steps_process').on(table.processId),
    check('ps_step_number_positive', sql`${table.stepNumber} >= 1`),
    check('ps_confidence_range',
      sql`${table.confidence} IS NULL OR ${table.confidence} BETWEEN 0.0 AND 1.0`),
  ],
);

export const techniques = pgTable(
  'techniques',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    processId: uuid('process_id')
      .notNull()
      .references(() => processes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull(),
    implementation: text('implementation'),
    whenToUse: text('when_to_use'),
    whenNotToUse: text('when_not_to_use'),
    citationTimestampStart: text('citation_timestamp_start'),
    citationTimestampEnd: text('citation_timestamp_end'),
    citationQuote: text('citation_quote'),
  },
  (table) => [
    index('idx_techniques_process').on(table.processId),
  ],
);

export const decisionFrameworks = pgTable(
  'decision_frameworks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    processId: uuid('process_id')
      .notNull()
      .references(() => processes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull(),
    options: jsonb('options').notNull(),
    recommendation: text('recommendation'),
    citationQuote: text('citation_quote'),
  },
  (table) => [
    index('idx_decision_frameworks_process').on(table.processId),
  ],
);

export const commonMistakes = pgTable(
  'common_mistakes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    processId: uuid('process_id')
      .notNull()
      .references(() => processes.id, { onDelete: 'cascade' }),
    mistake: text('mistake').notNull(),
    consequence: text('consequence'),
    fix: text('fix'),
    citationQuote: text('citation_quote'),
  },
  (table) => [
    index('idx_common_mistakes_process').on(table.processId),
  ],
);

export const processTools = pgTable(
  'process_tools',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    processId: uuid('process_id')
      .notNull()
      .references(() => processes.id, { onDelete: 'cascade' }),
    toolName: text('tool_name').notNull(),
    purpose: text('purpose'),
    isRequired: boolean('is_required').notNull().default(false),
    alternatives: jsonb('alternatives'),
  },
  (table) => [
    unique('process_tools_process_tool_unique').on(table.processId, table.toolName),
    index('idx_process_tools_process').on(table.processId),
  ],
);

export const processMetrics = pgTable(
  'process_metrics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    processId: uuid('process_id')
      .notNull()
      .references(() => processes.id, { onDelete: 'cascade' }),
    metricName: text('metric_name').notNull(),
    value: text('value').notNull(),
    citation: text('citation'),
    verified: boolean('verified').notNull().default(false),
  },
  (table) => [
    unique('process_metrics_process_metric_unique').on(table.processId, table.metricName),
    index('idx_process_metrics_process').on(table.processId),
  ],
);

export const processAssumptions = pgTable(
  'process_assumptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    processId: uuid('process_id')
      .notNull()
      .references(() => processes.id, { onDelete: 'cascade' }),
    statement: text('statement').notNull(),
    riskLevel: riskLevelEnum('risk_level').notNull(),
    yourContext: text('your_context'),
  },
  (table) => [
    index('idx_process_assumptions_process').on(table.processId),
    index('idx_process_assumptions_risk').on(table.riskLevel),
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
      .references(() => ideaModels.id, { onDelete: 'cascade' }),
    processId: uuid('process_id')
      .references(() => processes.id, { onDelete: 'cascade' }),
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
    index('idx_gap_reports_process').on(table.processId),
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
    // 3-bucket taxonomy (M3). Severity stays as the research-prioritization
    // axis; the taxonomy is the remediation-routing axis. Existing rows
    // backfill to 'open_question' (the safest neutral bucket).
    gapType: gapTypeEnum('gap_type').notNull().default('open_question'),
    // Only set when gapType='withheld'. Array because sources combine
    // gatekeeping styles (e.g. "verbal-withhold / undemonstrated-claim").
    withheldTypes: withheldTypeEnum('withheld_types').array(),
    impact: gapImpactEnum('impact'),
    recommendation: gapRecommendationEnum('recommendation'),
    evidenceQuote: text('evidence_quote'),
    evidenceTimestamp: text('evidence_timestamp'),
    // Semantic-match embedding (M4 library matching). Nullable — computed
    // lazily; NOT indexed (gap counts stay small, matches are per-gap lookups).
    embedding: vector('embedding', { dimensions: 1024 }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_gaps_gap_report').on(table.gapReportId),
    index('idx_gaps_severity').on(table.severity),
    index('idx_gaps_status').on(table.status),
    index('idx_gaps_researchability').on(table.researchability),
    index('idx_gaps_gap_type').on(table.gapType),
    check('gap_severity_range', sql`${table.severity} BETWEEN 1 AND 5`),
    check('gap_description_length', sql`char_length(${table.description}) <= 500`),
    check('gap_evidence_quote_length', sql`char_length(${table.evidenceQuote}) <= 500`),
    check(
      'gap_withheld_types_only_for_withheld',
      sql`${table.gapType} = 'withheld' OR ${table.withheldTypes} IS NULL`,
    ),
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
// Phase 03 RESEARCH Tables
// ============================================================================

export const researchDossiers = pgTable(
  'research_dossiers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gapId: uuid('gap_id')
      .notNull()
      .references(() => gaps.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('open'),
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
    platform: text('platform').notNull(),
    relevantExcerpt: text('relevant_excerpt'),
    credibilityScore: numeric('credibility_score', { precision: 3, scale: 2 }),
    credibilityBreakdown: jsonb('credibility_breakdown'),
    gapCoverage: coverageLevelEnum('gap_coverage'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_research_sources_dossier').on(table.dossierId),
    check('rs_credibility_score_range',
      sql`${table.credibilityScore} IS NULL OR ${table.credibilityScore} BETWEEN 0.0 AND 1.0`),
    check('rs_relevant_excerpt_length',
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

// ============================================================================
// Phase 04 SYNTHESIZE Tables
// ============================================================================

export const playbookExperiments = pgTable(
  'playbook_experiments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .references(() => submissions.id),
    iterationNumber: integer('iteration_number').notNull(),
    testVariable: text('test_variable').notNull(),
    hypothesis: text('hypothesis'),
    status: experimentStatusEnum('status').default('running'),
    winnerPlaybookId: uuid('winner_playbook_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_playbook_experiments_submission').on(table.submissionId),
  ],
);

export const executionPlaybooks = pgTable(
  'execution_playbooks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .references(() => submissions.id),
    experimentId: uuid('experiment_id')
      .references(() => playbookExperiments.id),
    variantLabel: text('variant_label'),
    variantDiff: text('variant_diff'),
    version: integer('version').notNull().default(1),
    previousVersionId: uuid('previous_version_id'),
    changeSummary: text('change_summary'),
    mvt: jsonb('mvt'),
    budgetCapUsd: numeric('budget_cap_usd', { precision: 10, scale: 2 }),
    timeBudgetDays: integer('time_budget_days'),
    abandonCriteria: jsonb('abandon_criteria'),
    status: playbookStatusEnum('status').default('draft'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: text('approved_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_execution_playbooks_submission').on(table.submissionId),
    index('idx_execution_playbooks_experiment').on(table.experimentId),
    index('idx_execution_playbooks_status').on(table.status),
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
    toolsRequired: jsonb('tools_required').default([]),
    automationTier: automationTierEnum('automation_tier').default('manual'),
    successCriteria: text('success_criteria'),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 10, scale: 2 }).default('0'),
    estimatedHours: numeric('estimated_hours', { precision: 6, scale: 2 }),
    fallback: text('fallback'),
    dependencies: jsonb('dependencies').default([]),
    dataHandling: dataHandlingEnum('data_handling').default('none'),
    // Provenance (M4 library): where this step came from and, when sourced
    // from the library, which library process supplied it.
    sourceType: playbookStepSourceEnum('source_type'),
    libraryProcessId: uuid('library_process_id').references(() => libraryProcesses.id),
  },
  (table) => [
    unique('playbook_steps_playbook_step_unique').on(table.playbookId, table.stepNumber),
    index('idx_playbook_steps_playbook').on(table.playbookId),
    check('pbs_step_number_positive', sql`${table.stepNumber} >= 1`),
  ],
);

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
    index('idx_budget_authorizations_playbook').on(table.playbookId),
  ],
);

export const executionLogs = pgTable(
  'execution_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    playbookId: uuid('playbook_id')
      .notNull()
      .references(() => executionPlaybooks.id),
    revisionId: uuid('revision_id')
      .references(() => revisions.id),
    iterationNumber: integer('iteration_number').notNull().default(1),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    totalSpendUsd: numeric('total_spend_usd', { precision: 10, scale: 2 }).default('0'),
    cumulativeSpendUsd: numeric('cumulative_spend_usd', { precision: 10, scale: 2 }).default('0'),
    status: executionStatusEnum('status').default('pending'),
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
    artifacts: jsonb('artifacts'),
    result: actionResultEnum('result').notNull(),
    errorDetail: text('error_detail'),
    costUsd: numeric('cost_usd', { precision: 10, scale: 2 }).default('0'),
    durationSeconds: integer('duration_seconds'),
    piiHandled: boolean('pii_handled').default(false),
    budgetAuthorizationId: uuid('budget_authorization_id')
      .references(() => budgetAuthorizations.id),
  },
  (table) => [
    index('idx_execution_actions_log').on(table.executionLogId),
    index('idx_execution_actions_step').on(table.stepId),
  ],
);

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
    observationWindow: jsonb('observation_window'),
    dataCompleteness: text('data_completeness').default('minimal'),
    classification: text('classification'),
    // Idempotency key: the n8n phase run_id. Re-delivered callbacks for the
    // same run conflict here instead of inserting a duplicate report.
    // (Uniqueness is per-run, not per-execution-log — scheduled re-monitoring
    // legitimately creates many reports per execution log.)
    runId: text('run_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_performance_reports_execution_log').on(table.executionLogId),
    uniqueIndex('idx_performance_reports_run_id')
      .on(table.runId)
      .where(sql`run_id IS NOT NULL`),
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
    unit: text('unit').notNull(),
    sampleSize: integer('sample_size').default(0),
    statisticallySignificant: boolean('statistically_significant').default(false),
  },
  (table) => [
    index('idx_performance_metrics_report').on(table.reportId),
  ],
);

export const qualitativeSignals = pgTable(
  'qualitative_signals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => performanceReports.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    content: text('content').notNull(),
    sentiment: text('sentiment').notNull(),
    objectionType: text('objection_type'),
  },
  (table) => [
    index('idx_qualitative_signals_report').on(table.reportId),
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
    trend: trendDirectionEnum('trend').default('insufficient_data'),
  },
  (table) => [
    index('idx_slow_burn_indicators_report').on(table.reportId),
  ],
);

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
    regressionDetected: boolean('regression_detected').default(false),
    regressionVsIteration: integer('regression_vs_iteration'),
    recommendation: diagnosisRecommendationEnum('recommendation').notNull(),
    abandonCriteriaTriggered: text('abandon_criteria_triggered'),
    isFinal: boolean('is_final').default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_diagnosis_reports_submission').on(table.submissionId),
    // One diagnosis per performance report — structural idempotency for the
    // DIAGNOSE callback (re-delivery conflicts instead of duplicating).
    uniqueIndex('idx_diagnosis_reports_performance_report').on(table.performanceReportId),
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
    evidenceFor: jsonb('evidence_for').default([]),
    evidenceAgainst: jsonb('evidence_against').default([]),
  },
  (table) => [
    index('idx_hypotheses_diagnosis').on(table.diagnosisId),
    check('hyp_confidence_range',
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
    changes: jsonb('changes').notNull(),
    status: text('status').default('pending'),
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
    gaps: jsonb('gaps').notNull(),
    status: text('status').default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_gap_addendums_diagnosis').on(table.diagnosisId),
  ],
);

// ============================================================================
// Phase 08 ITERATE Tables
// ============================================================================

export const ideaIterations = pgTable(
  'idea_iterations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id),
    iterationNumber: integer('iteration_number').notNull(),
    state: text('state').notNull(),
    enteredAt: timestamp('entered_at', { withTimezone: true }).notNull().defaultNow(),
    exitedAt: timestamp('exited_at', { withTimezone: true }),
    trigger: text('trigger').notNull(),
    metadata: jsonb('metadata'),
  },
  (table) => [
    index('idx_idea_iterations_submission').on(table.submissionId),
    index('idx_idea_iterations_state').on(table.state),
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
    payload: jsonb('payload').notNull(),
    status: gateStatusEnum('status').default('pending'),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    response: jsonb('response'),
    respondedBy: text('responded_by'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_approval_gates_submission').on(table.submissionId),
    index('idx_approval_gates_status').on(table.status),
    index('idx_approval_gates_expires_at').on(table.expiresAt),
  ],
);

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
    currentRevisionId: uuid('current_revision_id'),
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
    workflowJson: jsonb('workflow_json'),
    n8nWorkflowId: text('n8n_workflow_id'),
    status: revisionStatusEnum('status').notNull().default('draft'),
    automationAssessment: jsonb('automation_assessment'),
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

export const toolRegistry = pgTable(
  'tool_registry',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    toolName: text('tool_name').notNull(),
    n8nNodeType: text('n8n_node_type').notNull(),
    capabilities: jsonb('capabilities').notNull().default([]),
    credentialKey: text('credential_key'),
    description: text('description'),
    configTemplate: jsonb('config_template'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('tool_registry_name_unique').on(table.toolName),
    index('idx_tool_registry_active').on(table.active),
  ],
);

// ============================================================================
// M4 Library Core Tables
// ============================================================================

/**
 * Reusable process library: high-depth processes promoted from ingested
 * sources, snapshotted so they stay usable even if the source is reprocessed.
 */
export const libraryProcesses = pgTable(
  'library_processes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sourceProcessId: uuid('source_process_id')
      .notNull()
      .references(() => processes.id),
    sourceSubmissionId: uuid('source_submission_id')
      .notNull()
      .references(() => submissions.id),
    name: text('name').notNull(),
    summary: text('summary'),
    category: text('category')
      .notNull()
      .references(() => stepCategories.id),
    businessFunction: text('business_function')
      .notNull()
      .references(() => businessFunctions.id),
    goal: text('goal').notNull(),
    expectedOutcome: text('expected_outcome'),
    prerequisites: jsonb('prerequisites'),
    contentSnapshot: jsonb('content_snapshot').notNull(),
    status: libraryProcessStatusEnum('status').notNull().default('candidate'),
    depthScore: numeric('depth_score', { precision: 3, scale: 2 }).notNull(),
    citationVerificationRate: numeric('citation_verification_rate', {
      precision: 3,
      scale: 2,
    }),
    executionEvidence: jsonb('execution_evidence').notNull().default([]),
    timesSuggested: integer('times_suggested').notNull().default(0),
    timesApplied: integer('times_applied').notNull().default(0),
    timesSucceeded: integer('times_succeeded').notNull().default(0),
    reusableWorkflowJson: jsonb('reusable_workflow_json'),
    n8nWorkflowId: text('n8n_workflow_id'),
    embedding: vector('embedding', { dimensions: 1024 }),
    embeddingModel: text('embedding_model'),
    embeddedAt: timestamp('embedded_at', { withTimezone: true }),
    promotedBy: libraryPromotedByEnum('promoted_by').notNull(),
    promotedAt: timestamp('promoted_at', { withTimezone: true }).notNull().defaultNow(),
    curatorNotes: text('curator_notes'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('library_processes_source_process_unique').on(table.sourceProcessId),
    index('idx_library_business_function').on(table.businessFunction),
    index('idx_library_status').on(table.status),
    index('idx_library_embedding').using('hnsw', table.embedding.op('vector_cosine_ops')),
    check('lp_depth_score_range', sql`${table.depthScore} BETWEEN 0.0 AND 1.0`),
  ],
);

/** Suggested library processes for a gap (semantic match results + decisions). */
export const gapLibraryMatches = pgTable(
  'gap_library_matches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gapId: uuid('gap_id')
      .notNull()
      .references(() => gaps.id, { onDelete: 'cascade' }),
    libraryProcessId: uuid('library_process_id')
      .notNull()
      .references(() => libraryProcesses.id),
    similarity: numeric('similarity', { precision: 4, scale: 3 }).notNull(),
    rank: integer('rank').notNull(),
    fitScore: numeric('fit_score', { precision: 3, scale: 2 }),
    fitAssessment: text('fit_assessment'),
    fitVerdict: text('fit_verdict'),
    status: libraryMatchStatusEnum('status').notNull().default('suggested'),
    decidedBy: text('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    appliedPlaybookId: uuid('applied_playbook_id').references(() => executionPlaybooks.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('gap_library_matches_gap_process_unique').on(table.gapId, table.libraryProcessId),
    index('idx_gap_library_matches_gap').on(table.gapId),
    index('idx_gap_library_matches_process').on(table.libraryProcessId),
    index('idx_gap_library_matches_status').on(table.status),
  ],
);

// ============================================================================
// Workflow Process Designer (library process → n8n workflow generation)
// ============================================================================

/**
 * One editable workflow spec per library process. The spec (structured JSON,
 * see lib/workflow-designer/types.ts) compiles into a generation prompt;
 * Claude returns import-ready n8n workflow JSON stored as workflow_artifacts.
 * The compiled prompt is stashed under spec._lastCompiledPrompt at generate
 * time so the artifact can record exactly what produced it.
 */
export const workflowSpecs = pgTable(
  'workflow_specs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    libraryProcessId: uuid('library_process_id')
      .notNull()
      .references(() => libraryProcesses.id),
    spec: jsonb('spec').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text('updated_by'),
  },
  (table) => [
    unique('workflow_specs_library_process_unique').on(table.libraryProcessId),
  ],
);

/**
 * Versioned generated n8n workflow JSON per spec. `validation` holds the
 * local validateWorkflowJson results; `promptUsed` is the exact compiled
 * prompt (reproducibility). Import to n8n is always inactive.
 */
export const workflowArtifacts = pgTable(
  'workflow_artifacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    specId: uuid('spec_id')
      .notNull()
      .references(() => workflowSpecs.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    workflowJson: jsonb('workflow_json').notNull(),
    validation: jsonb('validation'),
    promptUsed: text('prompt_used'),
    n8nWorkflowId: text('n8n_workflow_id'),
    importedAt: timestamp('imported_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('workflow_artifacts_spec_version_unique').on(table.specId, table.version),
    index('idx_workflow_artifacts_spec').on(table.specId),
  ],
);

// ============================================================================
// Knowledge Manager (custom collections over the process library)
// ============================================================================

/** User-created collections for grouping library processes in /knowledge. */
export const knowledgeCollections = pgTable(
  'knowledge_collections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Case-insensitive unique name (functional index on lower(name))
    uniqueIndex('knowledge_collections_name_lower_unique').on(sql`lower(${table.name})`),
  ],
);

/** Membership rows: which library processes belong to which collection. */
export const knowledgeCollectionItems = pgTable(
  'knowledge_collection_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    collectionId: uuid('collection_id')
      .notNull()
      .references(() => knowledgeCollections.id, { onDelete: 'cascade' }),
    libraryProcessId: uuid('library_process_id')
      .notNull()
      .references(() => libraryProcesses.id, { onDelete: 'cascade' }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('knowledge_collection_items_collection_process_unique').on(
      table.collectionId,
      table.libraryProcessId,
    ),
    index('idx_knowledge_collection_items_collection').on(table.collectionId),
    index('idx_knowledge_collection_items_process').on(table.libraryProcessId),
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
    processId: uuid('process_id').references(() => processes.id),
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
    processId: uuid('process_id').references(() => processes.id),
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
// Scheduler / autonomy (M2+M7 — interval self-improvement loop)
// ============================================================================

export const autonomyLevelEnum = pgEnum('autonomy_level', ['manual', 'semi', 'full']);
export const retroStatusEnum = pgEnum('retro_status', ['new', 'acknowledged', 'dismissed']);

/** Key-value system settings: kill switch, defaults, last-run markers. */
export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by'),
});

/** One row per scheduler tick (heartbeat observability + digest source). */
export const schedulerRuns = pgTable(
  'scheduler_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    trigger: text('trigger').notNull().default('n8n_schedule'),
    tasksRun: jsonb('tasks_run'),
    errors: jsonb('errors'),
  },
  (table) => [index('idx_scheduler_runs_started').on(table.startedAt)],
);

/** Autonomy policy: one global row (submissionId NULL) + per-submission overrides. */
export const autonomyPolicies = pgTable(
  'autonomy_policies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id').references(() => submissions.id, {
      onDelete: 'cascade',
    }),
    autonomyLevel: autonomyLevelEnum('autonomy_level').notNull().default('manual'),
    maxAutoIterationCostUsd: numeric('max_auto_iteration_cost_usd', {
      precision: 10,
      scale: 2,
    }).default('50'),
    minBudgetRemainingUsd: numeric('min_budget_remaining_usd', {
      precision: 10,
      scale: 2,
    }).default('25'),
    maxAutoApprovalsPerDay: integer('max_auto_approvals_per_day').notNull().default(10),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('idx_autonomy_policies_submission').on(table.submissionId)],
);

/** Re-observation cadence per execution log (MONITOR runs on intervals). */
export const monitoringSchedules = pgTable(
  'monitoring_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id, { onDelete: 'cascade' }),
    executionLogId: uuid('execution_log_id')
      .notNull()
      .references(() => executionLogs.id, { onDelete: 'cascade' }),
    intervalHours: integer('interval_hours').notNull().default(24),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }).notNull(),
    lastReportId: uuid('last_report_id').references(() => performanceReports.id),
    observationCount: integer('observation_count').notNull().default(0),
    maxObservations: integer('max_observations').notNull().default(10),
    diagnosePolicy: text('diagnose_policy').notNull().default('on_decline_or_final'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('idx_monitoring_schedules_execlog').on(table.executionLogId),
    index('idx_monitoring_schedules_due').on(table.active, table.nextRunAt),
  ],
);

/** Daily pipeline health metrics snapshot (meta self-assessment). */
export const pipelineHealthSnapshots = pgTable(
  'pipeline_health_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
    metrics: jsonb('metrics').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_health_snapshots_period').on(table.periodEnd)],
);

/** Weekly LLM pipeline retrospective — suggestions surfaced, never auto-applied. */
export const pipelineRetrospectives = pgTable('pipeline_retrospectives', {
  id: uuid('id').primaryKey().defaultRandom(),
  periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
  periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
  summary: text('summary'),
  suggestions: jsonb('suggestions'),
  modelMetadata: jsonb('model_metadata'),
  status: retroStatusEnum('status').notNull().default('new'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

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
export type Process = typeof processes.$inferSelect;
export type ProcessInsert = typeof processes.$inferInsert;
export type ProcessStep = typeof processSteps.$inferSelect;
export type ProcessStepInsert = typeof processSteps.$inferInsert;
export type Technique = typeof techniques.$inferSelect;
export type TechniqueInsert = typeof techniques.$inferInsert;
export type DecisionFramework = typeof decisionFrameworks.$inferSelect;
export type DecisionFrameworkInsert = typeof decisionFrameworks.$inferInsert;
export type CommonMistake = typeof commonMistakes.$inferSelect;
export type CommonMistakeInsert = typeof commonMistakes.$inferInsert;
export type ProcessTool = typeof processTools.$inferSelect;
export type ProcessToolInsert = typeof processTools.$inferInsert;
export type ProcessMetric = typeof processMetrics.$inferSelect;
export type ProcessMetricInsert = typeof processMetrics.$inferInsert;
export type ProcessAssumption = typeof processAssumptions.$inferSelect;
export type ProcessAssumptionInsert = typeof processAssumptions.$inferInsert;
export type ProcessingLimit = typeof processingLimits.$inferSelect;
export type ProcessingLimitInsert = typeof processingLimits.$inferInsert;
// Phase 03 RESEARCH types
export type ResearchDossier = typeof researchDossiers.$inferSelect;
export type ResearchDossierInsert = typeof researchDossiers.$inferInsert;
export type ResearchSource = typeof researchSources.$inferSelect;
export type ResearchSourceInsert = typeof researchSources.$inferInsert;
export type SourceConflict = typeof sourceConflicts.$inferSelect;
export type SourceConflictInsert = typeof sourceConflicts.$inferInsert;
// Phase 04 SYNTHESIZE types
export type PlaybookExperiment = typeof playbookExperiments.$inferSelect;
export type PlaybookExperimentInsert = typeof playbookExperiments.$inferInsert;
export type ExecutionPlaybook = typeof executionPlaybooks.$inferSelect;
export type ExecutionPlaybookInsert = typeof executionPlaybooks.$inferInsert;
export type PlaybookStep = typeof playbookSteps.$inferSelect;
export type PlaybookStepInsert = typeof playbookSteps.$inferInsert;
// Phase 05 EXECUTE types
export type BudgetAuthorization = typeof budgetAuthorizations.$inferSelect;
export type BudgetAuthorizationInsert = typeof budgetAuthorizations.$inferInsert;
export type ExecutionLog = typeof executionLogs.$inferSelect;
export type ExecutionLogInsert = typeof executionLogs.$inferInsert;
export type ExecutionAction = typeof executionActions.$inferSelect;
export type ExecutionActionInsert = typeof executionActions.$inferInsert;
// Phase 06 MONITOR types
export type PerformanceReport = typeof performanceReports.$inferSelect;
export type PerformanceReportInsert = typeof performanceReports.$inferInsert;
export type PerformanceMetric = typeof performanceMetrics.$inferSelect;
export type PerformanceMetricInsert = typeof performanceMetrics.$inferInsert;
export type QualitativeSignal = typeof qualitativeSignals.$inferSelect;
export type QualitativeSignalInsert = typeof qualitativeSignals.$inferInsert;
export type SlowBurnIndicator = typeof slowBurnIndicators.$inferSelect;
export type SlowBurnIndicatorInsert = typeof slowBurnIndicators.$inferInsert;
// Phase 07 DIAGNOSE types
export type DiagnosisReport = typeof diagnosisReports.$inferSelect;
export type DiagnosisReportInsert = typeof diagnosisReports.$inferInsert;
export type Hypothesis = typeof hypotheses.$inferSelect;
export type HypothesisInsert = typeof hypotheses.$inferInsert;
export type ChangeRequest = typeof changeRequests.$inferSelect;
export type ChangeRequestInsert = typeof changeRequests.$inferInsert;
export type GapAddendum = typeof gapAddendums.$inferSelect;
export type GapAddendumInsert = typeof gapAddendums.$inferInsert;
// Phase 08 ITERATE types
export type IdeaIteration = typeof ideaIterations.$inferSelect;
export type IdeaIterationInsert = typeof ideaIterations.$inferInsert;
export type ApprovalGate = typeof approvalGates.$inferSelect;
export type ApprovalGateInsert = typeof approvalGates.$inferInsert;
// Scheduler / autonomy types (M2+M7)
export type SystemSetting = typeof systemSettings.$inferSelect;
export type SchedulerRun = typeof schedulerRuns.$inferSelect;
export type SchedulerRunInsert = typeof schedulerRuns.$inferInsert;
export type AutonomyPolicy = typeof autonomyPolicies.$inferSelect;
export type AutonomyPolicyInsert = typeof autonomyPolicies.$inferInsert;
export type MonitoringSchedule = typeof monitoringSchedules.$inferSelect;
export type MonitoringScheduleInsert = typeof monitoringSchedules.$inferInsert;
export type PipelineHealthSnapshot = typeof pipelineHealthSnapshots.$inferSelect;
export type PipelineRetrospective = typeof pipelineRetrospectives.$inferSelect;
// M4 Library core types
export type BusinessFunction = typeof businessFunctions.$inferSelect;
export type BusinessFunctionInsert = typeof businessFunctions.$inferInsert;
export type LibraryProcess = typeof libraryProcesses.$inferSelect;
export type LibraryProcessInsert = typeof libraryProcesses.$inferInsert;
export type GapLibraryMatch = typeof gapLibraryMatches.$inferSelect;
export type GapLibraryMatchInsert = typeof gapLibraryMatches.$inferInsert;
// Workflow Process Designer types ("Row" suffix avoids clashing with the
// domain WorkflowSpec type in lib/workflow-designer/types.ts)
export type WorkflowSpecRow = typeof workflowSpecs.$inferSelect;
export type WorkflowSpecRowInsert = typeof workflowSpecs.$inferInsert;
export type WorkflowArtifactRow = typeof workflowArtifacts.$inferSelect;
export type WorkflowArtifactRowInsert = typeof workflowArtifacts.$inferInsert;
// Knowledge Manager types
export type KnowledgeCollection = typeof knowledgeCollections.$inferSelect;
export type KnowledgeCollectionInsert = typeof knowledgeCollections.$inferInsert;
export type KnowledgeCollectionItem = typeof knowledgeCollectionItems.$inferSelect;
export type KnowledgeCollectionItemInsert = typeof knowledgeCollectionItems.$inferInsert;
