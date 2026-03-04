import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  submissionStatusEnum,
  timeSensitivityEnum,
  riskLevelEnum,
  sourceTypeEnum,
  pipelineStageEnum,
  submissions,
  ideaModels,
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
    expect(values).toHaveLength(9);
  });

  it('pipeline_stage enum has all 8 stages', () => {
    const values = pipelineStageEnum.enumValues;
    expect(values).toEqual([
      'ingest',
      'analyze',
      'research',
      'synthesize',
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
});
