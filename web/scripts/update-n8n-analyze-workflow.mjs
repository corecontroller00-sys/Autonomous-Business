/**
 * Update n8n ANALYZE workflow to use process-centric model.
 *
 * Run: node web/scripts/update-n8n-analyze-workflow.mjs
 */

import { execSync, execFileSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';

const WORKFLOW_ID = 'NMvVGqFKQZsFQFxOG0IAM';

const updatedNodes = [
  {
    id: 'a1000000-0000-0000-0000-000000000001',
    name: 'Webhook — Analyze',
    type: 'n8n-nodes-base.webhook',
    typeVersion: 2,
    position: [240, 300],
    webhookId: 'analyze',
    parameters: {
      path: 'analyze',
      httpMethod: 'POST',
      responseMode: 'onReceived',
      options: { rawBody: false },
    },
  },
  {
    id: 'a1000000-0000-0000-0000-000000000002',
    name: 'Update — Processing',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [460, 300],
    credentials: {
      postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' },
    },
    parameters: {
      operation: 'executeQuery',
      query:
        "UPDATE processes SET analyze_status = 'processing', analyze_started_at = NOW(), analyze_worker_id = 'n8n' WHERE id = '{{ $json.body.process_id }}' RETURNING id, name, category, goal, depth_score",
      options: {},
    },
  },
  {
    id: 'a1000000-0000-0000-0000-000000000003',
    name: 'Fetch Process + Children',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [680, 300],
    credentials: {
      postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' },
    },
    parameters: {
      operation: 'executeQuery',
      query: `SELECT p.id, p.name, p.category, p.goal, p.depth_score, p.expected_outcome, p.prerequisites,
  COALESCE((SELECT json_agg(json_build_object('step_number', ps.step_number, 'title', ps.title, 'instruction', ps.instruction, 'tips', ps.tips, 'gotchas', ps.gotchas, 'expected_duration', ps.expected_duration, 'confidence', ps.confidence) ORDER BY ps.step_number) FROM process_steps ps WHERE ps.process_id = p.id), '[]') AS steps,
  COALESCE((SELECT json_agg(json_build_object('name', t.name, 'description', t.description, 'implementation', t.implementation, 'when_to_use', t.when_to_use)) FROM techniques t WHERE t.process_id = p.id), '[]') AS techniques,
  COALESCE((SELECT json_agg(json_build_object('name', df.name, 'description', df.description, 'options', df.options, 'recommendation', df.recommendation)) FROM decision_frameworks df WHERE df.process_id = p.id), '[]') AS decision_frameworks,
  COALESCE((SELECT json_agg(json_build_object('mistake', cm.mistake, 'consequence', cm.consequence, 'fix', cm.fix)) FROM common_mistakes cm WHERE cm.process_id = p.id), '[]') AS common_mistakes,
  COALESCE((SELECT json_agg(json_build_object('tool_name', pt.tool_name, 'purpose', pt.purpose, 'is_required', pt.is_required, 'alternatives', pt.alternatives)) FROM process_tools pt WHERE pt.process_id = p.id), '[]') AS tools,
  COALESCE((SELECT json_agg(json_build_object('metric_name', pm.metric_name, 'value', pm.value, 'citation', pm.citation, 'verified', pm.verified)) FROM process_metrics pm WHERE pm.process_id = p.id), '[]') AS metrics,
  COALESCE((SELECT json_agg(json_build_object('statement', pa.statement, 'risk_level', pa.risk_level, 'your_context', pa.your_context)) FROM process_assumptions pa WHERE pa.process_id = p.id), '[]') AS assumptions
FROM processes p
WHERE p.id = '{{ $('Webhook — Analyze').first().json.body.process_id }}'`,
      options: {},
    },
  },
  {
    id: 'a1000000-0000-0000-0000-000000000004',
    name: 'Build Analysis Prompt',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [900, 300],
    parameters: {
      jsCode: `const data = $('Fetch Process + Children').first().json;

const steps = typeof data.steps === 'string' ? JSON.parse(data.steps) : data.steps;
const techniques = typeof data.techniques === 'string' ? JSON.parse(data.techniques) : data.techniques;
const frameworks = typeof data.decision_frameworks === 'string' ? JSON.parse(data.decision_frameworks) : data.decision_frameworks;
const mistakes = typeof data.common_mistakes === 'string' ? JSON.parse(data.common_mistakes) : data.common_mistakes;
const tools = typeof data.tools === 'string' ? JSON.parse(data.tools) : data.tools;
const metrics = typeof data.metrics === 'string' ? JSON.parse(data.metrics) : data.metrics;
const assumptions = typeof data.assumptions === 'string' ? JSON.parse(data.assumptions) : data.assumptions;
const prerequisites = typeof data.prerequisites === 'string' ? JSON.parse(data.prerequisites) : (data.prerequisites || []);

const stepsText = steps.length === 0
  ? 'No process steps were extracted from the source.'
  : steps.map(s => s.step_number + '. **' + s.title + '** — ' + s.instruction + (s.tips ? ' Tips: ' + JSON.stringify(s.tips) : '') + (s.gotchas ? ' Gotchas: ' + JSON.stringify(s.gotchas) : '') + (s.expected_duration ? ' (Duration: ' + s.expected_duration + ')' : '') + ' [confidence: ' + (s.confidence ?? 'N/A') + ']').join('\\n');

const techniquesText = techniques.length === 0
  ? 'No specific techniques mentioned.'
  : techniques.map(t => '- **' + t.name + '**: ' + t.description + (t.implementation ? ' Implementation: ' + t.implementation : '') + (t.when_to_use ? ' When to use: ' + t.when_to_use : '')).join('\\n');

const frameworksText = frameworks.length === 0
  ? 'No decision frameworks provided.'
  : frameworks.map(f => '- **' + f.name + '**: ' + f.description + ' Options: ' + JSON.stringify(f.options) + (f.recommendation ? ' Rec: ' + f.recommendation : '')).join('\\n');

const mistakesText = mistakes.length === 0
  ? 'No common mistakes identified.'
  : mistakes.map(m => '- **' + m.mistake + '**' + (m.consequence ? ' -> ' + m.consequence : '') + (m.fix ? ' Fix: ' + m.fix : '')).join('\\n');

const toolsText = tools.length === 0
  ? 'No specific tools were mentioned.'
  : tools.map(t => '- **' + t.tool_name + '**' + (t.purpose ? ': ' + t.purpose : '') + ' [' + (t.is_required ? 'Required' : 'Optional') + ']' + (t.alternatives && t.alternatives.length ? ' Alternatives: ' + t.alternatives.join(', ') : '')).join('\\n');

const metricsText = metrics.length === 0
  ? 'No metrics were extracted from the source.'
  : metrics.map(m => '- **' + m.metric_name + '**: ' + m.value + (m.citation ? ' — "' + m.citation + '"' : '') + ' [' + (m.verified ? 'Verified' : 'Unverified') + ']').join('\\n');

const assumptionsText = assumptions.length === 0
  ? 'No assumptions were flagged during extraction.'
  : assumptions.map(a => '- [' + (a.risk_level || 'unknown').toUpperCase() + '] ' + a.statement + (a.your_context ? ' — Context: ' + a.your_context : '')).join('\\n');

const prerequisitesText = Array.isArray(prerequisites) && prerequisites.length > 0
  ? prerequisites.join(', ')
  : 'None specified';

const prompt = 'You are a Business Gap Analysis Agent. Evaluate this executable process against practical viability.\\n\\n## Process: ' + data.name + '\\n\\n**Category:** ' + data.category + '\\n**Goal:** ' + data.goal + '\\n**Depth Score:** ' + data.depth_score + '\\n**Expected Outcome:** ' + (data.expected_outcome || 'Not specified') + '\\n**Prerequisites:** ' + prerequisitesText + '\\n\\n## Process Steps\\n\\n' + stepsText + '\\n\\n## Techniques\\n\\n' + techniquesText + '\\n\\n## Decision Frameworks\\n\\n' + frameworksText + '\\n\\n## Common Mistakes\\n\\n' + mistakesText + '\\n\\n## Tools Required\\n\\n' + toolsText + '\\n\\n## Claimed Metrics\\n\\n' + metricsText + '\\n\\n## Assumptions Already Identified\\n\\n' + assumptionsText + '\\n\\n## Gap Severity Scoring Rubric\\n\\n| Score | Level | Definition |\\n|-------|-------|------------|\\n| 5 | Blocking | Cannot proceed without resolving |\\n| 4 | Critical | Can start but will fail at this step |\\n| 3 | Degrading | Significantly impaired execution |\\n| 2 | Suboptimal | Reduces quality but doesn\\'t block |\\n| 1 | Cosmetic | Minimal impact |\\n\\n## Gap Researchability Scoring\\n\\n| Level | Definition |\\n|-------|------------|\\n| high | Specific, well-documented; high confidence research |\\n| medium | Addressable via multiple sources |\\n| low | Niche or context-dependent |\\n| experiment_only | Cannot research; must test |\\n\\nIdentify all gaps in this process. For each gap, specify: stage (which step or aspect), description (max 500 chars), severity (1-5), researchability (high/medium/low/experiment_only), and dependencies (0-based indices of other gaps this depends on). Also provide a completeness_score (0.0-1.0) rating the overall readiness of this process for execution.\\n\\nReturn ONLY a JSON object (no markdown fences):\\n{"gaps": [{"stage": "", "description": "", "severity": 5, "researchability": "high", "dependencies": []}], "completeness_score": 0.35, "analysis_notes": ""}';

const encoded = Buffer.from(prompt).toString('base64');

return [{
  json: {
    process_id: data.id,
    submission_id: $('Webhook — Analyze').first().json.body.submission_id || null,
    framework_variant: data.category,
    prompt_base64: encoded
  }
}];`,
    },
  },
  {
    id: 'a1000000-0000-0000-0000-000000000005',
    name: 'Write Prompt File',
    type: 'n8n-nodes-base.executeCommand',
    typeVersion: 1,
    position: [1120, 300],
    parameters: {
      command:
        "={{ \"echo '\" + $json.prompt_base64 + \"' | base64 -d > /data/shared/analyze_prompt_\" + $json.process_id + \".txt\" }}",
    },
  },
  {
    id: 'a1000000-0000-0000-0000-000000000006',
    name: 'SSH — Claude CLI Gap Analysis',
    type: 'n8n-nodes-base.ssh',
    typeVersion: 1,
    position: [1340, 300],
    credentials: {
      sshPassword: { id: '9mMCPfH4EiQ4Ky5l', name: 'SSH Password account' },
    },
    parameters: {
      command:
        "={{ \"& 'C:\\\\PROGRA~1\\\\Git\\\\bin\\\\bash.exe' '/c/scripts/claude-extract.sh' '/c/host-n8n-supabase/shared/analyze_prompt_\" + $('Build Analysis Prompt').first().json.process_id + \".txt'\" }}",
      options: {},
    },
  },
  {
    id: 'a1000000-0000-0000-0000-000000000007',
    name: 'Parse Claude Output',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [1560, 300],
    parameters: {
      jsCode: `const stdout = ($('SSH — Claude CLI Gap Analysis').first().json.stdout || '').trim();
const processId = $('Build Analysis Prompt').first().json.process_id;
const submissionId = $('Build Analysis Prompt').first().json.submission_id;
const frameworkVariant = $('Build Analysis Prompt').first().json.framework_variant;

try {
  const outer = JSON.parse(stdout);

  // Check for Claude CLI error conditions
  if (outer.is_error || outer.subtype === 'error_max_turns' || !outer.result) {
    return [{
      json: {
        process_id: processId,
        submission_id: submissionId,
        error: true,
        error_message: 'Claude CLI error: ' + (outer.subtype || 'no result') + '. Cost: $' + (outer.total_cost_usd || 0).toFixed(4)
      }
    }];
  }

  const resultText = outer.result;

  let gapAnalysis;
  try {
    gapAnalysis = JSON.parse(resultText);
  } catch {
    // Strip markdown fences if present
    const fenceMatch = resultText.match(/\\\`\\\`\\\`(?:json)?\\n?([\\s\\S]+?)\\n?\\\`\\\`\\\`/);
    if (fenceMatch) {
      gapAnalysis = JSON.parse(fenceMatch[1]);
    } else {
      // Try finding JSON object in text
      const jsonMatch = resultText.match(/\\{[\\s\\S]*"gaps"[\\s\\S]*\\}/);
      if (jsonMatch) {
        gapAnalysis = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('Could not parse gap analysis JSON from Claude result');
      }
    }
  }

  const metadata = {
    extraction_duration_ms: outer.duration_ms || outer.duration_api_ms,
    model_version: outer.model || undefined,
    input_tokens: outer.usage?.input_tokens,
    output_tokens: outer.usage?.output_tokens,
  };

  return [{
    json: {
      process_id: processId,
      submission_id: submissionId,
      framework_variant: frameworkVariant,
      gap_analysis_result: gapAnalysis,
      metadata,
      raw_length: stdout.length
    }
  }];
} catch (e) {
  return [{
    json: {
      process_id: processId,
      submission_id: submissionId,
      error: true,
      error_message: 'Failed to parse Claude output: ' + e.message + '. Raw length: ' + stdout.length,
      raw_output_preview: stdout.substring(0, 500)
    }
  }];
}`,
    },
  },
  {
    id: 'a1000000-0000-0000-0000-000000000008',
    name: 'HTTP — Callback to Next.js',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4,
    position: [1780, 300],
    parameters: {
      method: 'POST',
      url: '=http://host.docker.internal:3000/api/processes/{{ $json.process_id }}/analyze/callback',
      sendHeaders: true,
      headerParameters: {
        parameters: [{ name: 'Content-Type', value: 'application/json' }],
      },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: '={{ JSON.stringify($json) }}',
      options: { timeout: 30000 },
    },
  },
  {
    id: 'a1000000-0000-0000-0000-000000000009',
    name: 'Log n8n Run Success',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [2000, 300],
    credentials: {
      postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' },
    },
    parameters: {
      operation: 'executeQuery',
      query: "INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, completed_at) VALUES ('analyze', '{{ $workflow.id }}', 'Phase 02 — ANALYZE', '{{ $execution.id }}', 'success', NOW())",
      options: {},
    },
  },
  {
    id: 'a1000000-0000-0000-0000-00000000000a',
    name: 'On Error — Update Failed',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [1340, 540],
    credentials: {
      postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' },
    },
    parameters: {
      operation: 'executeQuery',
      query:
        "UPDATE processes SET analyze_status = 'failed', analyze_status_reason = 'n8n workflow error', analyze_completed_at = NOW() WHERE id = '{{ $(\"Webhook — Analyze\").first().json.body.process_id }}' AND analyze_status = 'processing'",
      options: {},
    },
  },
  {
    id: 'a1000000-0000-0000-0000-00000000000b',
    name: 'On Error — Log Audit',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [1560, 540],
    credentials: {
      postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' },
    },
    parameters: {
      operation: 'executeQuery',
      query: "INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value, metadata) VALUES ('analyze_error', 'process', '{{ $(\"Webhook — Analyze\").first().json.body.process_id }}', 'analyze', 'n8n', '{\"analyzeStatus\": \"processing\"}'::jsonb, '{\"analyzeStatus\": \"failed\"}'::jsonb, '{\"execution_id\": \"{{ $execution.id }}\"}'::jsonb)",
      options: {},
    },
  },
  {
    id: 'a1000000-0000-0000-0000-00000000000c',
    name: 'On Error — Log n8n Run',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [1780, 540],
    credentials: {
      postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' },
    },
    parameters: {
      operation: 'executeQuery',
      query: "INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, error_message, completed_at) VALUES ('analyze', '{{ $workflow.id }}', 'Phase 02 — ANALYZE', '{{ $execution.id }}', 'error', 'Workflow execution error', NOW())",
      options: {},
    },
  },
];

const connections = {
  'Webhook — Analyze': {
    main: [[{ node: 'Update — Processing', type: 'main', index: 0 }]],
  },
  'Update — Processing': {
    main: [[{ node: 'Fetch Process + Children', type: 'main', index: 0 }]],
  },
  'Fetch Process + Children': {
    main: [[{ node: 'Build Analysis Prompt', type: 'main', index: 0 }]],
  },
  'Build Analysis Prompt': {
    main: [[{ node: 'Write Prompt File', type: 'main', index: 0 }]],
  },
  'Write Prompt File': {
    main: [[{ node: 'SSH — Claude CLI Gap Analysis', type: 'main', index: 0 }]],
  },
  'SSH — Claude CLI Gap Analysis': {
    main: [
      [{ node: 'Parse Claude Output', type: 'main', index: 0 }],
      [{ node: 'On Error — Update Failed', type: 'main', index: 0 }],
    ],
  },
  'Parse Claude Output': {
    main: [[{ node: 'HTTP — Callback to Next.js', type: 'main', index: 0 }]],
  },
  'HTTP — Callback to Next.js': {
    main: [[{ node: 'Log n8n Run Success', type: 'main', index: 0 }]],
  },
  'On Error — Update Failed': {
    main: [[{ node: 'On Error — Log Audit', type: 'main', index: 0 }]],
  },
  'On Error — Log Audit': {
    main: [[{ node: 'On Error — Log n8n Run', type: 'main', index: 0 }]],
  },
};

// Write SQL to temp file, then pipe to docker exec psql
const nodesJson = JSON.stringify(updatedNodes).replace(/'/g, "''");
const connectionsJson = JSON.stringify(connections).replace(/'/g, "''");

const sql = `
UPDATE workflow_entity
SET nodes = '${nodesJson}'::jsonb,
    connections = '${connectionsJson}'::jsonb,
    "updatedAt" = NOW()
WHERE id = '${WORKFLOW_ID}';

UPDATE workflow_history
SET nodes = '${nodesJson}'::jsonb,
    connections = '${connectionsJson}'::jsonb,
    "updatedAt" = NOW()
WHERE "workflowId" = '${WORKFLOW_ID}'
  AND "versionId" = (
    SELECT "activeVersionId" FROM workflow_entity WHERE id = '${WORKFLOW_ID}'
  );
`;

const tmpFile = join(process.env.TEMP || '/tmp', 'update-analyze-workflow.sql');
writeFileSync(tmpFile, sql, 'utf-8');
console.log(`SQL written to ${tmpFile} (${sql.length} bytes)`);

try {
  // Copy SQL file into container then execute
  execSync(`docker cp "${tmpFile}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/update-analyze.sql`, { encoding: 'utf-8' });
  const result = execSync(
    'docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/update-analyze.sql',
    { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 },
  );
  console.log('n8n ANALYZE workflow updated successfully');
  console.log(result);
} catch (err) {
  console.error('Failed to update workflow:', err.stderr || err.message);
  console.log(`SQL file at: ${tmpFile}`);
  process.exit(1);
}
