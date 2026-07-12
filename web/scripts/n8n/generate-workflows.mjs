/**
 * Generates the 3 consolidated n8n pipeline workflows:
 *
 *   1. INGEST v3            — webhook `ingest`; keeps yt-dlp + extraction-prompt
 *                             build in n8n, but every Postgres node is replaced
 *                             by an HTTP call to the Next.js app.
 *   2. Claude Phase Runner  — one generic workflow at webhook `claude-phase`
 *                             serving phases 02–08 (see webhook-client.ts for
 *                             the payload contract).
 *   3. Pipeline Heartbeat   — Schedule Trigger (every 5 min) → POST to the
 *                             app's scheduler tick endpoint.
 *
 * Output: <repo-root>/n8n-workflows/{ingest-v3,claude-phase-runner,pipeline-heartbeat}.json
 * All written with active:false — activation happens at cutover.
 *
 * Node JS is read from web/scripts/n8n-nodes/ at generation time (n8n Code
 * nodes cannot require local files, so the code is embedded verbatim).
 *
 * Secrets:
 *   - Claude Phase Runner needs no baked-in secret — callback_url/callback_secret
 *     arrive in the webhook payload from the app (webhook-client.ts).
 *   - INGEST v3 HTTP nodes send X-Callback-Secret: __CALLBACK_SECRET__ and the
 *     Heartbeat sends X-Scheduler-Secret: __SCHEDULER_SECRET__. These
 *     placeholders stay in the committed JSON (no secrets in the repo) and are
 *     replaced from env (N8N_CALLBACK_SECRET / SCHEDULER_SECRET) at deploy time.
 *
 * CLI:
 *   node generate-workflows.mjs                  # generate + validate only
 *   node generate-workflows.mjs --deploy         # + create/update via n8n REST
 *                                                #   API (match by name, NEVER
 *                                                #   activates)
 *   node generate-workflows.mjs --activate <name># activate one workflow by
 *                                                #   name (cutover only)
 *
 * REST deploy follows web/src/lib/n8n/api-client.ts (X-N8N-API-KEY header,
 * N8N_API_BASE_URL / N8N_API_URL env, default http://localhost:5678/api/v1).
 */

import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { resolve, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import {
  webhookTrigger,
  codeNode,
  sshNode,
  httpNode,
  scheduleTrigger,
  connect,
  connectError,
  validateWorkflow,
} from './node-builders.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const NODES_DIR = resolve(__dirname, '..', 'n8n-nodes');
const OUTPUT_DIR = resolve(__dirname, '..', '..', '..', 'n8n-workflows');

// Must match APP_CALLBACK_BASE_URL in web/.env.local. Port 3001: this app is
// pinned there (`npm run dev -- -p 3001`) because another project's dev
// server holds 3000 on this machine.
const APP_BASE = process.env.APP_CALLBACK_BASE_URL ?? 'http://host.docker.internal:3001';
const N8N_RUNS_URL = `${APP_BASE}/api/internal/n8n-runs`;
const SCHEDULER_TICK_URL = `${APP_BASE}/api/scheduler/tick`;

// Deploy-time secret placeholders → env var supplying the real value
const SECRET_PLACEHOLDERS = {
  __CALLBACK_SECRET__: 'N8N_CALLBACK_SECRET',
  __SCHEDULER_SECRET__: 'SCHEDULER_SECRET',
};

const GIT_BASH = "C:\\\\PROGRA~1\\\\Git\\\\bin\\\\bash.exe";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function readNodeJs(filename) {
  return readFileSync(join(NODES_DIR, filename), 'utf-8');
}

/** Exact-string patch with a loud failure when the anchor drifts. */
function mustReplace(source, find, replacement, label) {
  if (!source.includes(find)) {
    throw new Error(
      `Patch anchor not found while building ${label}.\n` +
        `Expected to find:\n---\n${find}\n---\n` +
        `The source node file has probably changed — update generate-workflows.mjs.`,
    );
  }
  return source.replace(find, replacement);
}

// ═════════════════════════════════════════════════════════════════════════════
// WORKFLOW 1: INGEST v3
// ═════════════════════════════════════════════════════════════════════════════

function buildIngestV3() {
  const WF = 'INGEST v3';

  // Node names — several are load-bearing: the embedded node JS references
  // them via $('Name') (Webhook, Parse yt-dlp Output, Build Extraction Prompt).
  const WEBHOOK = 'Webhook';
  const SSH_YTDLP = 'SSH — yt-dlp Extract';
  const PARSE_YTDLP = 'Parse yt-dlp Output';
  const PERSIST_SD = 'HTTP — Persist Source Document';
  const BUILD_PROMPT = 'Build Extraction Prompt';
  const SSH_CLAUDE = 'SSH — Claude CLI';
  const PARSE_CLAUDE = 'Parse Claude Output';
  const CALLBACK = 'HTTP — Callback to Next.js';
  const LOG_RUN = 'HTTP — Log Run';
  const ERR = 'Build Error Payload';

  // ── Node code (read + patch at generation time) ──
  const parseYtdlpCode = readNodeJs('parse-ytdlp-output.js');

  // Build Extraction Prompt: unchanged except it now receives the
  // source-document HTTP response as $input and must forward
  // source_document_id (+ a timestamp for duration computation).
  let buildPromptCode = readNodeJs('build-extraction-prompt.js');
  buildPromptCode = mustReplace(
    buildPromptCode,
    "const webhook = $('Webhook').first().json.body;",
    "const webhook = $('Webhook').first().json.body;\n" +
      '// Input is the HTTP — Persist Source Document response ({ ok, source_document_id })\n' +
      'const sourceDoc = $input.first().json;',
    'Build Extraction Prompt (source_document_id input)',
  );
  buildPromptCode = mustReplace(
    buildPromptCode,
    'return [{ json: { prompt, submissionId: webhook.submission_id, promptPath } }];',
    'return [{ json: { prompt, submissionId: webhook.submission_id, promptPath, sourceDocumentId: sourceDoc.source_document_id, promptBuiltAt: Date.now() } }];',
    'Build Extraction Prompt (return payload)',
  );

  // Parse Claude Output: the "Update to Processing" and "Persist Source
  // Document" Postgres nodes no longer exist — both references now resolve
  // via Build Extraction Prompt.
  let parseClaudeCode = readNodeJs('parse-claude-output.js');
  parseClaudeCode = mustReplace(
    parseClaudeCode,
    "const startTime = new Date($('Update to Processing').first().json.processing_started_at || Date.now()).getTime();",
    "const startTime = $('Build Extraction Prompt').first().json.promptBuiltAt || Date.now();",
    'Parse Claude Output (startTime source)',
  );
  parseClaudeCode = mustReplace(
    parseClaudeCode,
    "const sourceDocId = $('Persist Source Document').first().json.id;",
    "const sourceDocId = $('Build Extraction Prompt').first().json.sourceDocumentId;",
    'Parse Claude Output (source document id source)',
  );

  const buildErrorPayloadCode = [
    "const webhook = $('Webhook').first().json.body;",
    'const item = $input.first().json || {};',
    'const rawError = item.error;',
    'const message =',
    "  typeof rawError === 'string' ? rawError :",
    '  (rawError && rawError.message) ? rawError.message :',
    "  (item.error_message || 'n8n INGEST workflow error (no detail available)');",
    '',
    'return [{',
    '  json: {',
    '    submission_id: webhook.submission_id,',
    '    submissionId: webhook.submission_id,',
    '    error: true,',
    '    error_message: String(message).slice(0, 500),',
    '  },',
    '}];',
  ].join('\n');

  // ── Expressions ──
  const ytdlpCommand =
    `={{ "& '${GIT_BASH}' '/c/scripts/ytdlp-extract.sh' '" + $json.body.url + "'" }}`;

  // claude-phase.sh <prompt-file> <max_turns> <timeout_seconds> <model>
  const claudeCommand =
    `={{ "& '${GIT_BASH}' '/c/scripts/claude-phase.sh' ` +
    `'/c/host-n8n-supabase/shared/prompt_" + $('${BUILD_PROMPT}').first().json.submissionId + ".txt' ` +
    `'5' '900' 'claude-sonnet-4-6'" }}`;

  // Body accepted by /api/submissions/[id]/source-document (route.ts)
  const persistBody =
    '={{ JSON.stringify({ ' +
    'video_id: $json.videoId, title: $json.title, channel_name: $json.channelName, ' +
    'upload_date: $json.uploadDate, duration_seconds: $json.duration, ' +
    "raw_content: $json.transcript || '', content_format: 'srt', " +
    'transcript_unavailable: !$json.transcriptAvailable }) }}';

  // Callback body serves both branches: success path input is the Parse
  // Claude Output item; error path input is the Build Error Payload item
  // (error: true). Shape matches callbackPayloadSchema in
  // web/src/lib/schemas/extraction.ts.
  const callbackBody =
    '={{ JSON.stringify($json.error ? ' +
    "{ submission_id: $('" + WEBHOOK + "').first().json.body.submission_id, error: true, error_message: $json.error_message } : " +
    '{ submission_id: $json.submissionId, video_id: $json.videoId, source_document_id: $json.sourceDocumentId, ' +
    'extraction_result: { source_metadata: $json.sourceMetadata, processes: $json.processes }, ' +
    'metadata: { extraction_duration_ms: $json.extractionDurationMs } }) }}';

  const callbackUrl =
    `=${APP_BASE}/api/submissions/{{ $('${WEBHOOK}').first().json.body.submission_id }}/callback`;

  // Body accepted by /api/internal/n8n-runs (route.ts)
  const logRunBody =
    '={{ JSON.stringify(Object.assign(' +
    "{ workflow_name: 'INGEST v3', workflow_id: $workflow.id, execution_id: String($execution.id), stage: 'ingest', " +
    "status: $('" + ERR + "').isExecuted ? 'failed' : 'success', " +
    "submission_id: $('" + WEBHOOK + "').first().json.body.submission_id }, " +
    "$('" + ERR + "').isExecuted ? { error_message: String($('" + ERR + "').first().json.error_message || 'Workflow error').slice(0, 500) } : {}, " +
    "(!$('" + ERR + "').isExecuted && $('" + PARSE_CLAUDE + "').first().json.extractionDurationMs != null) ? " +
    "{ duration_ms: $('" + PARSE_CLAUDE + "').first().json.extractionDurationMs } : {}" +
    ')) }}';

  // ── Nodes ──
  const nodes = [
    webhookTrigger({ workflowName: WF, name: WEBHOOK, path: 'ingest', position: [240, 300] }),
    sshNode({
      workflowName: WF,
      name: SSH_YTDLP,
      command: ytdlpCommand,
      position: [460, 300],
      onError: 'continueErrorOutput',
    }),
    codeNode({
      workflowName: WF,
      name: PARSE_YTDLP,
      jsCode: parseYtdlpCode,
      position: [680, 300],
      onError: 'continueErrorOutput',
    }),
    httpNode({
      workflowName: WF,
      name: PERSIST_SD,
      url: `=${APP_BASE}/api/submissions/{{ $json.submissionId }}/source-document`,
      jsonBody: persistBody,
      headers: { 'X-Callback-Secret': '__CALLBACK_SECRET__' },
      timeoutMs: 30000,
      position: [900, 300],
      onError: 'continueErrorOutput',
    }),
    codeNode({
      workflowName: WF,
      name: BUILD_PROMPT,
      jsCode: buildPromptCode,
      position: [1120, 300],
      onError: 'continueErrorOutput',
    }),
    sshNode({
      workflowName: WF,
      name: SSH_CLAUDE,
      command: claudeCommand,
      position: [1340, 300],
      onError: 'continueErrorOutput',
    }),
    codeNode({
      workflowName: WF,
      name: PARSE_CLAUDE,
      jsCode: parseClaudeCode,
      position: [1560, 300],
      onError: 'continueErrorOutput',
    }),
    httpNode({
      workflowName: WF,
      name: CALLBACK,
      url: callbackUrl,
      jsonBody: callbackBody,
      headers: { 'X-Callback-Secret': '__CALLBACK_SECRET__' },
      timeoutMs: 30000,
      position: [1780, 300],
      onError: 'continueRegularOutput',
    }),
    httpNode({
      workflowName: WF,
      name: LOG_RUN,
      url: N8N_RUNS_URL,
      jsonBody: logRunBody,
      headers: { 'X-Callback-Secret': '__CALLBACK_SECRET__' },
      timeoutMs: 30000,
      position: [2000, 300],
      onError: 'continueRegularOutput',
    }),
    codeNode({
      workflowName: WF,
      name: ERR,
      jsCode: buildErrorPayloadCode,
      position: [1120, 560],
    }),
  ];

  // ── Connections (error routes always main[1] — never the 'error' key) ──
  const connections = {};
  connect(connections, WEBHOOK, SSH_YTDLP);
  connect(connections, SSH_YTDLP, PARSE_YTDLP);
  connectError(connections, SSH_YTDLP, ERR);
  connect(connections, PARSE_YTDLP, PERSIST_SD);
  connectError(connections, PARSE_YTDLP, ERR);
  connect(connections, PERSIST_SD, BUILD_PROMPT);
  connectError(connections, PERSIST_SD, ERR);
  connect(connections, BUILD_PROMPT, SSH_CLAUDE);
  connectError(connections, BUILD_PROMPT, ERR);
  connect(connections, SSH_CLAUDE, PARSE_CLAUDE);
  connectError(connections, SSH_CLAUDE, ERR);
  connect(connections, PARSE_CLAUDE, CALLBACK);
  connectError(connections, PARSE_CLAUDE, ERR);
  connect(connections, CALLBACK, LOG_RUN);
  connect(connections, ERR, CALLBACK);

  return {
    name: WF,
    nodes,
    connections,
    settings: { executionOrder: 'v1' },
    active: false,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// WORKFLOW 2: Claude Phase Runner
// ═════════════════════════════════════════════════════════════════════════════

function buildClaudePhaseRunner() {
  const WF = 'Claude Phase Runner';

  const WEBHOOK = 'Webhook — Claude Phase';
  const WRITE_PROMPT = 'Write Prompt File';
  const SSH_CLAUDE = 'SSH — Run Claude Phase';
  const PARSE = 'Parse Claude Output';
  const CALLBACK = 'HTTP — Callback to App';
  const LOG_RUN = 'HTTP — Log Run';
  const ERR = 'Build Error Payload';

  // ── Node code ──
  const writePromptCode = [
    "const fs = require('node:fs');",
    '',
    "const body = $('" + WEBHOOK + "').first().json.body;",
    '',
    '// Sanitize fields that end up in the file path AND the SSH command line',
    "const phase = String(body.phase || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '');",
    "const runId = String(body.run_id || 'run').replace(/[^a-zA-Z0-9_-]/g, '');",
    "const model = String(body.model || 'claude-sonnet-4-6').replace(/[^a-zA-Z0-9._-]/g, '');",
    '',
    "const promptPath = '/data/shared/' + phase + '_prompt_' + runId + '.txt';",
    "fs.writeFileSync(promptPath, Buffer.from(body.prompt_base64 || '', 'base64'));",
    '',
    '// Pass all payload fields through for the SSH + parse + callback nodes',
    'return [{',
    '  json: {',
    '    ...body,',
    '    phase,',
    '    run_id: runId,',
    '    model,',
    '    max_turns: parseInt(body.max_turns, 10) || 5,',
    '    timeout_seconds: parseInt(body.timeout_seconds, 10) || 900,',
    '    prompt_path: promptPath,',
    '  },',
    '}];',
  ].join('\n');

  // Embed the generalized parser library (minus its trailing instructional
  // comment block) + the wrapper documented at the bottom of that file.
  const parserLib = readNodeJs('parse-claude-phase.js');
  const wrapperCommentIdx = parserLib.indexOf('/* ====');
  const parserLibBody =
    wrapperCommentIdx >= 0 ? parserLib.slice(0, wrapperCommentIdx).trimEnd() : parserLib.trimEnd();

  const parseCode = [
    parserLibBody,
    '',
    '// ─── n8n Code-node wrapper ───',
    'const ssh = $input.first().json;',
    "const body = $('" + WEBHOOK + "').first().json.body;",
    'const out = parseClaudePhaseOutput({',
    '  stdout: ssh.stdout,',
    '  exitCode: ssh.code,',
    '  stderr: ssh.stderr,',
    '  idPassthrough: { ...(body.id_passthrough || {}), run_id: body.run_id, phase: body.phase },',
    '});',
    'return [{ json: out }];',
  ].join('\n');

  const buildErrorPayloadCode = [
    "const body = $('" + WEBHOOK + "').first().json.body;",
    'const item = $input.first().json || {};',
    'const rawError = item.error;',
    'const message =',
    "  typeof rawError === 'string' ? rawError :",
    '  (rawError && rawError.message) ? rawError.message :',
    "  (item.error_message || 'n8n workflow error (no detail available)');",
    '',
    'return [{',
    '  json: {',
    '    ...(body.id_passthrough || {}),',
    '    run_id: body.run_id,',
    '    phase: body.phase,',
    '    error: true,',
    '    error_message: String(message).slice(0, 500),',
    '  },',
    '}];',
  ].join('\n');

  // ── Expressions ──
  // claude-phase.sh <prompt-file> <max_turns> <timeout_seconds> <model>
  const claudeCommand =
    `={{ "& '${GIT_BASH}' '/c/scripts/claude-phase.sh' ` +
    `'/c/host-n8n-supabase/shared/" + $json.phase + "_prompt_" + $json.run_id + ".txt' ` +
    `'" + $json.max_turns + "' '" + $json.timeout_seconds + "' '" + $json.model + "'" }}`;

  const webhookBody = `$('${WEBHOOK}').first().json.body`;

  // Body accepted by /api/internal/n8n-runs (route.ts). Note: a parse-level
  // failure flows down the SUCCESS branch (parse output has error:true so the
  // app is informed) — it must still be logged as status 'failed'.
  const logRunBody =
    '={{ JSON.stringify(Object.assign(' +
    "{ workflow_name: 'Claude Phase Runner', workflow_id: $workflow.id, execution_id: String($execution.id), " +
    `stage: ${webhookBody}.phase, ` +
    `status: ($('${ERR}').isExecuted || $('${PARSE}').first().json.error) ? 'failed' : 'success' }, ` +
    `((${webhookBody}.id_passthrough || {}).submission_id || (${webhookBody}.id_passthrough || {}).submissionId) ? ` +
    `{ submission_id: ((${webhookBody}.id_passthrough || {}).submission_id || (${webhookBody}.id_passthrough || {}).submissionId) } : {}, ` +
    `$('${ERR}').isExecuted ? { error_message: String($('${ERR}').first().json.error_message || 'Workflow error').slice(0, 500) } : ` +
    `($('${PARSE}').first().json.error ? { error_message: String($('${PARSE}').first().json.error_message || 'Parse error').slice(0, 500) } : {}), ` +
    `(!$('${ERR}').isExecuted && !$('${PARSE}').first().json.error && $('${PARSE}').first().json.metadata && $('${PARSE}').first().json.metadata.duration_ms != null) ? ` +
    `{ duration_ms: $('${PARSE}').first().json.metadata.duration_ms } : {}` +
    ')) }}';

  // ── Nodes ──
  const nodes = [
    webhookTrigger({ workflowName: WF, name: WEBHOOK, path: 'claude-phase', position: [240, 300] }),
    codeNode({
      workflowName: WF,
      name: WRITE_PROMPT,
      jsCode: writePromptCode,
      position: [460, 300],
      onError: 'continueErrorOutput',
    }),
    sshNode({
      workflowName: WF,
      name: SSH_CLAUDE,
      command: claudeCommand,
      position: [680, 300],
      onError: 'continueErrorOutput',
    }),
    codeNode({
      workflowName: WF,
      name: PARSE,
      jsCode: parseCode,
      position: [900, 300],
      onError: 'continueErrorOutput',
    }),
    httpNode({
      workflowName: WF,
      name: CALLBACK,
      url: `={{ ${webhookBody}.callback_url }}`,
      jsonBody: '={{ JSON.stringify($json) }}',
      headers: { 'X-Callback-Secret': `={{ ${webhookBody}.callback_secret }}` },
      timeoutMs: 30000,
      position: [1120, 300],
      onError: 'continueRegularOutput',
    }),
    httpNode({
      workflowName: WF,
      name: LOG_RUN,
      url: N8N_RUNS_URL,
      jsonBody: logRunBody,
      headers: { 'X-Callback-Secret': `={{ ${webhookBody}.callback_secret }}` },
      timeoutMs: 30000,
      position: [1340, 300],
      onError: 'continueRegularOutput',
    }),
    codeNode({
      workflowName: WF,
      name: ERR,
      jsCode: buildErrorPayloadCode,
      position: [680, 560],
    }),
  ];

  // ── Connections (error routes always main[1] — never the 'error' key) ──
  const connections = {};
  connect(connections, WEBHOOK, WRITE_PROMPT);
  connect(connections, WRITE_PROMPT, SSH_CLAUDE);
  connectError(connections, WRITE_PROMPT, ERR);
  connect(connections, SSH_CLAUDE, PARSE);
  connectError(connections, SSH_CLAUDE, ERR);
  connect(connections, PARSE, CALLBACK);
  connectError(connections, PARSE, ERR);
  connect(connections, CALLBACK, LOG_RUN);
  connect(connections, ERR, CALLBACK);

  return {
    name: WF,
    nodes,
    connections,
    settings: { executionOrder: 'v1' },
    active: false,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// WORKFLOW 3: Pipeline Heartbeat
// ═════════════════════════════════════════════════════════════════════════════

function buildPipelineHeartbeat() {
  const WF = 'Pipeline Heartbeat';

  const TRIGGER = 'Schedule Trigger — Every 5 Minutes';
  const TICK = 'HTTP — Scheduler Tick';

  const nodes = [
    scheduleTrigger({ workflowName: WF, name: TRIGGER, minutesInterval: 5, position: [240, 300] }),
    httpNode({
      workflowName: WF,
      name: TICK,
      url: SCHEDULER_TICK_URL,
      jsonBody: '{"trigger":"n8n_schedule"}',
      headers: { 'X-Scheduler-Secret': '__SCHEDULER_SECRET__' },
      timeoutMs: 60000,
      position: [460, 300],
    }),
  ];

  const connections = {};
  connect(connections, TRIGGER, TICK);

  return {
    name: WF,
    nodes,
    connections,
    settings: { executionOrder: 'v1' },
    active: false,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// GENERATION + VALIDATION
// ═════════════════════════════════════════════════════════════════════════════

const WORKFLOW_FILES = [
  { file: 'ingest-v3.json', build: buildIngestV3 },
  { file: 'claude-phase-runner.json', build: buildClaudePhaseRunner },
  { file: 'pipeline-heartbeat.json', build: buildPipelineHeartbeat },
];

function printGraph(wf) {
  console.log(`\n  ${wf.name} (${wf.nodes.length} nodes)`);
  for (const [source, outputs] of Object.entries(wf.connections)) {
    (outputs.main?.[0] ?? []).forEach((t) => console.log(`    ${source} → ${t.node}`));
    (outputs.main?.[1] ?? []).forEach((t) => console.log(`    ${source} —[error/main[1]]→ ${t.node}`));
  }
}

function generateAll() {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const workflows = [];
  for (const { file, build } of WORKFLOW_FILES) {
    const wf = build();
    const summary = validateWorkflow(wf);
    const outPath = join(OUTPUT_DIR, file);
    writeFileSync(outPath, JSON.stringify(wf, null, 2) + '\n', 'utf-8');
    // Re-validate what was actually written (JSON parses + still valid)
    validateWorkflow(JSON.parse(readFileSync(outPath, 'utf-8')));
    console.log(
      `Generated ${outPath} — ${summary.nodeCount} nodes, ` +
        `${summary.connectionSources} connection sources, ` +
        `${summary.expressionRefs} $('...') refs — VALID`,
    );
    printGraph(wf);
    workflows.push({ file, workflow: wf });
  }
  return workflows;
}

// ═════════════════════════════════════════════════════════════════════════════
// DEPLOY (n8n REST API — pattern from web/src/lib/n8n/api-client.ts)
// ═════════════════════════════════════════════════════════════════════════════

const N8N_API_BASE =
  process.env.N8N_API_BASE_URL ?? process.env.N8N_API_URL ?? 'http://localhost:5678/api/v1';
const N8N_API_KEY = process.env.N8N_API_KEY ?? '';

async function n8nApi(method, path, body) {
  const res = await fetch(`${N8N_API_BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-N8N-API-KEY': N8N_API_KEY,
    },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text, json: safeJson(text) };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function listWorkflows() {
  const all = [];
  let cursor;
  do {
    const path = `/workflows?limit=250${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await n8nApi('GET', path);
    if (!res.ok) throw new Error(`n8n list workflows failed (${res.status}): ${res.text}`);
    all.push(...(res.json?.data ?? []));
    cursor = res.json?.nextCursor ?? null;
  } while (cursor);
  return all;
}

/**
 * Replace secret placeholders from env. Placeholders live only in the
 * committed JSON — real values are injected into the API payload here.
 */
function injectSecrets(wf) {
  let serialized = JSON.stringify(wf);
  for (const [placeholder, envVar] of Object.entries(SECRET_PLACEHOLDERS)) {
    if (!serialized.includes(placeholder)) continue;
    const value = process.env[envVar];
    if (!value) {
      console.warn(
        `  WARNING: ${wf.name} uses ${placeholder} but ${envVar} is not set — ` +
          `injecting empty string. Set ${envVar} and redeploy before activating.`,
      );
    }
    serialized = serialized.split(placeholder).join(value ?? '');
  }
  return JSON.parse(serialized);
}

function buildDeployPayload(wf) {
  // Same shape as api-client.ts buildDeployPayload — never active on deploy.
  return {
    name: wf.name,
    nodes: wf.nodes,
    connections: wf.connections,
    settings: wf.settings ?? { executionOrder: 'v1' },
    active: false,
  };
}

async function deployAll(workflows) {
  if (!N8N_API_KEY) {
    throw new Error('N8N_API_KEY is not set — cannot deploy. (N8N_API_BASE_URL/N8N_API_URL optional)');
  }
  console.log(`\nDeploying to ${N8N_API_BASE} (create/update by name — NOT activating)...`);
  const existing = await listWorkflows();

  for (const { workflow } of workflows) {
    const injected = injectSecrets(workflow);
    const payload = buildDeployPayload(injected);
    const match = existing.find((w) => w.name === workflow.name);

    if (match) {
      // n8n public API v1: update = PUT /workflows/{id}. PATCH is 405, and
      // `active` is read-only (400 "additional properties") — send the
      // update body without it. Activation state is unchanged by PUT.
      const { active: _drop, ...updateBody } = payload;
      const res = await n8nApi('PUT', `/workflows/${match.id}`, updateBody);
      if (!res.ok) throw new Error(`Update "${workflow.name}" failed (${res.status}): ${res.text}`);
      console.log(`  Updated:  ${workflow.name} (id=${match.id}, activation state unchanged)`);
    } else {
      let res = await n8nApi('POST', '/workflows', payload);
      if (!res.ok && res.status === 400 && res.text.includes('active')) {
        const { active: _drop, ...noActive } = payload;
        res = await n8nApi('POST', '/workflows', noActive);
      }
      if (!res.ok) throw new Error(`Create "${workflow.name}" failed (${res.status}): ${res.text}`);
      console.log(`  Created:  ${workflow.name} (id=${res.json?.id}, inactive)`);
    }
  }
  console.log('Deploy complete. Nothing was activated — use --activate <name> at cutover.');
}

async function activateByName(name) {
  if (!N8N_API_KEY) throw new Error('N8N_API_KEY is not set — cannot activate.');
  const existing = await listWorkflows();
  const match = existing.find((w) => w.name === name);
  if (!match) {
    throw new Error(
      `Workflow "${name}" not found on ${N8N_API_BASE}. ` +
        `Deploy first with --deploy. Known: ${existing.map((w) => w.name).join(', ')}`,
    );
  }
  const res = await n8nApi('POST', `/workflows/${match.id}/activate`);
  if (!res.ok) throw new Error(`Activate "${name}" failed (${res.status}): ${res.text}`);
  console.log(`Activated: ${name} (id=${match.id})`);
}

// ═════════════════════════════════════════════════════════════════════════════
// CLI
// ═════════════════════════════════════════════════════════════════════════════

async function main() {
  const args = process.argv.slice(2);
  const doDeploy = args.includes('--deploy');
  const activateIdx = args.indexOf('--activate');
  const activateName = activateIdx >= 0 ? args[activateIdx + 1] : null;
  if (activateIdx >= 0 && !activateName) {
    throw new Error('--activate requires a workflow name, e.g. --activate "Claude Phase Runner"');
  }

  const workflows = generateAll();
  console.log('\nAll workflows generated and validated.');

  if (doDeploy) await deployAll(workflows);
  if (activateName) await activateByName(activateName);
}

main().catch((err) => {
  console.error(`\nERROR: ${err.message}`);
  process.exit(1);
});
