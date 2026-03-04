import { describe, it, expect, beforeEach } from 'vitest';
import { buildAnalyzePrompt, clearTemplateCache } from '../analyze';
import { getFrameworkVariant } from '@/lib/frameworks/variants';
import type { IdeaModel, ClaimedProcessStep, ClaimedMetric, ToolMentioned, Assumption, CategoryTag } from '@/lib/db/schema';

// Minimal fixtures
const fakeIdeaModel: IdeaModel = {
  id: '00000000-0000-0000-0000-000000000001',
  submissionId: '00000000-0000-0000-0000-000000000002',
  ideaNumber: 1,
  totalIdeasInSource: 1,
  sourceUrl: 'https://youtube.com/watch?v=test',
  sourceCreator: 'TestChannel',
  sourcePublishedDate: '2026-01-01',
  ingestedAt: new Date(),
  videoId: 'test123',
  sourceType: 'youtube_video',
  businessModelType: 'saas',
  classificationConfidence: '0.85',
  summary: 'Build a SaaS tool for tracking fitness goals with AI-powered recommendations.',
  timeSensitivity: 'evergreen',
  marketWindowDeadline: null,
  createdAt: new Date(),
  pipelineStage: 'analyze',
  analyzeStatus: 'processing',
  analyzeStartedAt: null,
  analyzeWorkerId: null,
  analyzeCompletedAt: null,
  analyzeRetryCount: 0,
  analyzeStatusReason: null,
};

const fakeSteps: ClaimedProcessStep[] = [
  {
    id: '00000000-0000-0000-0000-000000000010',
    ideaModelId: fakeIdeaModel.id,
    stepNumber: 1,
    description: 'Set up a Next.js project with authentication',
    category: 'infrastructure',
    citationTimestampStart: '02:15',
    citationTimestampEnd: '02:45',
    citationQuote: 'First thing you need to do is set up your project with Next.js',
    confidence: '0.90',
  },
];

const fakeMetrics: ClaimedMetric[] = [
  {
    id: '00000000-0000-0000-0000-000000000020',
    ideaModelId: fakeIdeaModel.id,
    metricName: 'mrr_target',
    value: '$10,000/month',
    citation: 'You can easily hit ten thousand a month',
    verified: false,
  },
];

const fakeTools: ToolMentioned[] = [
  {
    id: '00000000-0000-0000-0000-000000000030',
    ideaModelId: fakeIdeaModel.id,
    toolName: 'Next.js',
  },
  {
    id: '00000000-0000-0000-0000-000000000031',
    ideaModelId: fakeIdeaModel.id,
    toolName: 'Stripe',
  },
];

const fakeAssumptions: Assumption[] = [
  {
    id: '00000000-0000-0000-0000-000000000040',
    ideaModelId: fakeIdeaModel.id,
    statement: 'Assumes users will pay $49/month for fitness tracking',
    riskLevel: 'high',
    yourContext: 'Many free alternatives exist (MyFitnessPal, etc.)',
  },
];

const fakeTags: CategoryTag[] = [
  { id: '00000000-0000-0000-0000-000000000050', ideaModelId: fakeIdeaModel.id, tag: 'saas' },
  { id: '00000000-0000-0000-0000-000000000051', ideaModelId: fakeIdeaModel.id, tag: 'fitness' },
];

describe('buildAnalyzePrompt', () => {
  beforeEach(() => {
    clearTemplateCache();
  });

  it('returns a string containing the idea model summary', () => {
    const result = buildAnalyzePrompt({
      ideaModel: fakeIdeaModel,
      claimedSteps: fakeSteps,
      claimedMetrics: fakeMetrics,
      tools: fakeTools,
      assumptions: fakeAssumptions,
      tags: fakeTags,
      frameworkVariant: getFrameworkVariant('saas'),
    });

    expect(result).toContain(fakeIdeaModel.summary);
  });

  it('replaces all template variables — no {{...}} remain', () => {
    const result = buildAnalyzePrompt({
      ideaModel: fakeIdeaModel,
      claimedSteps: fakeSteps,
      claimedMetrics: fakeMetrics,
      tools: fakeTools,
      assumptions: fakeAssumptions,
      tags: fakeTags,
      frameworkVariant: getFrameworkVariant('saas'),
    });

    expect(result).not.toMatch(/\{\{[a-z_]+\}\}/);
  });

  it('includes framework stage names for the selected variant', () => {
    const result = buildAnalyzePrompt({
      ideaModel: fakeIdeaModel,
      claimedSteps: fakeSteps,
      claimedMetrics: fakeMetrics,
      tools: fakeTools,
      assumptions: fakeAssumptions,
      tags: fakeTags,
      frameworkVariant: getFrameworkVariant('saas'),
    });

    expect(result).toContain('Onboarding & Activation');
    expect(result).toContain('Churn Analysis & Retention');
    expect(result).toContain('Expansion Revenue');
  });

  it('includes business model type and framework variant', () => {
    const result = buildAnalyzePrompt({
      ideaModel: fakeIdeaModel,
      claimedSteps: fakeSteps,
      claimedMetrics: fakeMetrics,
      tools: fakeTools,
      assumptions: fakeAssumptions,
      tags: fakeTags,
      frameworkVariant: getFrameworkVariant('saas'),
    });

    expect(result).toContain('**Business Model Type:** saas');
    expect(result).toContain('**Framework Variant:** saas');
  });

  it('formats claimed steps with step numbers and categories', () => {
    const result = buildAnalyzePrompt({
      ideaModel: fakeIdeaModel,
      claimedSteps: fakeSteps,
      claimedMetrics: fakeMetrics,
      tools: fakeTools,
      assumptions: fakeAssumptions,
      tags: fakeTags,
      frameworkVariant: getFrameworkVariant('saas'),
    });

    expect(result).toContain('1. [infrastructure] Set up a Next.js project');
  });

  it('formats metrics with name and value', () => {
    const result = buildAnalyzePrompt({
      ideaModel: fakeIdeaModel,
      claimedSteps: fakeSteps,
      claimedMetrics: fakeMetrics,
      tools: fakeTools,
      assumptions: fakeAssumptions,
      tags: fakeTags,
      frameworkVariant: getFrameworkVariant('saas'),
    });

    expect(result).toContain('**mrr_target**: $10,000/month');
  });

  it('includes tools as comma-separated list', () => {
    const result = buildAnalyzePrompt({
      ideaModel: fakeIdeaModel,
      claimedSteps: fakeSteps,
      claimedMetrics: fakeMetrics,
      tools: fakeTools,
      assumptions: fakeAssumptions,
      tags: fakeTags,
      frameworkVariant: getFrameworkVariant('saas'),
    });

    expect(result).toContain('Next.js, Stripe');
  });

  it('includes assumptions with risk level', () => {
    const result = buildAnalyzePrompt({
      ideaModel: fakeIdeaModel,
      claimedSteps: fakeSteps,
      claimedMetrics: fakeMetrics,
      tools: fakeTools,
      assumptions: fakeAssumptions,
      tags: fakeTags,
      frameworkVariant: getFrameworkVariant('saas'),
    });

    expect(result).toContain('[HIGH] Assumes users will pay');
  });

  it('handles empty arrays gracefully', () => {
    const result = buildAnalyzePrompt({
      ideaModel: fakeIdeaModel,
      claimedSteps: [],
      claimedMetrics: [],
      tools: [],
      assumptions: [],
      tags: [],
      frameworkVariant: getFrameworkVariant('default'),
    });

    expect(result).toContain('No process steps were extracted');
    expect(result).toContain('No metrics were extracted');
    expect(result).toContain('No specific tools were mentioned');
    expect(result).toContain('No assumptions were flagged');
    expect(result).toContain('No tags assigned');
  });

  it('works with different framework variants', () => {
    const contentResult = buildAnalyzePrompt({
      ideaModel: { ...fakeIdeaModel, businessModelType: 'content_creator' },
      claimedSteps: fakeSteps,
      claimedMetrics: fakeMetrics,
      tools: fakeTools,
      assumptions: fakeAssumptions,
      tags: fakeTags,
      frameworkVariant: getFrameworkVariant('content'),
    });

    expect(contentResult).toContain('Audience Building');
    expect(contentResult).toContain('Monetization Diversity');
    expect(contentResult).not.toContain('Onboarding & Activation');
  });
});
