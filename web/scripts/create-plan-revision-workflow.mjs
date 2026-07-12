/**
 * Creates the n8n workflow for Phase 4.5 — PLAN REVISION
 *
 * Pattern: Webhook → Fetch Data → Build Prompt → Write Prompt File → SSH Claude CLI
 *   → Parse Claude Output → HTTP Callback → Log Success
 *   (SSH error branch) → Update Failed → Log Audit → Log Error
 *
 * Run: node web/scripts/create-plan-revision-workflow.mjs
 */

import { execSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';
import { randomUUID } from 'crypto';

// ─── Credentials ─────────────────────────────────────────────────────────────
const POSTGRES_CRED = { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' };
const SSH_CRED = { id: '9mMCPfH4EiQ4Ky5l', name: 'SSH Password account' };

function shortId() {
  return randomUUID().replace(/-/g, '').substring(0, 20);
}

function nodeId(nodeIndex) {
  const ni = String(nodeIndex).padStart(4, '0');
  return `c0100000-0000-0000-0000-0000000${ni}`;
}

// ─── Build Prompt Code ──────────────────────────────────────────────────────
function buildPromptCode(webhookName, fetchName) {
  return `const data = $('${fetchName}').first().json;
const webhook = $('${webhookName}').first().json;
const submissionId = webhook.body.submission_id;
const playbookId = webhook.body.playbook_id;
const projectId = webhook.body.project_id;
const revisionId = webhook.body.revision_id;

const playbook = data.playbook_data ? (typeof data.playbook_data === 'string' ? JSON.parse(data.playbook_data) : data.playbook_data) : {};
const steps = data.steps_data ? (typeof data.steps_data === 'string' ? JSON.parse(data.steps_data) : data.steps_data) : [];
const tools = data.tools_data ? (typeof data.tools_data === 'string' ? JSON.parse(data.tools_data) : data.tools_data) : [];

const prompt = \`You are a technical automation architect. Your job is to take an approved business-testing playbook and assess which steps can be automated via n8n workflow nodes, which need manual intervention, and which need credential setup.

## PLAYBOOK
MVT (Minimum Viable Test): \${JSON.stringify(playbook.mvt || {}, null, 2)}
Budget Cap: $\${playbook.budget_cap_usd || 'unknown'}
Time Budget: \${playbook.time_budget_days || 'unknown'} days

## PLAYBOOK STEPS
\${steps.map((s, i) => \`Step \${s.step_number}: \${s.action}
  Tools Required: \${JSON.stringify(s.tools_required || [])}
  Automation Tier (claimed): \${s.automation_tier}
  Estimated Cost: $\${s.estimated_cost_usd}
  Data Handling: \${s.data_handling}
  Success Criteria: \${s.success_criteria || 'none'}
  Fallback: \${s.fallback || 'none'}\`).join('\\n\\n')}

## AVAILABLE TOOL REGISTRY
\${tools.length > 0 ? tools.map(t => \`- \${t.tool_name} (n8n node: \${t.n8n_node_type || 'unknown'}, credential_key: \${t.credential_key || 'none'})\`).join('\\n') : 'No tools registered yet. Assess all steps as needing setup or manual.'}

## YOUR TASK
For each playbook step, produce an automation assessment. Return a JSON object with this exact structure:

{
  "automation_assessment": [
    {
      "step_number": 1,
      "original_tier": "full",
      "assessed_tier": "full",
      "matched_tool": "webflow" or null,
      "credential_available": true,
      "status": "ready",
      "n8n_node_config": { "node_type": "n8n-nodes-base.httpRequest", "parameters": {} },
      "reason": "Brief explanation"
    }
  ],
  "workflow_json": {
    "description": "High-level workflow structure",
    "nodes": ["list of n8n node types needed"],
    "estimated_execution_time_minutes": 5
  },
  "estimated_cost_usd": 25.50,
  "change_summary": "Brief summary of automation assessment"
}

Rules:
- assessed_tier must be one of: "full", "semi", "manual"
- status must be one of: "ready" (can run now), "needs_setup" (tool exists but needs credentials), "manual" (no automation possible)
- If a tool is in the registry and has credentials, mark as "ready"
- If a tool is in the registry but no credentials, mark as "needs_setup"
- If no matching tool exists, mark as "manual" and set matched_tool to null
- Be conservative — if you're unsure about automation, mark as "semi" or "manual"
- estimated_cost_usd should be your revised estimate based on automation assessment
- Return ONLY the JSON object, no other text\`;

const promptBase64 = Buffer.from(prompt).toString('base64');

return [{
  json: {
    submission_id: submissionId,
    playbook_id: playbookId,
    project_id: projectId,
    revision_id: revisionId,
    prompt_base64: promptBase64,
  }
}];`;
}

// ─── Parse Code ─────────────────────────────────────────────────────────────
function buildParseCode(sshName, buildName) {
  return `const stdout = ($('${sshName}').first().json.stdout || '').trim();
const buildData = $('${buildName}').first().json;
const submission_id = buildData.submission_id;
const playbook_id = buildData.playbook_id;
const project_id = buildData.project_id;
const revision_id = buildData.revision_id;

try {
  const outer = JSON.parse(stdout);

  if (outer.is_error || outer.subtype === 'error_max_turns' || !outer.result) {
    return [{
      json: {
        submission_id, playbook_id, revision_id,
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

  const assessment = parsed.automation_assessment || [];
  const stepsAutomatable = assessment.filter(s => s.status === 'ready').length;
  const stepsManual = assessment.filter(s => s.status === 'manual').length;
  const stepsNeedsSetup = assessment.filter(s => s.status === 'needs_setup').length;

  const metadata = {
    duration_ms: outer.duration_ms || outer.duration_api_ms,
    model_version: outer.model || undefined,
    input_tokens: outer.usage?.input_tokens,
    output_tokens: outer.usage?.output_tokens,
  };

  return [{
    json: {
      submission_id,
      playbook_id,
      revision_id,
      workflow_json: parsed.workflow_json || null,
      automation_assessment: assessment,
      estimated_cost_usd: parsed.estimated_cost_usd || 0,
      steps_automatable: stepsAutomatable,
      steps_manual: stepsManual,
      steps_needs_setup: stepsNeedsSetup,
      change_summary: parsed.change_summary || null,
      metadata,
    }
  }];
} catch (e) {
  return [{
    json: {
      submission_id, playbook_id, revision_id,
      error: true,
      error_message: 'Parse failed: ' + e.message,
      raw_output_preview: stdout.substring(0, 500)
    }
  }];
}`;
}

// ─── Build Workflow ─────────────────────────────────────────────────────────
function buildPlanRevisionWorkflow() {
  const webhookName = 'Webhook — Plan Revision';
  const fetchName = 'Fetch Playbook Data';
  const buildName = 'Build Plan Revision Prompt';
  const writeName = 'Write Prompt File';
  const sshName = 'SSH — Claude CLI Plan Revision';
  const parseName = 'Parse Claude Output';
  const callbackName = 'HTTP — Callback to Next.js';
  const logSuccessName = 'Log n8n Run Success';
  const errUpdateName = 'On Error — Update Failed';
  const errAuditName = 'On Error — Log Audit';
  const errLogName = 'On Error — Log n8n Run';

  const nodes = [
    {
      id: nodeId(1),
      name: webhookName,
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [240, 300],
      webhookId: 'plan-revision',
      parameters: { path: 'plan-revision', httpMethod: 'POST', responseMode: 'onReceived', options: { rawBody: false } },
    },
    {
      id: nodeId(2),
      name: fetchName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [460, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `SELECT
  ep.id as playbook_id,
  json_build_object('mvt', ep.mvt, 'budget_cap_usd', ep.budget_cap_usd, 'time_budget_days', ep.time_budget_days, 'abandon_criteria', ep.abandon_criteria) as playbook_data,
  COALESCE((SELECT json_agg(json_build_object(
    'step_number', ps.step_number, 'action', ps.action, 'tools_required', ps.tools_required,
    'automation_tier', ps.automation_tier, 'success_criteria', ps.success_criteria,
    'estimated_cost_usd', ps.estimated_cost_usd, 'fallback', ps.fallback,
    'data_handling', ps.data_handling
  ) ORDER BY ps.step_number) FROM playbook_steps ps WHERE ps.playbook_id = ep.id), '[]') as steps_data,
  COALESCE((SELECT json_agg(json_build_object(
    'tool_name', tr.tool_name, 'n8n_node_type', tr.n8n_node_type, 'credential_key', tr.credential_key
  )) FROM tool_registry tr WHERE tr.active = true), '[]') as tools_data
FROM execution_playbooks ep
WHERE ep.id = '{{ $('${webhookName}').first().json.body.playbook_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(3),
      name: buildName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [680, 300],
      parameters: { jsCode: buildPromptCode(webhookName, fetchName) },
    },
    {
      id: nodeId(4),
      name: writeName,
      type: 'n8n-nodes-base.executeCommand',
      typeVersion: 1,
      position: [900, 300],
      parameters: {
        command: `={{ "echo '" + $json.prompt_base64 + "' | base64 -d > /data/shared/plan_revision_prompt_" + $json.revision_id + ".txt" }}`,
      },
    },
    {
      id: nodeId(5),
      name: sshName,
      type: 'n8n-nodes-base.ssh',
      typeVersion: 1,
      position: [1120, 300],
      credentials: { sshPassword: SSH_CRED },
      parameters: {
        command: `={{ "& 'C:\\\\PROGRA~1\\\\Git\\\\bin\\\\bash.exe' '/c/scripts/claude-extract.sh' '/c/host-n8n-supabase/shared/plan_revision_prompt_" + $('${buildName}').first().json.revision_id + ".txt'" }}`,
        options: {},
      },
    },
    {
      id: nodeId(6),
      name: parseName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [1340, 300],
      parameters: { jsCode: buildParseCode(sshName, buildName) },
    },
    {
      id: nodeId(7),
      name: callbackName,
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4,
      position: [1560, 300],
      parameters: {
        method: 'POST',
        url: '=http://host.docker.internal:3000/api/revisions/{{ $json.revision_id || $(\'' + buildName + '\').first().json.revision_id }}/plan/callback',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] },
        sendBody: true,
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify($json) }}',
        options: { timeout: 30000 },
      },
    },
    {
      id: nodeId(8),
      name: logSuccessName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1780, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, completed_at) VALUES ('plan_revision', '{{ $workflow.id }}', 'Phase 04.5 — PLAN REVISION', '{{ $execution.id }}', 'success', NOW())`,
        options: {},
      },
    },
    // Error branch
    {
      id: nodeId(9),
      name: errUpdateName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1120, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `UPDATE revisions SET status = 'failed' WHERE id = '{{ $('${buildName}').first().json.revision_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(10),
      name: errAuditName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1340, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, new_value) VALUES ('status_change', 'revision', '{{ $('${buildName}').first().json.revision_id }}', 'plan_revision', 'n8n', '{"status":"failed"}'::jsonb)`,
        options: {},
      },
    },
    {
      id: nodeId(11),
      name: errLogName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1560, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, completed_at, error_message) VALUES ('plan_revision', '{{ $workflow.id }}', 'Phase 04.5 — PLAN REVISION', '{{ $execution.id }}', 'error', NOW(), 'SSH execution failed')`,
        options: {},
      },
    },
  ];

  const connections = {
    [webhookName]: { main: [[{ node: fetchName, type: 'main', index: 0 }]] },
    [fetchName]: { main: [[{ node: buildName, type: 'main', index: 0 }]] },
    [buildName]: { main: [[{ node: writeName, type: 'main', index: 0 }]] },
    [writeName]: { main: [[{ node: sshName, type: 'main', index: 0 }]] },
    [sshName]: { main: [[{ node: parseName, type: 'main', index: 0 }]], onError: [[{ node: errUpdateName, type: 'main', index: 0 }]] },
    [parseName]: { main: [[{ node: callbackName, type: 'main', index: 0 }]] },
    [callbackName]: { main: [[{ node: logSuccessName, type: 'main', index: 0 }]] },
    [errUpdateName]: { main: [[{ node: errAuditName, type: 'main', index: 0 }]] },
    [errAuditName]: { main: [[{ node: errLogName, type: 'main', index: 0 }]] },
  };

  return {
    name: 'Phase 04.5 — PLAN REVISION',
    nodes,
    connections,
  };
}

// ─── Main ───────────────────────────────────────────────────────────────────
function main() {
  const wf = buildPlanRevisionWorkflow();
  // Check if workflow already exists
  const existingId = '1d18aeba3b1949718490';
  let id;
  try {
    const check = execSync(
      `docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -t -c "SELECT id FROM workflow_entity WHERE id = '${existingId}'"`,
      { encoding: 'utf-8' },
    ).trim();
    id = check ? existingId : shortId();
  } catch {
    id = shortId();
  }
  const versionId = randomUUID();

  const nodesJson = JSON.stringify(wf.nodes).replace(/'/g, "''");
  const connectionsJson = JSON.stringify(wf.connections).replace(/'/g, "''");

  const isUpdate = id === existingId;

  const sql = isUpdate ? `
-- Phase 04.5 — PLAN REVISION workflow (UPDATE)
BEGIN;

UPDATE workflow_entity SET nodes = '${nodesJson}'::json, connections = '${connectionsJson}'::json, "updatedAt" = NOW(), "versionId" = '${versionId}' WHERE id = '${id}';

INSERT INTO workflow_history ("versionId", "workflowId", authors, "createdAt", "updatedAt", nodes, connections, name)
VALUES ('${versionId}', '${id}', 'Core Controller', NOW(), NOW(), '${nodesJson}'::json, '${connectionsJson}'::json, '${wf.name}');

UPDATE workflow_entity SET "activeVersionId" = '${versionId}' WHERE id = '${id}';

COMMIT;
` : `
-- Phase 04.5 — PLAN REVISION workflow (CREATE)
BEGIN;

INSERT INTO workflow_entity (id, name, active, nodes, connections, "createdAt", "updatedAt", settings, "staticData", "triggerCount", "versionId", meta)
VALUES ('${id}', '${wf.name}', true, '${nodesJson}'::json, '${connectionsJson}'::json, NOW(), NOW(), '{}'::json, NULL, 0, '${versionId}', NULL);

INSERT INTO workflow_history ("versionId", "workflowId", authors, "createdAt", "updatedAt", nodes, connections, name)
VALUES ('${versionId}', '${id}', 'Core Controller', NOW(), NOW(), '${nodesJson}'::json, '${connectionsJson}'::json, '${wf.name}');

UPDATE workflow_entity SET "activeVersionId" = '${versionId}' WHERE id = '${id}';

INSERT INTO shared_workflow ("workflowId", "projectId", role, "createdAt", "updatedAt")
VALUES ('${id}', 'RGyzGfFQD0dwgBUv', 'workflow:owner', NOW(), NOW());

COMMIT;
`;

  const sqlPath = '/tmp/create-plan-revision-workflow.sql';
  const hostSqlPath = join(process.cwd(), 'create-plan-revision-workflow.sql');

  // Write SQL to temp file and copy into container
  writeFileSync(hostSqlPath, sql);
  console.log(`Generated SQL for workflow: ${wf.name} (id: ${id})`);

  try {
    // Copy file into container
    execSync(`docker cp "${hostSqlPath}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/create-plan-revision-workflow.sql`);

    // Execute SQL
    const result = execSync(
      'docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/create-plan-revision-workflow.sql',
      { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 },
    );
    console.log('\nSQL execution output:');
    console.log(result);

    // Verify
    const verify = execSync(
      `docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "SELECT id, name, active FROM workflow_entity WHERE name = '${wf.name}'"`,
      { encoding: 'utf-8' },
    );
    console.log('Verification:');
    console.log(verify);
  } catch (err) {
    console.error('Error executing SQL:', err.message);
    if (err.stderr) console.error(err.stderr);
  } finally {
    try { unlinkSync(hostSqlPath); } catch { /* ignore */ }
  }
}

main();
