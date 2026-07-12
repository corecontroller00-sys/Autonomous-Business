import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  submissionStatusEnum,
  timeSensitivityEnum,
  riskLevelEnum,
  sourceTypeEnum,
  pipelineStageEnum,
  analyzeStatusEnum,
  gapResearchabilityEnum,
  gapStatusEnum,
  gapAddedByEnum,
  submissions,
  ideaModels,
  gapReports,
  gaps,
  gapDependencies,
} from '../schema';

describe('Drizzle schema smoke tests', () => {
  it('submission_status enum has all required values', () => {
    const values = submissionStatusEnum.enumValues;
    expect(values).toContain('pending_validation');
    expect(values).toContain('queued');
    expect(values).toContain('processing');
    expect(values).toContain('ingested');
    expect(values).toContain('pending_review');
    expect(values).toContain('approved');
    expect(values).toContain('rejected');
    expect(values).toContain('unprocessable');
    expect(values).toContain('failed');
    expect(values).toHaveLength(18);
  });

  it('pipeline_stage enum has all 9 stages', () => {
    const values = pipelineStageEnum.enumValues;
    expect(values).toEqual([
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
  });

  it('source_type enum includes youtube_video', () => {
    expect(sourceTypeEnum.enumValues).toContain('youtube_video');
  });

  it('risk_level enum has high, medium, low', () => {
    expect(riskLevelEnum.enumValues).toEqual(['high', 'medium', 'low']);
  });

  it('time_sensitivity enum has all values', () => {
    expect(timeSensitivityEnum.enumValues).toEqual([
      'evergreen',
      'trending',
      'time_boxed',
      'unknown',
    ]);
  });

  it('submissions table has required columns', () => {
    const cols = Object.keys(submissions);
    expect(cols).toContain('id');
    expect(cols).toContain('url');
    expect(cols).toContain('source');
    expect(cols).toContain('status');
    expect(cols).toContain('retryCount');
  });

  it('idea_models table has classification_confidence column', () => {
    const cols = Object.keys(ideaModels);
    expect(cols).toContain('classificationConfidence');
    expect(cols).toContain('businessModelType');
    expect(cols).toContain('totalIdeasInSource');
  });

  it('zod schema validation works for classification confidence bounds', () => {
    const confidenceSchema = z.number().min(0).max(1);
    expect(confidenceSchema.safeParse(0.85).success).toBe(true);
    expect(confidenceSchema.safeParse(1.5).success).toBe(false);
    expect(confidenceSchema.safeParse(-0.1).success).toBe(false);
  });

  // Phase 02 ANALYZE schema tests
  it('analyze_status enum has all required values', () => {
    const values = analyzeStatusEnum.enumValues;
    expect(values).toEqual(['pending', 'queued', 'processing', 'completed', 'failed']);
  });

  it('gap_researchability enum has all required values', () => {
    const values = gapResearchabilityEnum.enumValues;
    expect(values).toEqual(['high', 'medium', 'low', 'experiment_only']);
  });

  it('gap_status enum has all required values', () => {
    const values = gapStatusEnum.enumValues;
    expect(values).toEqual([
      'open',
      'researched',
      'partially_researched',
      'resolved',
      'unresolvable',
      'requires_experimentation',
      'resolved_by_library',
    ]);
  });

  it('gap_added_by enum has agent_2, agent_7, and importer', () => {
    expect(gapAddedByEnum.enumValues).toEqual(['agent_2', 'agent_7', 'importer']);
  });

  it('idea_models table has Phase 02 analyze columns', () => {
    const cols = Object.keys(ideaModels);
    expect(cols).toContain('pipelineStage');
    expect(cols).toContain('analyzeStatus');
    expect(cols).toContain('analyzeStartedAt');
    expect(cols).toContain('analyzeWorkerId');
    expect(cols).toContain('analyzeCompletedAt');
    expect(cols).toContain('analyzeRetryCount');
    expect(cols).toContain('analyzeStatusReason');
  });

  it('gap_reports table has required columns', () => {
    const cols = Object.keys(gapReports);
    expect(cols).toContain('id');
    expect(cols).toContain('ideaModelId');
    expect(cols).toContain('frameworkVariant');
    expect(cols).toContain('completenessScore');
    expect(cols).toContain('iteration');
    expect(cols).toContain('analysisNotes');
  });

  it('gaps table has required columns', () => {
    const cols = Object.keys(gaps);
    expect(cols).toContain('id');
    expect(cols).toContain('gapReportId');
    expect(cols).toContain('stage');
    expect(cols).toContain('description');
    expect(cols).toContain('severity');
    expect(cols).toContain('researchability');
    expect(cols).toContain('status');
    expect(cols).toContain('addedBy');
  });

  it('gap_dependencies table has required columns', () => {
    const cols = Object.keys(gapDependencies);
    expect(cols).toContain('id');
    expect(cols).toContain('gapId');
    expect(cols).toContain('dependsOnGapId');
  });
});
