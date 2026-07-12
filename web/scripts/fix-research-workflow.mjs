/**
 * Fix RESEARCH workflow: limit gaps to top 15 by severity to avoid
 * Claude output token exhaustion on large gap sets.
 *
 * Also resets submission 85c72896... from 'failed' back to 'analyzed'.
 *
 * Run: node web/scripts/fix-research-workflow.mjs
 */

import { execSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';

const WORKFLOW_ID = 'e13e49333df447a9b9d5';

// Build the updated nodes JSON
const nodes = [
  // Node 1: Webhook
  {
    id: 'b0300000-0000-0000-0000-00000000001',
    name: 'Webhook — Research',
    type: 'n8n-nodes-base.webhook',
    typeVersion: 2,
    position: [240, 300],
    webhookId: 'research',
    parameters: {
      path: 'research',
      httpMethod: 'POST',
      responseMode: 'onReceived',
      options: { rawBody: false },
    },
  },
  // Node 2: Fetch Researchable Gaps — NOW LIMITED TO TOP 15
  {
    id: 'b0300000-0000-0000-0000-00000000002',
    name: 'Fetch Researchable Gaps',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [460, 300],
    credentials: { postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' } },
    parameters: {
      operation: 'executeQuery',
      query: `SELECT s.id as submission_id, s.url,
  (SELECT json_agg(ranked_gaps)
   FROM (
     SELECT g.id, g.stage, g.description, g.severity, g.researchability, g.gap_report_id
     FROM gaps g
     JOIN gap_reports gr ON g.gap_report_id = gr.id
     WHERE gr.process_id IN (SELECT id FROM processes WHERE submission_id = s.id)
     AND g.status = 'open' AND g.researchability <> 'experiment_only'
     ORDER BY g.severity DESC, g.researchability ASC
     LIMIT 15
   ) ranked_gaps) AS researchable_gaps
FROM submissions s
WHERE s.id = '{{ $('Webhook — Research').first().json.body.submission_id }}'`,
      options: {},
    },
  },
  // Node 3: Build Research Prompt — updated for batched approach
  {
    id: 'b0300000-0000-0000-0000-00000000003',
    name: 'Build Research Prompt',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [680, 300],
    parameters: {
      jsCode: `const data = $('Fetch Researchable Gaps').first().json;
const submissionId = data.submission_id;
const url = data.url || 'unknown';
const gaps = typeof data.researchable_gaps === 'string' ? JSON.parse(data.researchable_gaps) : (data.researchable_gaps || []);

if (!gaps || gaps.length === 0) {
  return [{ json: { submission_id: submissionId, error: true, error_message: 'No researchable gaps found for this submission' } }];
}

const gapsList = gaps.map((g, i) => {
  return (i + 1) + '. [Gap ID: ' + g.id + '] Stage: ' + g.stage + ' | Severity: ' + g.severity + '/5 | Researchability: ' + g.researchability + '\\n   Description: ' + g.description;
}).join('\\n\\n');

const prompt = \`You are a Research Agent for an autonomous business idea testing pipeline. Your job is to find credible sources that address specific knowledge gaps.

## Source URL
\${url}

## Knowledge Gaps to Research (\${gaps.length} gaps, prioritized by severity)

\${gapsList}

## Instructions

For EACH gap listed above, search the web and find 1-3 credible sources. Focus on quality over quantity. Evaluate each source:

Credibility dimensions (each 0-1):
- verifiable_outcomes: Does it cite specific, verifiable results?
- practitioner_indicators: Is the author a practitioner?
- cross_source_corroboration: Confirmed by multiple sources?
- recency: How recent?
- engagement_quality: Quality of discussion?

gap_coverage: "full" | "partial" | "tangential" | "none"

## CRITICAL: Output Format

Return ONLY valid JSON, no markdown fences, no extra text:
{
  "dossiers": [
    {
      "gap_id": "<exact uuid from above>",
      "sources": [
        {
          "url": "https://...",
          "creator": "Author name",
          "platform": "youtube|reddit|blog|forum|other",
          "relevant_excerpt": "Key excerpt (max 300 chars)",
          "credibility_score": 0.8,
          "credibility_breakdown": {
            "verifiable_outcomes": 0.8,
            "practitioner_indicators": 0.7,
            "cross_source_corroboration": 0.9,
            "recency": 0.6,
            "engagement_quality": 0.7
          },
          "gap_coverage": "partial"
        }
      ],
      "conflicts": [],
      "synthesis_notes": "Brief summary (max 200 chars)",
      "overall_coverage": "full|partial|minimal|none"
    }
  ]
}

IMPORTANT: Keep excerpts and notes SHORT. Return ONLY the JSON object.\`;

const fs = require('fs');
const promptPath = '/data/shared/research_prompt_' + submissionId + '.txt';
fs.writeFileSync(promptPath, prompt, 'utf8');

return [{
  json: {
    submission_id: submissionId,
    prompt_path: promptPath
  }
}];`,
    },
  },
  // Node 4: SSH — Claude CLI Research (skip Write Prompt File, prompt written by Code node)
  {
    id: 'b0300000-0000-0000-0000-00000000005',
    name: 'SSH — Claude CLI Research',
    type: 'n8n-nodes-base.ssh',
    position: [900, 300],
    parameters: {
      command: `={{ "& 'C:\\\\PROGRA~1\\\\Git\\\\bin\\\\bash.exe' '/c/scripts/claude-research.sh' '/c/host-n8n-supabase/shared/research_prompt_" + $('Build Research Prompt').first().json.submission_id + ".txt'" }}`,
      options: {},
    },
    credentials: { sshPassword: { id: '9mMCPfH4EiQ4Ky5l', name: 'SSH Password account' } },
    typeVersion: 1,
  },
  // Node 5: Parse Claude Output
  {
    id: 'b0300000-0000-0000-0000-00000000006',
    name: 'Parse Claude Output',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [1120, 300],
    parameters: {
      jsCode: `const stdout = ($('SSH — Claude CLI Research').first().json.stdout || '').trim();
const submission_id = $('Build Research Prompt').first().json.submission_id;

try {
  const outer = JSON.parse(stdout);

  if (outer.is_error || outer.subtype === 'error_max_turns' || !outer.result) {
    return [{
      json: {
        submission_id,
        error: true,
        error_message: 'Claude CLI error: ' + (outer.subtype || 'no result') + '. Cost: $' + (outer.total_cost_usd || 0).toFixed(4)
      }
    }];
  }

  const resultText = outer.result;

  let parsed;
  try {
    parsed = JSON.parse(resultText);
  } catch {
    const fenceMatch = resultText.match(/\\\`\\\`\\\`(?:json)?\\n?([\\s\\S]+?)\\n?\\\`\\\`\\\`/);
    if (fenceMatch) {
      parsed = JSON.parse(fenceMatch[1]);
    } else {
      const jsonMatch = resultText.match(/\\{[\\s\\S]*\\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('No JSON found in Claude result');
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
      submission_id,
      dossiers: parsed.dossiers || parsed,
      metadata,
      raw_length: stdout.length
    }
  }];
} catch (e) {
  return [{
    json: {
      submission_id,
      error: true,
      error_message: 'Parse failed: ' + e.message,
      raw_output_preview: stdout.substring(0, 500)
    }
  }];
}`,
    },
  },
  // Node 6: HTTP Callback
  {
    id: 'b0300000-0000-0000-0000-00000000007',
    name: 'HTTP — Callback to Next.js',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4,
    position: [1340, 300],
    parameters: {
      method: 'POST',
      url: '=http://host.docker.internal:3000/api/submissions/{{ $json.submission_id }}/research/callback',
      sendHeaders: true,
      headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: '={{ JSON.stringify($json) }}',
      options: { timeout: 30000 },
    },
  },
  // Node 7: Log Success
  {
    id: 'b0300000-0000-0000-0000-00000000008',
    name: 'Log n8n Run Success',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [1560, 300],
    credentials: { postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' } },
    parameters: {
      operation: 'executeQuery',
      query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, completed_at) VALUES ('research', '{{ $workflow.id }}', 'Phase 03 — RESEARCH', '{{ $execution.id }}', 'success', NOW())`,
      options: {},
    },
  },
  // Error branch nodes
  {
    id: 'b0300000-0000-0000-0000-00000000009',
    name: 'On Error — Update Failed',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [900, 540],
    credentials: { postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' } },
    parameters: {
      operation: 'executeQuery',
      query: `UPDATE submissions SET status = 'failed', status_reason = 'n8n research workflow error' WHERE id = '{{ $("Webhook — Research").first().json.body.submission_id }}'`,
      options: {},
    },
  },
  {
    id: 'b0300000-0000-0000-0000-00000000010',
    name: 'On Error — Log Audit',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [1120, 540],
    credentials: { postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' } },
    parameters: {
      operation: 'executeQuery',
      query: `INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value, metadata) VALUES ('research_error', 'submission', '{{ $("Webhook — Research").first().json.body.submission_id }}', 'research', 'n8n', '{}'::jsonb, '{"status": "failed"}'::jsonb, '{"execution_id": "{{ $execution.id }}"}'::jsonb)`,
      options: {},
    },
  },
  {
    id: 'b0300000-0000-0000-0000-00000000011',
    name: 'On Error — Log n8n Run',
    type: 'n8n-nodes-base.postgres',
    typeVersion: 2,
    position: [1340, 540],
    credentials: { postgres: { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' } },
    parameters: {
      operation: 'executeQuery',
      query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, error_message, completed_at) VALUES ('research', '{{ $workflow.id }}', 'Phase 03 — RESEARCH', '{{ $execution.id }}', 'error', 'Workflow execution error', NOW())`,
      options: {},
    },
  },
];

// Connections
const connections = {
  'Webhook — Research': { main: [[{ node: 'Fetch Researchable Gaps', type: 'main', index: 0 }]] },
  'Fetch Researchable Gaps': { main: [[{ node: 'Build Research Prompt', type: 'main', index: 0 }]] },
  'Build Research Prompt': { main: [[{ node: 'SSH — Claude CLI Research', type: 'main', index: 0 }]] },
  'SSH — Claude CLI Research': {
    main: [
      [{ node: 'Parse Claude Output', type: 'main', index: 0 }],
      [{ node: 'On Error — Update Failed', type: 'main', index: 0 }],
    ],
  },
  'Parse Claude Output': { main: [[{ node: 'HTTP — Callback to Next.js', type: 'main', index: 0 }]] },
  'HTTP — Callback to Next.js': { main: [[{ node: 'Log n8n Run Success', type: 'main', index: 0 }]] },
  'On Error — Update Failed': { main: [[{ node: 'On Error — Log Audit', type: 'main', index: 0 }]] },
  'On Error — Log Audit': { main: [[{ node: 'On Error — Log n8n Run', type: 'main', index: 0 }]] },
};

const nodesJson = JSON.stringify(nodes).replace(/'/g, "''");
const connectionsJson = JSON.stringify(connections).replace(/'/g, "''");

// Build SQL to update both workflow_entity and workflow_history
const sql = `
-- 1. Update workflow_entity
UPDATE workflow_entity
SET nodes = '${nodesJson}'::json,
    connections = '${connectionsJson}'::json,
    "updatedAt" = NOW()
WHERE id = '${WORKFLOW_ID}';

-- 2. Update active workflow_history version
UPDATE workflow_history
SET nodes = '${nodesJson}'::json,
    connections = '${connectionsJson}'::json,
    "updatedAt" = NOW()
WHERE "versionId" = (
  SELECT "activeVersionId" FROM workflow_entity WHERE id = '${WORKFLOW_ID}'
);

-- 3. Reset submission from failed back to analyzed
UPDATE "AutonomousBusiness".public.submissions
SET status = 'analyzed', status_reason = NULL, processing_completed_at = NULL
WHERE id = '85c72896-8569-40c3-9a5d-76a8fe4e4b7b' AND status = 'failed';
`;

// Write SQL file and execute
const sqlPath = join(process.cwd(), 'fix-research.sql');
writeFileSync(sqlPath, sql, 'utf8');

try {
  // Copy to container
  execSync(`docker cp "${sqlPath}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/fix-research.sql`);

  // Execute n8n workflow update
  const result = execSync(
    `docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/fix-research.sql`,
    { encoding: 'utf8' }
  );
  console.log('n8n workflow update result:', result);

  // Execute submission reset in AutonomousBusiness db
  const resetResult = execSync(
    `docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "UPDATE submissions SET status = 'analyzed', status_reason = NULL, processing_completed_at = NULL WHERE id = '85c72896-8569-40c3-9a5d-76a8fe4e4b7b' AND status = 'failed'"`,
    { encoding: 'utf8' }
  );
  console.log('Submission reset result:', resetResult);
} finally {
  try { unlinkSync(sqlPath); } catch {}
}

console.log('\nDone! Changes:');
console.log('1. RESEARCH workflow now limits gaps to top 15 by severity');
console.log('2. Prompt writes file directly via fs (no separate Write Prompt File node)');
console.log('3. Shorter excerpts/notes to reduce output size');
console.log('4. Submission reset to analyzed for retry');
console.log('\nRestart n8n to pick up changes, then re-trigger research.');
