import { describe, it, expect, vi } from 'vitest';

// The builder modules import the db connection for their thin DB wrappers;
// mock it so these pure-formatting tests never touch Postgres.
vi.mock('@/lib/db/connection', () => ({ db: {} }));

import { formatAnalyzePrompt, type AnalyzePromptData } from '../analyze';
import {
  formatResearchPrompt,
  RESEARCH_GAP_CAP,
  type ResearchGapData,
  type ResearchPromptData,
} from '../research';
import { formatSynthesizePrompt, type SynthesizePromptData } from '../synthesize';
import { formatExecutePrompt, type ExecutePromptData } from '../execute';
import { formatMonitorPrompt, type MonitorPromptData } from '../monitor';
import { formatDiagnosePrompt, type DiagnosePromptData } from '../diagnose';
import {
  formatPlanRevisionPrompt,
  type PlanRevisionPromptData,
} from '../plan-revision';
import { buildPromptForPhase } from '../index';

// ---------------------------------------------------------------------------
// ANALYZE
// ---------------------------------------------------------------------------

function makeAnalyzeData(overrides?: Partial<AnalyzePromptData>): AnalyzePromptData {
  return {
    name: 'Cold Email Outreach System',
    category: 'marketing',
    goal: 'Book 10 sales calls per week',
    depth_score: '0.85',
    expected_outcome: '10 booked calls/week',
    prerequisites: ['Email domain', 'Lead list'],
    steps: [
      {
        step_number: 1,
        title: 'Warm up domain',
        instruction: 'Send 10 emails/day for 2 weeks',
        tips: ['Use a warmup tool'],
        gotchas: ['Skipping warmup tanks deliverability'],
        expected_duration: '2 weeks',
        confidence: '0.90',
      },
    ],
    techniques: [
      {
        name: 'Spintax',
        description: 'Randomize email copy',
        implementation: 'Use {a|b} syntax',
        when_to_use: 'High volume sends',
      },
    ],
    decision_frameworks: [
      {
        name: 'Tool selection',
        description: 'Pick a sending tool',
        options: ['Instantly', 'Smartlead'],
        recommendation: 'Instantly',
      },
    ],
    common_mistakes: [
      { mistake: 'Buying stale lists', consequence: 'High bounce rate', fix: 'Verify emails' },
    ],
    tools: [
      {
        tool_name: 'Instantly',
        purpose: 'Email sending',
        is_required: true,
        alternatives: ['Smartlead'],
      },
    ],
    metrics: [
      { metric_name: 'reply_rate', value: '5%', citation: 'I get five percent replies', verified: false },
    ],
    assumptions: [
      { statement: 'Leads respond to cold email', risk_level: 'high', your_context: 'B2B only' },
    ],
    ...overrides,
  };
}

describe('formatAnalyzePrompt', () => {
  it('includes process header fields and section content', () => {
    const result = formatAnalyzePrompt(makeAnalyzeData());
    expect(result).toContain('## Process: Cold Email Outreach System');
    expect(result).toContain('**Category:** marketing');
    expect(result).toContain('**Goal:** Book 10 sales calls per week');
    expect(result).toContain('**Depth Score:** 0.85');
    expect(result).toContain('**Prerequisites:** Email domain, Lead list');
    expect(result).toContain('1. **Warm up domain** — Send 10 emails/day for 2 weeks');
    expect(result).toContain('[confidence: 0.90]');
    expect(result).toContain('- **Spintax**: Randomize email copy');
    expect(result).toContain('- **Instantly**: Email sending [Required] Alternatives: Smartlead');
    expect(result).toContain('- **reply_rate**: 5%');
    expect(result).toContain('- [HIGH] Leads respond to cold email — Context: B2B only');
  });

  it('includes the severity rubric and the JSON output contract', () => {
    const result = formatAnalyzePrompt(makeAnalyzeData());
    expect(result).toContain('## Gap Severity Scoring Rubric');
    expect(result).toContain('| 5 | Blocking | Cannot proceed without resolving |');
    expect(result).toContain('Return ONLY a JSON object (no markdown fences):');
    expect(result).toContain('"completeness_score"');
    expect(result).toContain('"researchability": "high"');
  });

  it('handles empty child collections gracefully', () => {
    const result = formatAnalyzePrompt(
      makeAnalyzeData({
        steps: [],
        techniques: [],
        decision_frameworks: [],
        common_mistakes: [],
        tools: [],
        metrics: [],
        assumptions: [],
        prerequisites: null,
        expected_outcome: null,
      }),
    );
    expect(result).toContain('No process steps were extracted from the source.');
    expect(result).toContain('No specific techniques mentioned.');
    expect(result).toContain('No decision frameworks provided.');
    expect(result).toContain('No common mistakes identified.');
    expect(result).toContain('No specific tools were mentioned.');
    expect(result).toContain('No metrics were extracted from the source.');
    expect(result).toContain('No assumptions were flagged during extraction.');
    expect(result).toContain('**Prerequisites:** None specified');
    expect(result).toContain('**Expected Outcome:** Not specified');
  });
});

// ---------------------------------------------------------------------------
// RESEARCH
// ---------------------------------------------------------------------------

function makeGap(i: number): ResearchGapData {
  return {
    id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
    stage: `stage_${i}`,
    description: `Gap description ${i}`,
    severity: 5,
    researchability: 'high',
  };
}

function makeResearchData(gapCount: number): ResearchPromptData {
  return {
    url: 'https://youtube.com/watch?v=test',
    gaps: Array.from({ length: gapCount }, (_, i) => makeGap(i + 1)),
  };
}

describe('formatResearchPrompt', () => {
  it('lists gaps with ids, severity, and researchability', () => {
    const result = formatResearchPrompt(makeResearchData(3));
    expect(result).toContain('## Source URL\nhttps://youtube.com/watch?v=test');
    expect(result).toContain('(3 gaps, prioritized by severity)');
    expect(result).toContain(
      '1. [Gap ID: 00000000-0000-0000-0000-000000000001] Stage: stage_1 | Severity: 5/5 | Researchability: high',
    );
    expect(result).toContain('Description: Gap description 3');
  });

  it('includes the strict JSON output contract', () => {
    const result = formatResearchPrompt(makeResearchData(1));
    expect(result).toContain('## CRITICAL: Output Format');
    expect(result).toContain('Return ONLY valid JSON, no markdown fences, no extra text:');
    expect(result).toContain('"dossiers"');
    expect(result).toContain('"credibility_breakdown"');
    expect(result).toContain('"overall_coverage": "full|partial|minimal|none"');
    expect(result).toContain('IMPORTANT: Keep excerpts and notes SHORT. Return ONLY the JSON object.');
  });

  it(`enforces the gap cap of ${RESEARCH_GAP_CAP}`, () => {
    expect(RESEARCH_GAP_CAP).toBe(15);
    const result = formatResearchPrompt(makeResearchData(25));
    expect(result).toContain(`(${RESEARCH_GAP_CAP} gaps, prioritized by severity)`);
    // Gap 15 present, gap 16 excluded
    expect(result).toContain('[Gap ID: 00000000-0000-0000-0000-000000000015]');
    expect(result).not.toContain('[Gap ID: 00000000-0000-0000-0000-000000000016]');
  });

  it('throws when there are no researchable gaps', () => {
    expect(() => formatResearchPrompt(makeResearchData(0))).toThrow(
      'No researchable gaps found',
    );
  });
});

// ---------------------------------------------------------------------------
// SYNTHESIZE
// ---------------------------------------------------------------------------

function makeSynthesizeData(): SynthesizePromptData {
  return {
    url: 'https://youtube.com/watch?v=test',
    processes: [
      {
        name: 'Cold Email Outreach System',
        category: 'marketing',
        goal: 'Book calls',
        depth_score: '0.85',
        steps: [{ title: 'Warm up domain', instruction: 'Send 10/day' }],
        tools: [{ tool_name: 'Instantly', purpose: 'Sending', is_required: true }],
        gaps: [
          { stage: 'setup', description: 'No pricing data', severity: 4, status: 'researched' },
        ],
      },
    ],
    research: [
      {
        gap_id: '00000000-0000-0000-0000-000000000099',
        synthesis_notes: 'Pricing averages $97/mo',
        overall_coverage: 'partial',
      },
    ],
  };
}

describe('formatSynthesizePrompt', () => {
  it('formats processes with steps, tools, and gaps', () => {
    const result = formatSynthesizePrompt(makeSynthesizeData());
    expect(result).toContain('## Extracted Processes');
    expect(result).toContain('### Process 1: Cold Email Outreach System');
    expect(result).toContain('Category: marketing | Goal: Book calls | Depth: 0.85');
    expect(result).toContain('  1. Warm up domain: Send 10/day');
    expect(result).toContain('  - Instantly (Sending) [Required]');
    expect(result).toContain('  - [4/5] setup: No pricing data (researched)');
    expect(result).toContain(
      '- Gap 00000000-0000-0000-0000-000000000099: Coverage=partial | Notes: Pricing averages $97/mo',
    );
  });

  it('includes the origin tagging contract on every prompt', () => {
    const result = formatSynthesizePrompt(makeSynthesizeData());
    expect(result).toContain(
      'Tag EVERY playbook step with an origin object: {"type": "source_video"|"library"|"research"|"synthesized", "library_process_id": "<uuid of the library process it came from, or null>"}',
    );
    expect(result).toContain(
      '"origin": {"type": "source_video|library|research|synthesized", "library_process_id": null}',
    );
  });

  it('omits the library section when no matches are accepted', () => {
    const result = formatSynthesizePrompt(makeSynthesizeData());
    expect(result).not.toContain('## PROVEN LIBRARY PROCESSES');
  });

  it('renders accepted library matches with id, gap, and truncated steps', () => {
    const result = formatSynthesizePrompt({
      ...makeSynthesizeData(),
      library_matches: [
        {
          library_process_id: '00000000-0000-0000-0000-0000000000aa',
          name: 'Cold Email Warmup Playbook',
          goal: 'Warm domains safely',
          business_function: 'customer_acquisition',
          gap_description: 'No pricing data',
          steps: [
            { step_number: 1, title: 'Buy domain', instruction: 'x'.repeat(500) },
          ],
        },
      ],
    });
    expect(result).toContain(
      '## PROVEN LIBRARY PROCESSES (fill the matching gaps with these — do NOT re-research them)',
    );
    expect(result).toContain('### Library Process: Cold Email Warmup Playbook');
    expect(result).toContain('library_process_id: 00000000-0000-0000-0000-0000000000aa');
    expect(result).toContain('Fills gap: No pricing data');
    // instruction truncated to 300 chars
    expect(result).toContain(`  1. Buy domain: ${'x'.repeat(300)}`);
    expect(result).not.toContain('x'.repeat(301));
  });

  it('uses the fixed data_handling enum in the JSON contract', () => {
    const result = formatSynthesizePrompt(makeSynthesizeData());
    expect(result).toContain('"data_handling": "none|public_only|pii_involved"');
    expect(result).not.toContain('anonymize');
    expect(result).toContain('Return ONLY a JSON object (no markdown fences):');
    expect(result).toContain('"abandon_criteria"');
    expect(result).toContain('"mvt"');
  });

  it('handles empty processes and research', () => {
    const result = formatSynthesizePrompt({ url: '', processes: [], research: [] });
    expect(result).toContain('No processes available.');
    expect(result).toContain('No research data available.');
    expect(result).toContain('## Source URL\nunknown');
  });
});

// ---------------------------------------------------------------------------
// EXECUTE
// ---------------------------------------------------------------------------

function makeExecuteData(overrides?: Partial<ExecutePromptData>): ExecutePromptData {
  return {
    execution_log_id: '00000000-0000-0000-0000-0000000000e1',
    playbook_id: '00000000-0000-0000-0000-0000000000b1',
    budget_cap_usd: '150.00',
    time_budget_days: 7,
    steps: [
      {
        id: '00000000-0000-0000-0000-0000000000a1',
        step_number: 1,
        action: 'Build landing page',
        tools_required: ['carrd'],
        automation_tier: 'semi',
        success_criteria: 'Page live',
        estimated_cost_usd: '19.00',
        fallback: 'Use Notion page',
        dependencies: [],
        data_handling: 'none',
      },
    ],
    ...overrides,
  };
}

describe('formatExecutePrompt', () => {
  it('includes execution context and step IDs', () => {
    const result = formatExecutePrompt(makeExecuteData());
    expect(result).toContain('- Execution Log ID: 00000000-0000-0000-0000-0000000000e1');
    expect(result).toContain('- Budget Cap: $150.00');
    expect(result).toContain('- Time Budget: 7 days');
    expect(result).toContain(
      '1. [Step ID: 00000000-0000-0000-0000-0000000000a1] **Build landing page**',
    );
    expect(result).toContain('   Success Criteria: Page live');
    expect(result).toContain('   Data Handling: none');
  });

  it('includes the strict JSON contract with step_id echo instruction', () => {
    const result = formatExecutePrompt(makeExecuteData());
    expect(result).toContain('## CRITICAL: Output Format');
    expect(result).toContain('Return ONLY valid JSON, no markdown fences, no extra text:');
    expect(result).toContain('"step_id": "<EXACT step ID UUID from above>"');
    expect(result).toContain('"total_spend_usd": 0');
    expect(result).toContain(
      'IMPORTANT: Use the EXACT Step ID UUIDs shown in brackets above for each step_id field.',
    );
  });

  it('defaults budget/time and handles no steps', () => {
    const result = formatExecutePrompt(
      makeExecuteData({ budget_cap_usd: null, time_budget_days: null, steps: [] }),
    );
    expect(result).toContain('- Budget Cap: $200');
    expect(result).toContain('- Time Budget: 14 days');
    expect(result).toContain('No steps defined.');
  });
});

// ---------------------------------------------------------------------------
// MONITOR
// ---------------------------------------------------------------------------

function makeMonitorData(): MonitorPromptData {
  return {
    execution_log_id: '00000000-0000-0000-0000-0000000000e1',
    playbook_id: '00000000-0000-0000-0000-0000000000b1',
    total_spend_usd: '42.50',
    status: 'completed',
    actions: [
      {
        action_taken: 'Published landing page',
        result: 'success',
        cost_usd: '19.00',
        artifacts: ['https://example.carrd.co'],
      },
    ],
  };
}

describe('formatMonitorPrompt', () => {
  it('includes execution context and actions', () => {
    const result = formatMonitorPrompt(makeMonitorData());
    expect(result).toContain('- Total Spend: $42.50');
    expect(result).toContain('- Execution Status: completed');
    expect(result).toContain('1. Action: Published landing page');
    expect(result).toContain('   Result: success');
    expect(result).toContain('   Artifacts: ["https://example.carrd.co"]');
  });

  it('includes classification values and the JSON contract', () => {
    const result = formatMonitorPrompt(makeMonitorData());
    expect(result).toContain('"not_enough_data": Cannot make a determination yet');
    expect(result).toContain('Return ONLY a JSON object (no markdown fences):');
    expect(result).toContain('"classification": "not_enough_data|not_working|ambiguous|working"');
    expect(result).toContain('"data_completeness": "full|partial|minimal"');
    expect(result).toContain('"slow_burn_indicators"');
  });

  it('handles no actions and missing spend/status', () => {
    const result = formatMonitorPrompt({
      execution_log_id: 'e',
      playbook_id: 'p',
      total_spend_usd: null,
      status: null,
      actions: [],
    });
    expect(result).toContain('No actions recorded.');
    expect(result).toContain('- Total Spend: $0');
    expect(result).toContain('- Execution Status: unknown');
  });
});

// ---------------------------------------------------------------------------
// DIAGNOSE
// ---------------------------------------------------------------------------

function makeDiagnoseData(): DiagnosePromptData {
  return {
    performance_report_id: '00000000-0000-0000-0000-0000000000f1',
    execution_log_id: '00000000-0000-0000-0000-0000000000e1',
    classification: 'ambiguous',
    data_completeness: 'partial',
    metrics: [
      {
        metric_name: 'conversion_rate',
        value: '2.5',
        expected_value: '5',
        unit: 'percent',
        statistically_significant: false,
      },
    ],
    signals: [
      {
        source: 'email_reply',
        content: 'Too expensive for me',
        sentiment: 'negative',
        objection_type: 'price',
      },
    ],
    indicators: [
      {
        indicator_name: 'weekly_signups',
        current_value: '5',
        previous_value: '3',
        trend: 'up',
      },
    ],
  };
}

describe('formatDiagnosePrompt', () => {
  it('includes report context, metrics, signals, and indicators', () => {
    const result = formatDiagnosePrompt(makeDiagnoseData());
    expect(result).toContain('- Performance Report ID: 00000000-0000-0000-0000-0000000000f1');
    expect(result).toContain('- Current Classification: ambiguous');
    expect(result).toContain('- Data Completeness: partial');
    expect(result).toContain('- conversion_rate: 2.5 (expected: 5) percent [Not Significant]');
    expect(result).toContain('- [negative] email_reply: Too expensive for me (Objection: price)');
    expect(result).toContain('- weekly_signups: 3 -> 5 (Trend: up)');
  });

  it('includes recommendation options and the JSON contract', () => {
    const result = formatDiagnosePrompt(makeDiagnoseData());
    expect(result).toContain('"tweak": Minor adjustments');
    expect(result).toContain('"abandon": The idea is not viable — cut losses');
    expect(result).toContain('Return ONLY a JSON object (no markdown fences):');
    expect(result).toContain('"recommendation": "tweak|pivot|research|abandon"');
    expect(result).toContain('"change_request"');
    expect(result).toContain('"hypotheses"');
  });

  it('handles empty data sections', () => {
    const result = formatDiagnosePrompt({
      performance_report_id: 'f',
      execution_log_id: 'e',
      classification: null,
      data_completeness: null,
      metrics: [],
      signals: [],
      indicators: [],
    });
    expect(result).toContain('No metrics available.');
    expect(result).toContain('No qualitative signals.');
    expect(result).toContain('No slow burn indicators.');
    expect(result).toContain('- Current Classification: unknown');
  });
});

// ---------------------------------------------------------------------------
// PLAN REVISION
// ---------------------------------------------------------------------------

function makePlanRevisionData(): PlanRevisionPromptData {
  return {
    playbook: {
      mvt: { core_assumption: 'People pay for X' },
      budget_cap_usd: '200.00',
      time_budget_days: 14,
    },
    steps: [
      {
        step_number: 1,
        action: 'Build landing page',
        tools_required: ['webflow'],
        automation_tier: 'full',
        estimated_cost_usd: '19.00',
        data_handling: 'none',
        success_criteria: 'Page live',
        fallback: 'Manual page',
      },
    ],
    tools: [
      { tool_name: 'webflow', n8n_node_type: 'n8n-nodes-base.httpRequest', credential_key: 'webflow_api' },
    ],
  };
}

describe('formatPlanRevisionPrompt', () => {
  it('includes playbook context, steps, and tool registry', () => {
    const result = formatPlanRevisionPrompt(makePlanRevisionData());
    expect(result).toContain('You are a technical automation architect.');
    expect(result).toContain('"core_assumption": "People pay for X"');
    expect(result).toContain('Budget Cap: $200.00');
    expect(result).toContain('Time Budget: 14 days');
    expect(result).toContain('Step 1: Build landing page');
    expect(result).toContain('  Automation Tier (claimed): full');
    expect(result).toContain(
      '- webflow (n8n node: n8n-nodes-base.httpRequest, credential_key: webflow_api)',
    );
  });

  it('includes the assessment JSON contract and rules', () => {
    const result = formatPlanRevisionPrompt(makePlanRevisionData());
    expect(result).toContain('"automation_assessment"');
    expect(result).toContain('"workflow_json"');
    expect(result).toContain('assessed_tier must be one of: "full", "semi", "manual"');
    expect(result).toContain('Return ONLY the JSON object, no other text');
  });

  it('falls back when the tool registry is empty', () => {
    const data = makePlanRevisionData();
    data.tools = [];
    const result = formatPlanRevisionPrompt(data);
    expect(result).toContain(
      'No tools registered yet. Assess all steps as needing setup or manual.',
    );
  });
});

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------

describe('buildPromptForPhase', () => {
  it('rejects when the required id is missing', async () => {
    await expect(buildPromptForPhase('analyze', {})).rejects.toThrow(
      'Missing id "processId" for analyze prompt builder',
    );
    await expect(buildPromptForPhase('research', {})).rejects.toThrow(
      'Missing id "submissionId" for research prompt builder',
    );
    await expect(buildPromptForPhase('execute', {})).rejects.toThrow(
      'Missing id "executionLogId" for execute prompt builder',
    );
    await expect(buildPromptForPhase('plan_revision', {})).rejects.toThrow(
      'Missing id "revisionId" for plan_revision prompt builder',
    );
  });
});
