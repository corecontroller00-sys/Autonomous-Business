/**
 * Creates 5 n8n workflows for pipeline phases 3-7:
 *   Phase 03 — RESEARCH
 *   Phase 04 — SYNTHESIZE
 *   Phase 05 — EXECUTE
 *   Phase 06 — MONITOR
 *   Phase 07 — DIAGNOSE
 *
 * Each follows the proven INGEST/ANALYZE pattern:
 *   Webhook → Fetch Data → Build Prompt → Write Prompt File → SSH Claude CLI
 *     → Parse Claude Output → HTTP Callback → Log Success
 *     (SSH error branch) → Update Failed → Log Audit → Log Error
 *
 * Run: node web/scripts/create-pipeline-workflows.mjs
 */

import { execSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';
import { randomUUID } from 'crypto';

// ─── Credentials ─────────────────────────────────────────────────────────────
const POSTGRES_CRED = { id: 'RoCvQJokVjh2sz2U', name: 'Youtube-Library Postgres' };
const SSH_CRED = { id: '9mMCPfH4EiQ4Ky5l', name: 'SSH Password account' };
const PROJECT_ID = 'RGyzGfFQD0dwgBUv'; // shared_workflow project

// ─── Helper: generate n8n-style short IDs ────────────────────────────────────
function shortId() {
  return randomUUID().replace(/-/g, '').substring(0, 20);
}

// ─── Helper: generate deterministic node UUIDs per workflow ──────────────────
function nodeId(workflowIndex, nodeIndex) {
  const wi = String(workflowIndex).padStart(2, '0');
  const ni = String(nodeIndex).padStart(4, '0');
  return `b${wi}00000-0000-0000-0000-0000000${ni}`;
}

// ─── Workflow Definitions ────────────────────────────────────────────────────

function buildWorkflows() {
  return [
    buildResearchWorkflow(3),
    buildSynthesizeWorkflow(4),
    buildExecuteWorkflow(5),
    buildMonitorWorkflow(6),
    buildDiagnoseWorkflow(7),
  ];
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORKFLOW 1: Phase 03 — RESEARCH
// ═══════════════════════════════════════════════════════════════════════════════
function buildResearchWorkflow(wi) {
  const webhookName = 'Webhook — Research';
  const fetchName = 'Fetch Researchable Gaps';
  const buildName = 'Build Research Prompt';
  const writeName = 'Write Prompt File';
  const sshName = 'SSH — Claude CLI Research';
  const parseName = 'Parse Claude Output';
  const callbackName = 'HTTP — Callback to Next.js';
  const logSuccessName = 'Log n8n Run Success';
  const errUpdateName = 'On Error — Update Failed';
  const errAuditName = 'On Error — Log Audit';
  const errLogName = 'On Error — Log n8n Run';

  const nodes = [
    // 1. Webhook
    {
      id: nodeId(wi, 1),
      name: webhookName,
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
    // 2. Fetch Data
    {
      id: nodeId(wi, 2),
      name: fetchName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [460, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `SELECT s.id as submission_id, s.url,
  (SELECT json_agg(json_build_object('id', g.id, 'stage', g.stage, 'description', g.description, 'severity', g.severity, 'researchability', g.researchability, 'gap_report_id', g.gap_report_id))
   FROM gaps g
   JOIN gap_reports gr ON g.gap_report_id = gr.id
   WHERE gr.process_id IN (SELECT id FROM processes WHERE submission_id = s.id)
   AND g.status = 'open' AND g.researchability != 'experiment_only') AS researchable_gaps
FROM submissions s
WHERE s.id = '{{ $('${webhookName}').first().json.body.submission_id }}'`,
        options: {},
      },
    },
    // 3. Build Prompt (Code)
    {
      id: nodeId(wi, 3),
      name: buildName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [680, 300],
      parameters: {
        jsCode: buildResearchPromptCode(webhookName, fetchName),
      },
    },
    // 4. Write Prompt File
    {
      id: nodeId(wi, 4),
      name: writeName,
      type: 'n8n-nodes-base.executeCommand',
      typeVersion: 1,
      position: [900, 300],
      parameters: {
        command: `={{ "echo '" + $json.prompt_base64 + "' | base64 -d > /data/shared/research_prompt_" + $json.submission_id + ".txt" }}`,
      },
    },
    // 5. SSH — Claude CLI
    {
      id: nodeId(wi, 5),
      name: sshName,
      type: 'n8n-nodes-base.ssh',
      typeVersion: 1,
      position: [1120, 300],
      credentials: { sshPassword: SSH_CRED },
      parameters: {
        command: `={{ "& 'C:\\\\PROGRA~1\\\\Git\\\\bin\\\\bash.exe' '/c/scripts/claude-extract.sh' '/c/host-n8n-supabase/shared/research_prompt_" + $('${buildName}').first().json.submission_id + ".txt'" }}`,
        options: {},
      },
    },
    // 6. Parse Claude Output (Code)
    {
      id: nodeId(wi, 6),
      name: parseName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [1340, 300],
      parameters: {
        jsCode: buildParseCode(sshName, buildName, 'submission_id', 'dossiers', 'research'),
      },
    },
    // 7. HTTP Callback
    {
      id: nodeId(wi, 7),
      name: callbackName,
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4,
      position: [1560, 300],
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
    // 8. Log Success
    {
      id: nodeId(wi, 8),
      name: logSuccessName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1780, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, completed_at) VALUES ('research', '{{ $workflow.id }}', 'Phase 03 — RESEARCH', '{{ $execution.id }}', 'success', NOW())`,
        options: {},
      },
    },
    // 9. Error — Update Failed
    {
      id: nodeId(wi, 9),
      name: errUpdateName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1120, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `UPDATE submissions SET status = 'failed', status_reason = 'n8n research workflow error' WHERE id = '{{ $("${webhookName}").first().json.body.submission_id }}'`,
        options: {},
      },
    },
    // 10. Error — Log Audit
    {
      id: nodeId(wi, 10),
      name: errAuditName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1340, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value, metadata) VALUES ('research_error', 'submission', '{{ $("${webhookName}").first().json.body.submission_id }}', 'research', 'n8n', '{}'::jsonb, '{"status": "failed"}'::jsonb, '{"execution_id": "{{ $execution.id }}"}'::jsonb)`,
        options: {},
      },
    },
    // 11. Error — Log n8n Run
    {
      id: nodeId(wi, 11),
      name: errLogName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1560, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, error_message, completed_at) VALUES ('research', '{{ $workflow.id }}', 'Phase 03 — RESEARCH', '{{ $execution.id }}', 'error', 'Workflow execution error', NOW())`,
        options: {},
      },
    },
  ];

  const connections = {
    [webhookName]: { main: [[{ node: fetchName, type: 'main', index: 0 }]] },
    [fetchName]: { main: [[{ node: buildName, type: 'main', index: 0 }]] },
    [buildName]: { main: [[{ node: writeName, type: 'main', index: 0 }]] },
    [writeName]: { main: [[{ node: sshName, type: 'main', index: 0 }]] },
    [sshName]: {
      main: [
        [{ node: parseName, type: 'main', index: 0 }],
        [{ node: errUpdateName, type: 'main', index: 0 }],
      ],
    },
    [parseName]: { main: [[{ node: callbackName, type: 'main', index: 0 }]] },
    [callbackName]: { main: [[{ node: logSuccessName, type: 'main', index: 0 }]] },
    [errUpdateName]: { main: [[{ node: errAuditName, type: 'main', index: 0 }]] },
    [errAuditName]: { main: [[{ node: errLogName, type: 'main', index: 0 }]] },
  };

  return { name: 'Phase 03 — RESEARCH', nodes, connections };
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORKFLOW 2: Phase 04 — SYNTHESIZE
// ═══════════════════════════════════════════════════════════════════════════════
function buildSynthesizeWorkflow(wi) {
  const webhookName = 'Webhook — Synthesize';
  const fetchName = 'Fetch Submission Data';
  const buildName = 'Build Synthesis Prompt';
  const writeName = 'Write Prompt File';
  const sshName = 'SSH — Claude CLI Synthesize';
  const parseName = 'Parse Claude Output';
  const callbackName = 'HTTP — Callback to Next.js';
  const logSuccessName = 'Log n8n Run Success';
  const errUpdateName = 'On Error — Update Failed';
  const errAuditName = 'On Error — Log Audit';
  const errLogName = 'On Error — Log n8n Run';

  const nodes = [
    {
      id: nodeId(wi, 1),
      name: webhookName,
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [240, 300],
      webhookId: 'synthesize',
      parameters: { path: 'synthesize', httpMethod: 'POST', responseMode: 'onReceived', options: { rawBody: false } },
    },
    {
      id: nodeId(wi, 2),
      name: fetchName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [460, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `SELECT s.id as submission_id, s.url,
  COALESCE((SELECT json_agg(json_build_object(
    'name', p.name, 'category', p.category, 'goal', p.goal, 'depth_score', p.depth_score,
    'steps', (SELECT json_agg(json_build_object('title', ps.title, 'instruction', ps.instruction) ORDER BY ps.step_number) FROM process_steps ps WHERE ps.process_id = p.id),
    'tools', (SELECT json_agg(json_build_object('tool_name', pt.tool_name, 'purpose', pt.purpose, 'is_required', pt.is_required)) FROM process_tools pt WHERE pt.process_id = p.id),
    'gaps', (SELECT json_agg(json_build_object('stage', g.stage, 'description', g.description, 'severity', g.severity, 'status', g.status)) FROM gaps g JOIN gap_reports gr ON g.gap_report_id = gr.id WHERE gr.process_id = p.id)
  )) FROM processes p WHERE p.submission_id = s.id), '[]') AS processes_data,
  COALESCE((SELECT json_agg(json_build_object('gap_id', rd.gap_id, 'synthesis_notes', rd.synthesis_notes, 'overall_coverage', rd.overall_coverage)) FROM research_dossiers rd JOIN gaps g ON rd.gap_id = g.id JOIN gap_reports gr ON g.gap_report_id = gr.id WHERE gr.process_id IN (SELECT id FROM processes WHERE submission_id = s.id)), '[]') AS research_data
FROM submissions s WHERE s.id = '{{ $('${webhookName}').first().json.body.submission_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 3),
      name: buildName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [680, 300],
      parameters: { jsCode: buildSynthesizePromptCode(webhookName, fetchName) },
    },
    {
      id: nodeId(wi, 4),
      name: writeName,
      type: 'n8n-nodes-base.executeCommand',
      typeVersion: 1,
      position: [900, 300],
      parameters: {
        command: `={{ "echo '" + $json.prompt_base64 + "' | base64 -d > /data/shared/synthesize_prompt_" + $json.submission_id + ".txt" }}`,
      },
    },
    {
      id: nodeId(wi, 5),
      name: sshName,
      type: 'n8n-nodes-base.ssh',
      typeVersion: 1,
      position: [1120, 300],
      credentials: { sshPassword: SSH_CRED },
      parameters: {
        command: `={{ "& 'C:\\\\PROGRA~1\\\\Git\\\\bin\\\\bash.exe' '/c/scripts/claude-extract.sh' '/c/host-n8n-supabase/shared/synthesize_prompt_" + $('${buildName}').first().json.submission_id + ".txt'" }}`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 6),
      name: parseName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [1340, 300],
      parameters: { jsCode: buildParseCode(sshName, buildName, 'submission_id', 'playbook', 'synthesize') },
    },
    {
      id: nodeId(wi, 7),
      name: callbackName,
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4,
      position: [1560, 300],
      parameters: {
        method: 'POST',
        url: '=http://host.docker.internal:3000/api/submissions/{{ $json.submission_id }}/synthesize/callback',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] },
        sendBody: true,
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify($json) }}',
        options: { timeout: 30000 },
      },
    },
    {
      id: nodeId(wi, 8),
      name: logSuccessName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1780, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, completed_at) VALUES ('synthesize', '{{ $workflow.id }}', 'Phase 04 — SYNTHESIZE', '{{ $execution.id }}', 'success', NOW())`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 9),
      name: errUpdateName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1120, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `UPDATE submissions SET status = 'failed', status_reason = 'n8n synthesize workflow error' WHERE id = '{{ $("${webhookName}").first().json.body.submission_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 10),
      name: errAuditName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1340, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value, metadata) VALUES ('synthesize_error', 'submission', '{{ $("${webhookName}").first().json.body.submission_id }}', 'synthesize', 'n8n', '{}'::jsonb, '{"status": "failed"}'::jsonb, '{"execution_id": "{{ $execution.id }}"}'::jsonb)`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 11),
      name: errLogName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1560, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, error_message, completed_at) VALUES ('synthesize', '{{ $workflow.id }}', 'Phase 04 — SYNTHESIZE', '{{ $execution.id }}', 'error', 'Workflow execution error', NOW())`,
        options: {},
      },
    },
  ];

  const connections = {
    [webhookName]: { main: [[{ node: fetchName, type: 'main', index: 0 }]] },
    [fetchName]: { main: [[{ node: buildName, type: 'main', index: 0 }]] },
    [buildName]: { main: [[{ node: writeName, type: 'main', index: 0 }]] },
    [writeName]: { main: [[{ node: sshName, type: 'main', index: 0 }]] },
    [sshName]: {
      main: [
        [{ node: parseName, type: 'main', index: 0 }],
        [{ node: errUpdateName, type: 'main', index: 0 }],
      ],
    },
    [parseName]: { main: [[{ node: callbackName, type: 'main', index: 0 }]] },
    [callbackName]: { main: [[{ node: logSuccessName, type: 'main', index: 0 }]] },
    [errUpdateName]: { main: [[{ node: errAuditName, type: 'main', index: 0 }]] },
    [errAuditName]: { main: [[{ node: errLogName, type: 'main', index: 0 }]] },
  };

  return { name: 'Phase 04 — SYNTHESIZE', nodes, connections };
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORKFLOW 3: Phase 05 — EXECUTE
// ═══════════════════════════════════════════════════════════════════════════════
function buildExecuteWorkflow(wi) {
  const webhookName = 'Webhook — Execute';
  const fetchName = 'Fetch Playbook Data';
  const buildName = 'Build Execution Prompt';
  const writeName = 'Write Prompt File';
  const sshName = 'SSH — Claude CLI Execute';
  const parseName = 'Parse Claude Output';
  const callbackName = 'HTTP — Callback to Next.js';
  const logSuccessName = 'Log n8n Run Success';
  const errUpdateName = 'On Error — Update Failed';
  const errAuditName = 'On Error — Log Audit';
  const errLogName = 'On Error — Log n8n Run';

  const nodes = [
    {
      id: nodeId(wi, 1),
      name: webhookName,
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [240, 300],
      webhookId: 'execute',
      parameters: { path: 'execute', httpMethod: 'POST', responseMode: 'onReceived', options: { rawBody: false } },
    },
    {
      id: nodeId(wi, 2),
      name: fetchName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [460, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `SELECT el.id as execution_log_id, ep.id as playbook_id, ep.submission_id,
  ep.budget_cap_usd, ep.time_budget_days,
  COALESCE((SELECT json_agg(json_build_object(
    'id', ps.id, 'step_number', ps.step_number, 'action', ps.action,
    'tools_required', ps.tools_required, 'automation_tier', ps.automation_tier,
    'success_criteria', ps.success_criteria, 'estimated_cost_usd', ps.estimated_cost_usd,
    'fallback', ps.fallback, 'dependencies', ps.dependencies, 'data_handling', ps.data_handling
  ) ORDER BY ps.step_number) FROM playbook_steps ps WHERE ps.playbook_id = ep.id), '[]') AS steps
FROM execution_logs el
JOIN execution_playbooks ep ON ep.id = el.playbook_id
WHERE el.id = '{{ $('${webhookName}').first().json.body.execution_log_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 3),
      name: buildName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [680, 300],
      parameters: { jsCode: buildExecutePromptCode(webhookName, fetchName) },
    },
    {
      id: nodeId(wi, 4),
      name: writeName,
      type: 'n8n-nodes-base.executeCommand',
      typeVersion: 1,
      position: [900, 300],
      parameters: {
        command: `={{ "echo '" + $json.prompt_base64 + "' | base64 -d > /data/shared/execute_prompt_" + $json.execution_log_id + ".txt" }}`,
      },
    },
    {
      id: nodeId(wi, 5),
      name: sshName,
      type: 'n8n-nodes-base.ssh',
      typeVersion: 1,
      position: [1120, 300],
      credentials: { sshPassword: SSH_CRED },
      parameters: {
        command: `={{ "& 'C:\\\\PROGRA~1\\\\Git\\\\bin\\\\bash.exe' '/c/scripts/claude-extract.sh' '/c/host-n8n-supabase/shared/execute_prompt_" + $('${buildName}').first().json.execution_log_id + ".txt'" }}`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 6),
      name: parseName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [1340, 300],
      parameters: { jsCode: buildParseCodeExecution(sshName, buildName) },
    },
    {
      id: nodeId(wi, 7),
      name: callbackName,
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4,
      position: [1560, 300],
      parameters: {
        method: 'POST',
        url: '=http://host.docker.internal:3000/api/executions/{{ $json.execution_log_id }}/callback',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] },
        sendBody: true,
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify($json) }}',
        options: { timeout: 30000 },
      },
    },
    {
      id: nodeId(wi, 8),
      name: logSuccessName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1780, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, completed_at) VALUES ('execute', '{{ $workflow.id }}', 'Phase 05 — EXECUTE', '{{ $execution.id }}', 'success', NOW())`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 9),
      name: errUpdateName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1120, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `UPDATE execution_logs SET status = 'failed' WHERE id = '{{ $("${webhookName}").first().json.body.execution_log_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 10),
      name: errAuditName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1340, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value, metadata) VALUES ('execute_error', 'execution_log', '{{ $("${webhookName}").first().json.body.execution_log_id }}', 'execute', 'n8n', '{}'::jsonb, '{"status": "failed"}'::jsonb, '{"execution_id": "{{ $execution.id }}"}'::jsonb)`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 11),
      name: errLogName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1560, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, error_message, completed_at) VALUES ('execute', '{{ $workflow.id }}', 'Phase 05 — EXECUTE', '{{ $execution.id }}', 'error', 'Workflow execution error', NOW())`,
        options: {},
      },
    },
  ];

  const connections = {
    [webhookName]: { main: [[{ node: fetchName, type: 'main', index: 0 }]] },
    [fetchName]: { main: [[{ node: buildName, type: 'main', index: 0 }]] },
    [buildName]: { main: [[{ node: writeName, type: 'main', index: 0 }]] },
    [writeName]: { main: [[{ node: sshName, type: 'main', index: 0 }]] },
    [sshName]: {
      main: [
        [{ node: parseName, type: 'main', index: 0 }],
        [{ node: errUpdateName, type: 'main', index: 0 }],
      ],
    },
    [parseName]: { main: [[{ node: callbackName, type: 'main', index: 0 }]] },
    [callbackName]: { main: [[{ node: logSuccessName, type: 'main', index: 0 }]] },
    [errUpdateName]: { main: [[{ node: errAuditName, type: 'main', index: 0 }]] },
    [errAuditName]: { main: [[{ node: errLogName, type: 'main', index: 0 }]] },
  };

  return { name: 'Phase 05 — EXECUTE', nodes, connections };
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORKFLOW 4: Phase 06 — MONITOR
// ═══════════════════════════════════════════════════════════════════════════════
function buildMonitorWorkflow(wi) {
  const webhookName = 'Webhook — Monitor';
  const fetchName = 'Fetch Execution Data';
  const buildName = 'Build Monitor Prompt';
  const writeName = 'Write Prompt File';
  const sshName = 'SSH — Claude CLI Monitor';
  const parseName = 'Parse Claude Output';
  const callbackName = 'HTTP — Callback to Next.js';
  const logSuccessName = 'Log n8n Run Success';
  const errUpdateName = 'On Error — Update Failed';
  const errAuditName = 'On Error — Log Audit';
  const errLogName = 'On Error — Log n8n Run';

  const nodes = [
    {
      id: nodeId(wi, 1),
      name: webhookName,
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [240, 300],
      webhookId: 'monitor',
      parameters: { path: 'monitor', httpMethod: 'POST', responseMode: 'onReceived', options: { rawBody: false } },
    },
    {
      id: nodeId(wi, 2),
      name: fetchName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [460, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `SELECT el.id as execution_log_id, el.playbook_id, ep.submission_id,
  el.total_spend_usd, el.status,
  COALESCE((SELECT json_agg(json_build_object(
    'step_id', ea.step_id, 'action_taken', ea.action_taken, 'result', ea.result,
    'artifacts', ea.artifacts, 'cost_usd', ea.cost_usd
  )) FROM execution_actions ea WHERE ea.execution_log_id = el.id), '[]') AS actions
FROM execution_logs el
JOIN execution_playbooks ep ON ep.id = el.playbook_id
WHERE el.id = '{{ $('${webhookName}').first().json.body.execution_log_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 3),
      name: buildName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [680, 300],
      parameters: { jsCode: buildMonitorPromptCode(webhookName, fetchName) },
    },
    {
      id: nodeId(wi, 4),
      name: writeName,
      type: 'n8n-nodes-base.executeCommand',
      typeVersion: 1,
      position: [900, 300],
      parameters: {
        command: `={{ "echo '" + $json.prompt_base64 + "' | base64 -d > /data/shared/monitor_prompt_" + $json.execution_log_id + ".txt" }}`,
      },
    },
    {
      id: nodeId(wi, 5),
      name: sshName,
      type: 'n8n-nodes-base.ssh',
      typeVersion: 1,
      position: [1120, 300],
      credentials: { sshPassword: SSH_CRED },
      parameters: {
        command: `={{ "& 'C:\\\\PROGRA~1\\\\Git\\\\bin\\\\bash.exe' '/c/scripts/claude-extract.sh' '/c/host-n8n-supabase/shared/monitor_prompt_" + $('${buildName}').first().json.execution_log_id + ".txt'" }}`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 6),
      name: parseName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [1340, 300],
      parameters: { jsCode: buildParseCodeMonitor(sshName, buildName) },
    },
    {
      id: nodeId(wi, 7),
      name: callbackName,
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4,
      position: [1560, 300],
      parameters: {
        method: 'POST',
        url: '=http://host.docker.internal:3000/api/executions/{{ $json.execution_log_id }}/monitor/callback',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] },
        sendBody: true,
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify($json) }}',
        options: { timeout: 30000 },
      },
    },
    {
      id: nodeId(wi, 8),
      name: logSuccessName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1780, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, completed_at) VALUES ('monitor', '{{ $workflow.id }}', 'Phase 06 — MONITOR', '{{ $execution.id }}', 'success', NOW())`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 9),
      name: errUpdateName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1120, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `UPDATE execution_logs SET status = 'failed' WHERE id = '{{ $("${webhookName}").first().json.body.execution_log_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 10),
      name: errAuditName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1340, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value, metadata) VALUES ('monitor_error', 'execution_log', '{{ $("${webhookName}").first().json.body.execution_log_id }}', 'monitor', 'n8n', '{}'::jsonb, '{"status": "failed"}'::jsonb, '{"execution_id": "{{ $execution.id }}"}'::jsonb)`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 11),
      name: errLogName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1560, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, error_message, completed_at) VALUES ('monitor', '{{ $workflow.id }}', 'Phase 06 — MONITOR', '{{ $execution.id }}', 'error', 'Workflow execution error', NOW())`,
        options: {},
      },
    },
  ];

  const connections = {
    [webhookName]: { main: [[{ node: fetchName, type: 'main', index: 0 }]] },
    [fetchName]: { main: [[{ node: buildName, type: 'main', index: 0 }]] },
    [buildName]: { main: [[{ node: writeName, type: 'main', index: 0 }]] },
    [writeName]: { main: [[{ node: sshName, type: 'main', index: 0 }]] },
    [sshName]: {
      main: [
        [{ node: parseName, type: 'main', index: 0 }],
        [{ node: errUpdateName, type: 'main', index: 0 }],
      ],
    },
    [parseName]: { main: [[{ node: callbackName, type: 'main', index: 0 }]] },
    [callbackName]: { main: [[{ node: logSuccessName, type: 'main', index: 0 }]] },
    [errUpdateName]: { main: [[{ node: errAuditName, type: 'main', index: 0 }]] },
    [errAuditName]: { main: [[{ node: errLogName, type: 'main', index: 0 }]] },
  };

  return { name: 'Phase 06 — MONITOR', nodes, connections };
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORKFLOW 5: Phase 07 — DIAGNOSE
// ═══════════════════════════════════════════════════════════════════════════════
function buildDiagnoseWorkflow(wi) {
  const webhookName = 'Webhook — Diagnose';
  const fetchName = 'Fetch Performance Data';
  const buildName = 'Build Diagnosis Prompt';
  const writeName = 'Write Prompt File';
  const sshName = 'SSH — Claude CLI Diagnose';
  const parseName = 'Parse Claude Output';
  const callbackName = 'HTTP — Callback to Next.js';
  const logSuccessName = 'Log n8n Run Success';
  const errUpdateName = 'On Error — Update Failed';
  const errAuditName = 'On Error — Log Audit';
  const errLogName = 'On Error — Log n8n Run';

  const nodes = [
    {
      id: nodeId(wi, 1),
      name: webhookName,
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [240, 300],
      webhookId: 'diagnose',
      parameters: { path: 'diagnose', httpMethod: 'POST', responseMode: 'onReceived', options: { rawBody: false } },
    },
    {
      id: nodeId(wi, 2),
      name: fetchName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [460, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `SELECT pr.id as performance_report_id, pr.execution_log_id, pr.classification, pr.data_completeness,
  ep.submission_id,
  COALESCE((SELECT json_agg(json_build_object('metric_name', pm.metric_name, 'value', pm.value, 'expected_value', pm.expected_value, 'unit', pm.unit, 'statistically_significant', pm.statistically_significant)) FROM performance_metrics pm WHERE pm.report_id = pr.id), '[]') AS metrics,
  COALESCE((SELECT json_agg(json_build_object('source', qs.source, 'content', qs.content, 'sentiment', qs.sentiment, 'objection_type', qs.objection_type)) FROM qualitative_signals qs WHERE qs.report_id = pr.id), '[]') AS signals,
  COALESCE((SELECT json_agg(json_build_object('indicator_name', si.indicator_name, 'current_value', si.current_value, 'previous_value', si.previous_value, 'trend', si.trend)) FROM slow_burn_indicators si WHERE si.report_id = pr.id), '[]') AS indicators
FROM performance_reports pr
JOIN execution_logs el ON el.id = pr.execution_log_id
JOIN execution_playbooks ep ON ep.id = el.playbook_id
WHERE pr.id = '{{ $('${webhookName}').first().json.body.performance_report_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 3),
      name: buildName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [680, 300],
      parameters: { jsCode: buildDiagnosePromptCode(webhookName, fetchName) },
    },
    {
      id: nodeId(wi, 4),
      name: writeName,
      type: 'n8n-nodes-base.executeCommand',
      typeVersion: 1,
      position: [900, 300],
      parameters: {
        command: `={{ "echo '" + $json.prompt_base64 + "' | base64 -d > /data/shared/diagnose_prompt_" + $json.performance_report_id + ".txt" }}`,
      },
    },
    {
      id: nodeId(wi, 5),
      name: sshName,
      type: 'n8n-nodes-base.ssh',
      typeVersion: 1,
      position: [1120, 300],
      credentials: { sshPassword: SSH_CRED },
      parameters: {
        command: `={{ "& 'C:\\\\PROGRA~1\\\\Git\\\\bin\\\\bash.exe' '/c/scripts/claude-extract.sh' '/c/host-n8n-supabase/shared/diagnose_prompt_" + $('${buildName}').first().json.performance_report_id + ".txt'" }}`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 6),
      name: parseName,
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [1340, 300],
      parameters: { jsCode: buildParseCodeDiagnose(sshName, buildName) },
    },
    {
      id: nodeId(wi, 7),
      name: callbackName,
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4,
      position: [1560, 300],
      parameters: {
        method: 'POST',
        url: '=http://host.docker.internal:3000/api/executions/{{ $json.execution_log_id }}/diagnose/callback',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] },
        sendBody: true,
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify($json) }}',
        options: { timeout: 30000 },
      },
    },
    {
      id: nodeId(wi, 8),
      name: logSuccessName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1780, 300],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, completed_at) VALUES ('diagnose', '{{ $workflow.id }}', 'Phase 07 — DIAGNOSE', '{{ $execution.id }}', 'success', NOW())`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 9),
      name: errUpdateName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1120, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `UPDATE performance_reports SET data_completeness = 'minimal' WHERE id = '{{ $("${webhookName}").first().json.body.performance_report_id }}'`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 10),
      name: errAuditName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1340, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value, metadata) VALUES ('diagnose_error', 'performance_report', '{{ $("${webhookName}").first().json.body.performance_report_id }}', 'diagnose', 'n8n', '{}'::jsonb, '{"status": "failed"}'::jsonb, '{"execution_id": "{{ $execution.id }}"}'::jsonb)`,
        options: {},
      },
    },
    {
      id: nodeId(wi, 11),
      name: errLogName,
      type: 'n8n-nodes-base.postgres',
      typeVersion: 2,
      position: [1560, 540],
      credentials: { postgres: POSTGRES_CRED },
      parameters: {
        operation: 'executeQuery',
        query: `INSERT INTO n8n_workflow_runs (stage, n8n_workflow_id, n8n_workflow_name, n8n_execution_id, status, error_message, completed_at) VALUES ('diagnose', '{{ $workflow.id }}', 'Phase 07 — DIAGNOSE', '{{ $execution.id }}', 'error', 'Workflow execution error', NOW())`,
        options: {},
      },
    },
  ];

  const connections = {
    [webhookName]: { main: [[{ node: fetchName, type: 'main', index: 0 }]] },
    [fetchName]: { main: [[{ node: buildName, type: 'main', index: 0 }]] },
    [buildName]: { main: [[{ node: writeName, type: 'main', index: 0 }]] },
    [writeName]: { main: [[{ node: sshName, type: 'main', index: 0 }]] },
    [sshName]: {
      main: [
        [{ node: parseName, type: 'main', index: 0 }],
        [{ node: errUpdateName, type: 'main', index: 0 }],
      ],
    },
    [parseName]: { main: [[{ node: callbackName, type: 'main', index: 0 }]] },
    [callbackName]: { main: [[{ node: logSuccessName, type: 'main', index: 0 }]] },
    [errUpdateName]: { main: [[{ node: errAuditName, type: 'main', index: 0 }]] },
    [errAuditName]: { main: [[{ node: errLogName, type: 'main', index: 0 }]] },
  };

  return { name: 'Phase 07 — DIAGNOSE', nodes, connections };
}

// ═══════════════════════════════════════════════════════════════════════════════
// PROMPT BUILDERS (Code node jsCode strings)
// ═══════════════════════════════════════════════════════════════════════════════

function buildResearchPromptCode(webhookName, fetchName) {
  return `const data = $('${fetchName}').first().json;
const submissionId = data.submission_id;
const url = data.url || 'unknown';
const gaps = typeof data.researchable_gaps === 'string' ? JSON.parse(data.researchable_gaps) : (data.researchable_gaps || []);

if (!gaps || gaps.length === 0) {
  return [{ json: { submission_id: submissionId, error: true, error_message: 'No researchable gaps found for this submission' } }];
}

const gapsList = gaps.map((g, i) => {
  return (i + 1) + '. [Gap ID: ' + g.id + '] Stage: ' + g.stage + ' | Severity: ' + g.severity + '/5 | Researchability: ' + g.researchability + '\\n   Description: ' + g.description;
}).join('\\n\\n');

const prompt = \`You are a Research Agent for an autonomous business idea testing pipeline. Your job is to find credible sources that address specific knowledge gaps identified during gap analysis.

## Source URL
\${url}

## Researchable Gaps

\${gapsList}

## Instructions

For EACH gap listed above, search the web and find 2-5 credible sources that address the gap. Evaluate each source for credibility using these dimensions:
- verifiable_outcomes (0-1): Does the source cite specific, verifiable results?
- practitioner_indicators (0-1): Is the author a practitioner with real experience?
- cross_source_corroboration (0-1): Do multiple independent sources confirm this?
- recency (0-1): How recent and relevant is the information?
- engagement_quality (0-1): Quality of community engagement/discussion

For each source, determine gap_coverage: "full" (completely addresses the gap), "partial" (addresses part of it), "tangential" (loosely related), or "none".

Note any conflicts between sources and provide synthesis notes summarizing your findings for each gap.

## Output Format

Return ONLY a JSON object (no markdown fences):
{
  "dossiers": [
    {
      "gap_id": "<uuid of the gap>",
      "sources": [
        {
          "url": "https://...",
          "creator": "Author or channel name",
          "platform": "youtube|reddit|blog|forum|other",
          "relevant_excerpt": "Key excerpt that addresses the gap (max 500 chars)",
          "credibility_score": 0.8,
          "credibility_breakdown": {
            "verifiable_outcomes": 0.8,
            "practitioner_indicators": 0.7,
            "cross_source_corroboration": 0.9,
            "recency": 0.6,
            "engagement_quality": 0.7
          },
          "gap_coverage": "full|partial|tangential|none"
        }
      ],
      "conflicts": [],
      "synthesis_notes": "Summary of what was found...",
      "overall_coverage": "full|partial|minimal|none",
      "time_spent_seconds": 30
    }
  ]
}\`;

const encoded = Buffer.from(prompt).toString('base64');

return [{
  json: {
    submission_id: submissionId,
    prompt_base64: encoded
  }
}];`;
}

function buildSynthesizePromptCode(webhookName, fetchName) {
  return `const data = $('${fetchName}').first().json;
const submissionId = data.submission_id;
const url = data.url || 'unknown';
const processes = typeof data.processes_data === 'string' ? JSON.parse(data.processes_data) : (data.processes_data || []);
const research = typeof data.research_data === 'string' ? JSON.parse(data.research_data) : (data.research_data || []);

const processesText = processes.map((p, i) => {
  const stepsText = (p.steps || []).map((s, si) => '  ' + (si + 1) + '. ' + s.title + ': ' + s.instruction).join('\\n');
  const toolsText = (p.tools || []).map(t => '  - ' + t.tool_name + ' (' + t.purpose + ')' + (t.is_required ? ' [Required]' : '')).join('\\n');
  const gapsText = (p.gaps || []).map(g => '  - [' + g.severity + '/5] ' + g.stage + ': ' + g.description + ' (' + g.status + ')').join('\\n');
  return '### Process ' + (i + 1) + ': ' + p.name + '\\nCategory: ' + p.category + ' | Goal: ' + p.goal + ' | Depth: ' + p.depth_score + '\\n\\nSteps:\\n' + (stepsText || '  None') + '\\n\\nTools:\\n' + (toolsText || '  None') + '\\n\\nGaps:\\n' + (gapsText || '  None');
}).join('\\n\\n');

const researchText = research.map(r => '- Gap ' + r.gap_id + ': Coverage=' + r.overall_coverage + ' | Notes: ' + (r.synthesis_notes || 'N/A')).join('\\n');

const prompt = \`You are a Synthesis Agent for an autonomous business idea testing pipeline. Your job is to create a concrete execution playbook from processes, gap analysis, and research findings.

## Source URL
\${url}

## Extracted Processes

\${processesText || 'No processes available.'}

## Research Findings

\${researchText || 'No research data available.'}

## Instructions

Create an execution playbook that:
1. Defines concrete, ordered steps to test this business idea
2. Each step must specify tools required, automation tier (full/semi/manual), success criteria, estimated cost, estimated hours, fallback plan, dependencies, and data handling
3. Design a Minimum Viable Test (MVT) — the smallest, cheapest experiment to validate the core assumption
4. Set budget and time constraints
5. Define clear abandon criteria

For automation_tier:
- "full": Can be completely automated by n8n/code
- "semi": Requires some human input but mostly automated
- "manual": Must be done by a human

## Output Format

Return ONLY a JSON object (no markdown fences):
{
  "playbook": {
    "steps": [
      {
        "step_number": 1,
        "action": "Specific action description",
        "tools_required": ["tool1", "tool2"],
        "automation_tier": "full|semi|manual",
        "success_criteria": "Measurable criterion",
        "estimated_cost_usd": 0,
        "estimated_hours": 2,
        "fallback": "What to do if this step fails",
        "dependencies": [],
        "data_handling": "none|anonymize|encrypt|delete_after"
      }
    ],
    "mvt": {
      "core_assumption": "The main hypothesis being tested",
      "test_type": "landing_page|survey|ad_test|prototype|outreach|other",
      "success_threshold": "e.g., 5% conversion rate",
      "failure_threshold": "e.g., <1% conversion rate",
      "estimated_cost_usd": 50,
      "estimated_hours": 10,
      "mvt_score": 7,
      "step_numbers": [1, 2]
    },
    "budget_cap_usd": 200,
    "time_budget_days": 14,
    "abandon_criteria": {
      "max_iterations": 3,
      "max_total_spend_usd": 500,
      "max_wall_clock_days": 30,
      "zero_signal_after_mvt": true,
      "declining_trend_iterations": 3,
      "core_assumption_miss_multiplier": 3
    }
  }
}\`;

const encoded = Buffer.from(prompt).toString('base64');

return [{
  json: {
    submission_id: submissionId,
    prompt_base64: encoded
  }
}];`;
}

function buildExecutePromptCode(webhookName, fetchName) {
  return `const data = $('${fetchName}').first().json;
const executionLogId = data.execution_log_id;
const playbookId = data.playbook_id;
const submissionId = data.submission_id;
const budgetCap = data.budget_cap_usd || 200;
const timeBudget = data.time_budget_days || 14;
const steps = typeof data.steps === 'string' ? JSON.parse(data.steps) : (data.steps || []);

const stepsText = steps.map(s => {
  return s.step_number + '. **' + s.action + '**\\n   Tools: ' + JSON.stringify(s.tools_required || []) + '\\n   Automation: ' + s.automation_tier + '\\n   Success Criteria: ' + s.success_criteria + '\\n   Est. Cost: $' + (s.estimated_cost_usd || 0) + '\\n   Fallback: ' + (s.fallback || 'N/A') + '\\n   Dependencies: ' + JSON.stringify(s.dependencies || []) + '\\n   Data Handling: ' + (s.data_handling || 'none');
}).join('\\n\\n');

const prompt = \`You are an Execution Agent for an autonomous business idea testing pipeline. Your job is to simulate executing each playbook step and report realistic results.

## Execution Context
- Execution Log ID: \${executionLogId}
- Playbook ID: \${playbookId}
- Budget Cap: $\${budgetCap}
- Time Budget: \${timeBudget} days

## Playbook Steps

\${stepsText || 'No steps defined.'}

## Instructions

For each step in the playbook:
1. Simulate executing the step based on its action description, tools, and automation tier
2. Report what action was taken, any parameters used, artifacts produced, and the result
3. Track costs and duration realistically
4. If a step fails, use the fallback strategy
5. Respect dependency ordering — skip steps whose dependencies failed
6. Stay within the budget cap

Result values: "success" (completed as planned), "partial" (partially completed), "failed" (could not complete), "skipped" (dependency not met), "blocked" (needs human intervention)

## Output Format

Return ONLY a JSON object (no markdown fences):
{
  "actions": [
    {
      "step_id": "<uuid of the playbook step>",
      "action_taken": "Description of what was done",
      "parameters": {},
      "artifacts": [],
      "result": "success|partial|failed|skipped|blocked",
      "error_detail": null,
      "cost_usd": 0,
      "duration_seconds": 60,
      "pii_handled": false
    }
  ],
  "completed": true,
  "total_spend_usd": 0
}\`;

const encoded = Buffer.from(prompt).toString('base64');

return [{
  json: {
    execution_log_id: executionLogId,
    playbook_id: playbookId,
    submission_id: submissionId,
    prompt_base64: encoded
  }
}];`;
}

function buildMonitorPromptCode(webhookName, fetchName) {
  return `const data = $('${fetchName}').first().json;
const executionLogId = data.execution_log_id;
const playbookId = data.playbook_id;
const submissionId = data.submission_id;
const totalSpend = data.total_spend_usd || 0;
const status = data.status || 'unknown';
const actions = typeof data.actions === 'string' ? JSON.parse(data.actions) : (data.actions || []);

const actionsText = actions.map((a, i) => {
  return (i + 1) + '. Action: ' + a.action_taken + '\\n   Result: ' + a.result + '\\n   Cost: $' + (a.cost_usd || 0) + '\\n   Artifacts: ' + JSON.stringify(a.artifacts || []);
}).join('\\n\\n');

const prompt = \`You are a Monitoring Agent for an autonomous business idea testing pipeline. Your job is to evaluate execution results and produce a performance assessment.

## Execution Context
- Execution Log ID: \${executionLogId}
- Playbook ID: \${playbookId}
- Total Spend: $\${totalSpend}
- Execution Status: \${status}

## Execution Actions

\${actionsText || 'No actions recorded.'}

## Instructions

Evaluate the execution results and produce a comprehensive performance report:

1. **Observation Window**: Determine the time window and whether sufficient data has been collected
2. **Quantitative Metrics**: Extract or infer measurable metrics from the execution results. Include expected values based on the playbook success criteria. Note sample sizes and statistical significance.
3. **Qualitative Signals**: Identify any qualitative feedback from emails, comments, DMs, surveys, etc.
4. **Slow Burn Indicators**: Track trends that may take time to manifest — engagement growth, word-of-mouth, repeat interest
5. **Data Completeness**: Rate as "full" (all data available), "partial" (some gaps), "minimal" (very little data)
6. **Classification**: Rate the overall result:
   - "not_enough_data": Cannot make a determination yet
   - "not_working": Clear failure signals
   - "ambiguous": Mixed signals, needs more time/data
   - "working": Clear positive signals

## Output Format

Return ONLY a JSON object (no markdown fences):
{
  "observation_window": {
    "start": "2026-03-01T00:00:00Z",
    "end": "2026-03-05T00:00:00Z",
    "sufficient": true
  },
  "quantitative_metrics": [
    {
      "metric_name": "conversion_rate",
      "value": 2.5,
      "expected_value": 5,
      "unit": "percent|count|usd|ratio",
      "sample_size": 100,
      "statistically_significant": false
    }
  ],
  "qualitative_signals": [
    {
      "source": "email_reply|comment|dm|survey|other",
      "content": "Description of the signal",
      "sentiment": "positive|neutral|negative"
    }
  ],
  "slow_burn_indicators": [
    {
      "indicator_name": "weekly_signups",
      "current_value": 5,
      "previous_value": 3,
      "trend": "up|flat|down|insufficient_data"
    }
  ],
  "data_completeness": "full|partial|minimal",
  "classification": "not_enough_data|not_working|ambiguous|working"
}\`;

const encoded = Buffer.from(prompt).toString('base64');

return [{
  json: {
    execution_log_id: executionLogId,
    playbook_id: playbookId,
    submission_id: submissionId,
    prompt_base64: encoded
  }
}];`;
}

function buildDiagnosePromptCode(webhookName, fetchName) {
  return `const data = $('${fetchName}').first().json;
const performanceReportId = data.performance_report_id;
const executionLogId = data.execution_log_id;
const submissionId = data.submission_id;
const classification = data.classification || 'unknown';
const dataCompleteness = data.data_completeness || 'unknown';
const metrics = typeof data.metrics === 'string' ? JSON.parse(data.metrics) : (data.metrics || []);
const signals = typeof data.signals === 'string' ? JSON.parse(data.signals) : (data.signals || []);
const indicators = typeof data.indicators === 'string' ? JSON.parse(data.indicators) : (data.indicators || []);

const metricsText = metrics.map(m => '- ' + m.metric_name + ': ' + m.value + ' (expected: ' + m.expected_value + ') ' + m.unit + (m.statistically_significant ? ' [Significant]' : ' [Not Significant]')).join('\\n');
const signalsText = signals.map(s => '- [' + s.sentiment + '] ' + s.source + ': ' + s.content + (s.objection_type ? ' (Objection: ' + s.objection_type + ')' : '')).join('\\n');
const indicatorsText = indicators.map(i => '- ' + i.indicator_name + ': ' + i.previous_value + ' -> ' + i.current_value + ' (Trend: ' + i.trend + ')').join('\\n');

const prompt = \`You are a Diagnosis Agent for an autonomous business idea testing pipeline. Your job is to analyze performance data and recommend the next action.

## Performance Report Context
- Performance Report ID: \${performanceReportId}
- Execution Log ID: \${executionLogId}
- Current Classification: \${classification}
- Data Completeness: \${dataCompleteness}

## Quantitative Metrics

\${metricsText || 'No metrics available.'}

## Qualitative Signals

\${signalsText || 'No qualitative signals.'}

## Slow Burn Indicators

\${indicatorsText || 'No slow burn indicators.'}

## Instructions

Analyze the performance data and produce a diagnosis:

1. **Classification**: Independently classify the results as "working", "partial", "not_working", or "insufficient_data"
2. **Recommendation**: What should happen next?
   - "tweak": Minor adjustments to the current approach (modify step parameters, adjust targeting, etc.)
   - "pivot": Significant change in strategy (different audience, different channel, different value prop)
   - "research": Need more information before deciding (go back to RESEARCH phase)
   - "abandon": The idea is not viable — cut losses
3. **Regression Detection**: Has performance gotten worse compared to previous iterations?
4. **Is Final**: Should this be the last iteration? (true if we should either scale up or abandon)
5. **Hypotheses**: Generate hypotheses about why results look the way they do. Include evidence for and against each.
6. **Change Request**: If recommending tweak or pivot, specify concrete changes to make.

## Output Format

Return ONLY a JSON object (no markdown fences):
{
  "classification": "working|partial|not_working|insufficient_data",
  "recommendation": "tweak|pivot|research|abandon",
  "regression_detected": false,
  "is_final": false,
  "hypotheses": [
    {
      "description": "Hypothesis about why results look this way",
      "confidence": 0.7,
      "evidence_for": ["Supporting evidence 1"],
      "evidence_against": ["Counter evidence 1"]
    }
  ],
  "change_request": {
    "changes": [
      {
        "change_type": "modify|add|remove|replace",
        "description": "What to change",
        "rationale": "Why this change should help"
      }
    ]
  }
}\`;

const encoded = Buffer.from(prompt).toString('base64');

return [{
  json: {
    performance_report_id: performanceReportId,
    execution_log_id: executionLogId,
    submission_id: submissionId,
    prompt_base64: encoded
  }
}];`;
}

// ═══════════════════════════════════════════════════════════════════════════════
// PARSE CODE BUILDERS
// ═══════════════════════════════════════════════════════════════════════════════

function buildParseCode(sshNodeName, buildNodeName, idField, resultField, phase) {
  return `const stdout = ($('${sshNodeName}').first().json.stdout || '').trim();
const ${idField} = $('${buildNodeName}').first().json.${idField};

try {
  const outer = JSON.parse(stdout);

  if (outer.is_error || outer.subtype === 'error_max_turns' || !outer.result) {
    return [{
      json: {
        ${idField},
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
      ${idField},
      ${resultField}: parsed.${resultField} || parsed,
      metadata,
      raw_length: stdout.length
    }
  }];
} catch (e) {
  return [{
    json: {
      ${idField},
      error: true,
      error_message: 'Parse failed: ' + e.message,
      raw_output_preview: stdout.substring(0, 500)
    }
  }];
}`;
}

function buildParseCodeExecution(sshNodeName, buildNodeName) {
  return `const stdout = ($('${sshNodeName}').first().json.stdout || '').trim();
const executionLogId = $('${buildNodeName}').first().json.execution_log_id;
const playbookId = $('${buildNodeName}').first().json.playbook_id;
const submissionId = $('${buildNodeName}').first().json.submission_id;

try {
  const outer = JSON.parse(stdout);

  if (outer.is_error || outer.subtype === 'error_max_turns' || !outer.result) {
    return [{
      json: {
        execution_log_id: executionLogId,
        playbook_id: playbookId,
        submission_id: submissionId,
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
      execution_log_id: executionLogId,
      playbook_id: playbookId,
      submission_id: submissionId,
      actions: parsed.actions || [],
      completed: parsed.completed || false,
      total_spend_usd: parsed.total_spend_usd || 0,
      metadata,
      raw_length: stdout.length
    }
  }];
} catch (e) {
  return [{
    json: {
      execution_log_id: executionLogId,
      playbook_id: playbookId,
      submission_id: submissionId,
      error: true,
      error_message: 'Parse failed: ' + e.message,
      raw_output_preview: stdout.substring(0, 500)
    }
  }];
}`;
}

function buildParseCodeMonitor(sshNodeName, buildNodeName) {
  return `const stdout = ($('${sshNodeName}').first().json.stdout || '').trim();
const executionLogId = $('${buildNodeName}').first().json.execution_log_id;
const playbookId = $('${buildNodeName}').first().json.playbook_id;
const submissionId = $('${buildNodeName}').first().json.submission_id;

try {
  const outer = JSON.parse(stdout);

  if (outer.is_error || outer.subtype === 'error_max_turns' || !outer.result) {
    return [{
      json: {
        execution_log_id: executionLogId,
        playbook_id: playbookId,
        submission_id: submissionId,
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
      execution_log_id: executionLogId,
      playbook_id: playbookId,
      submission_id: submissionId,
      performance_report: parsed,
      metadata,
      raw_length: stdout.length
    }
  }];
} catch (e) {
  return [{
    json: {
      execution_log_id: executionLogId,
      playbook_id: playbookId,
      submission_id: submissionId,
      error: true,
      error_message: 'Parse failed: ' + e.message,
      raw_output_preview: stdout.substring(0, 500)
    }
  }];
}`;
}

function buildParseCodeDiagnose(sshNodeName, buildNodeName) {
  return `const stdout = ($('${sshNodeName}').first().json.stdout || '').trim();
const performanceReportId = $('${buildNodeName}').first().json.performance_report_id;
const executionLogId = $('${buildNodeName}').first().json.execution_log_id;
const submissionId = $('${buildNodeName}').first().json.submission_id;

try {
  const outer = JSON.parse(stdout);

  if (outer.is_error || outer.subtype === 'error_max_turns' || !outer.result) {
    return [{
      json: {
        performance_report_id: performanceReportId,
        execution_log_id: executionLogId,
        submission_id: submissionId,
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
      performance_report_id: performanceReportId,
      execution_log_id: executionLogId,
      submission_id: submissionId,
      diagnosis: parsed,
      metadata,
      raw_length: stdout.length
    }
  }];
} catch (e) {
  return [{
    json: {
      performance_report_id: performanceReportId,
      execution_log_id: executionLogId,
      submission_id: submissionId,
      error: true,
      error_message: 'Parse failed: ' + e.message,
      raw_output_preview: stdout.substring(0, 500)
    }
  }];
}`;
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN — Generate SQL and execute
// ═══════════════════════════════════════════════════════════════════════════════

async function main() {
  console.log('Creating 5 pipeline workflows (Phase 03-07)...\n');

  const workflows = buildWorkflows();
  const sqlStatements = [];
  const workflowIds = [];

  for (const wf of workflows) {
    const id = shortId();
    const versionId = randomUUID();
    workflowIds.push({ id, name: wf.name });

    const nodesJson = JSON.stringify(wf.nodes).replace(/'/g, "''");
    const connectionsJson = JSON.stringify(wf.connections).replace(/'/g, "''");

    // Insert workflow_entity
    sqlStatements.push(`
INSERT INTO workflow_entity (id, name, active, nodes, connections, "createdAt", "updatedAt", settings, "staticData", "triggerCount", "versionId", meta)
VALUES ('${id}', '${wf.name}', true, '${nodesJson}'::json, '${connectionsJson}'::json, NOW(), NOW(), '{}'::json, NULL, 0, '${versionId}', NULL);
`);

    // Insert workflow_history
    sqlStatements.push(`
INSERT INTO workflow_history ("versionId", "workflowId", authors, "createdAt", "updatedAt", nodes, connections, name)
VALUES ('${versionId}', '${id}', 'Core Controller', NOW(), NOW(), '${nodesJson}'::json, '${connectionsJson}'::json, '${wf.name}');
`);

    // Set activeVersionId (FK requires workflow_history row to exist first)
    sqlStatements.push(`
UPDATE workflow_entity SET "activeVersionId" = '${versionId}' WHERE id = '${id}';
`);

    // Insert shared_workflow (owner access)
    sqlStatements.push(`
INSERT INTO shared_workflow ("workflowId", "projectId", role, "createdAt", "updatedAt")
VALUES ('${id}', '${PROJECT_ID}', 'workflow:owner', NOW(), NOW());
`);

    console.log(`  Prepared: ${wf.name} (id=${id}, version=${versionId})`);
  }

  const fullSql = sqlStatements.join('\n');
  const tmpFile = join(process.env.TEMP || '/tmp', 'create-pipeline-workflows.sql');

  writeFileSync(tmpFile, fullSql, 'utf-8');
  console.log(`\nSQL written to ${tmpFile} (${fullSql.length} bytes)`);

  try {
    // Copy SQL into container
    execSync(`docker cp "${tmpFile}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/create-pipeline-workflows.sql`, {
      encoding: 'utf-8',
    });

    // Execute SQL
    const result = execSync(
      'docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/create-pipeline-workflows.sql',
      { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 },
    );
    console.log('\nSQL execution output:');
    console.log(result);

    // Verify workflows were created
    const verify = execSync(
      `docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "SELECT id, name, active, \\"activeVersionId\\" IS NOT NULL as has_version FROM workflow_entity WHERE name LIKE 'Phase 0%' ORDER BY name"`,
      { encoding: 'utf-8' },
    );
    console.log('Verification:');
    console.log(verify);

    // Restart n8n to load new workflows
    console.log('Restarting n8n...');
    execSync('docker restart n8n', { encoding: 'utf-8' });
    console.log('n8n restarted successfully. Workflows should be available shortly.');

    console.log('\n=== Summary ===');
    for (const wf of workflowIds) {
      console.log(`  ${wf.name}: ${wf.id}`);
    }
    console.log('\nAll 5 workflows created and activated.');

  } catch (err) {
    console.error('Failed to create workflows:', err.stderr || err.message);
    console.log(`SQL file at: ${tmpFile}`);
    process.exit(1);
  }
}

main();
