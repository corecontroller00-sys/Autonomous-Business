/**
 * Reusable n8n node factory functions + connection helpers for the
 * workflow generator (generate-workflows.mjs).
 *
 * Node shapes mirror the proven live workflows (see
 * n8n-workflows/phase-01-ingest-workflow.json and
 * web/scripts/create-pipeline-workflows.mjs):
 *   - webhook       typeVersion 2, responseMode 'onReceived'
 *   - code          typeVersion 2
 *   - ssh           typeVersion 1, sshPassword credential
 *   - httpRequest   typeVersion 4
 *   - scheduleTrigger typeVersion 1.2
 *
 * CRITICAL ERROR-WIRING LESSON (docs/plans/2026-03-05-fix-ingest-error-handling.md):
 * when a node has onError: 'continueErrorOutput', error items route to the
 * SECOND MAIN OUTPUT (main[1]) — NOT to an 'error' connection key. Wiring the
 * 'error' key makes errors vanish silently. connectError() below always wires
 * main[1] and validateWorkflow() rejects any 'error' connection key.
 *
 * Pure Node stdlib only (crypto).
 */

import { createHash } from 'crypto';

// ─── Credentials (same live credential as all existing pipeline workflows) ──
export const SSH_CRED = { id: '9mMCPfH4EiQ4Ky5l', name: 'SSH Password account' };

// ─── Deterministic IDs ───────────────────────────────────────────────────────
/**
 * Deterministic UUID-shaped id derived from a seed string so regenerating
 * the workflows produces byte-identical JSON (stable git diffs).
 */
export function stableId(seed) {
  const h = createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

// ─── Node factories ──────────────────────────────────────────────────────────

/**
 * Webhook trigger node. responseMode 'onReceived' — the app-side
 * webhook-client expects an immediate 200 (see web/src/lib/n8n/webhook-client.ts).
 */
export function webhookTrigger({ workflowName, name, path, position }) {
  return {
    id: stableId(`${workflowName}:${name}`),
    name,
    type: 'n8n-nodes-base.webhook',
    typeVersion: 2,
    position,
    webhookId: stableId(`${workflowName}:webhookId:${path}`),
    parameters: {
      path,
      httpMethod: 'POST',
      responseMode: 'onReceived',
      options: {},
    },
  };
}

/**
 * Code node (JavaScript). Set onError: 'continueErrorOutput' and wire
 * connectError() when the node participates in an error branch.
 * fs/Buffer are available via NODE_FUNCTION_ALLOW_BUILTIN=* on the container.
 */
export function codeNode({ workflowName, name, jsCode, position, onError }) {
  return {
    id: stableId(`${workflowName}:${name}`),
    name,
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position,
    parameters: { jsCode },
    ...(onError ? { onError } : {}),
  };
}

/**
 * SSH node running a command on the Windows host (Git bash via PROGRA~1).
 * `command` is a full n8n expression string ("={{ ... }}").
 */
export function sshNode({ workflowName, name, command, position, onError, credential = SSH_CRED }) {
  return {
    id: stableId(`${workflowName}:${name}`),
    name,
    type: 'n8n-nodes-base.ssh',
    typeVersion: 1,
    position,
    credentials: { sshPassword: credential },
    parameters: { command, options: {} },
    ...(onError ? { onError } : {}),
  };
}

/**
 * HTTP Request node (POST JSON). `url` and `jsonBody` may be expression
 * strings ("={{ ... }}") or static strings. `headers` is a plain object of
 * extra headers; Content-Type: application/json is always included.
 * No retry is configured (matches the existing callback nodes).
 */
export function httpNode({
  workflowName,
  name,
  url,
  jsonBody,
  headers = {},
  timeoutMs = 30000,
  position,
  onError,
  method = 'POST',
}) {
  const headerParameters = [
    { name: 'Content-Type', value: 'application/json' },
    ...Object.entries(headers).map(([n, value]) => ({ name: n, value })),
  ];
  return {
    id: stableId(`${workflowName}:${name}`),
    name,
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4,
    position,
    parameters: {
      method,
      url,
      sendHeaders: true,
      headerParameters: { parameters: headerParameters },
      sendBody: true,
      specifyBody: 'json',
      jsonBody,
      options: { timeout: timeoutMs },
    },
    ...(onError ? { onError } : {}),
  };
}

/** Schedule Trigger firing every `minutesInterval` minutes. */
export function scheduleTrigger({ workflowName, name, minutesInterval, position }) {
  return {
    id: stableId(`${workflowName}:${name}`),
    name,
    type: 'n8n-nodes-base.scheduleTrigger',
    typeVersion: 1.2,
    position,
    parameters: {
      rule: {
        interval: [{ field: 'minutes', minutesInterval }],
      },
    },
  };
}

// ─── Connection helpers ──────────────────────────────────────────────────────

/** Wire `from` node's primary output (main[0]) to `to` node. */
export function connect(connections, from, to) {
  if (!connections[from]) connections[from] = { main: [[]] };
  if (!connections[from].main) connections[from].main = [[]];
  if (!connections[from].main[0]) connections[from].main[0] = [];
  connections[from].main[0].push({ node: to, type: 'main', index: 0 });
  return connections;
}

/**
 * Wire `from` node's ERROR output to `to` node.
 *
 * With onError: 'continueErrorOutput', n8n emits error items on the second
 * main output — main[1]. NEVER use the 'error' connection key (that path is
 * only reached by unhandled crashes and is bypassed by continueErrorOutput,
 * so errors silently vanish).
 */
export function connectError(connections, from, to) {
  if (!connections[from]) connections[from] = { main: [[]] };
  if (!connections[from].main) connections[from].main = [[]];
  if (!connections[from].main[0]) connections[from].main[0] = [];
  if (!connections[from].main[1]) connections[from].main[1] = [];
  connections[from].main[1].push({ node: to, type: 'main', index: 0 });
  return connections;
}

// ─── Validation ──────────────────────────────────────────────────────────────

const TRIGGER_TYPES = new Set([
  'n8n-nodes-base.webhook',
  'n8n-nodes-base.scheduleTrigger',
]);

/**
 * Structural validation of a generated workflow object. Throws with a list of
 * problems on failure; returns a summary object on success.
 *
 * Checks:
 *  - workflow has name, nodes[], connections{}
 *  - every node has id / name / type / typeVersion / position[2] / parameters
 *  - node names and ids are unique
 *  - exactly >= 1 trigger node
 *  - every connection source AND target references an existing node name
 *  - no 'error' connection keys (must be main[1] — see header comment)
 *  - every $('Node Name') expression reference resolves to an existing node
 *  - the object survives a JSON round-trip
 */
export function validateWorkflow(wf) {
  const problems = [];

  if (!wf.name || typeof wf.name !== 'string') problems.push('workflow has no name');
  if (!Array.isArray(wf.nodes) || wf.nodes.length === 0) problems.push('workflow has no nodes');
  if (!wf.connections || typeof wf.connections !== 'object') problems.push('workflow has no connections');

  const names = new Set();
  const ids = new Set();
  let triggers = 0;

  for (const node of wf.nodes ?? []) {
    const label = node.name ?? '<unnamed>';
    for (const field of ['id', 'name', 'type']) {
      if (!node[field] || typeof node[field] !== 'string') {
        problems.push(`node "${label}" missing/invalid field: ${field}`);
      }
    }
    if (typeof node.typeVersion !== 'number') {
      problems.push(`node "${label}" missing/invalid field: typeVersion`);
    }
    if (
      !Array.isArray(node.position) ||
      node.position.length !== 2 ||
      node.position.some((p) => typeof p !== 'number')
    ) {
      problems.push(`node "${label}" missing/invalid field: position`);
    }
    if (node.parameters == null || typeof node.parameters !== 'object') {
      problems.push(`node "${label}" missing/invalid field: parameters`);
    }
    if (names.has(node.name)) problems.push(`duplicate node name: "${node.name}"`);
    if (ids.has(node.id)) problems.push(`duplicate node id: "${node.id}"`);
    names.add(node.name);
    ids.add(node.id);
    if (TRIGGER_TYPES.has(node.type)) triggers += 1;
  }

  if (triggers === 0) problems.push('workflow has no trigger node');

  for (const [source, outputs] of Object.entries(wf.connections ?? {})) {
    if (!names.has(source)) {
      problems.push(`connection source "${source}" is not an existing node`);
    }
    for (const key of Object.keys(outputs)) {
      if (key !== 'main') {
        problems.push(
          `connection "${source}" uses forbidden output key "${key}" — ` +
            `error routes MUST use main[1] (continueErrorOutput lesson)`,
        );
      }
    }
    for (const branch of outputs.main ?? []) {
      for (const target of branch ?? []) {
        if (!names.has(target.node)) {
          problems.push(`connection "${source}" → "${target.node}" targets a non-existent node`);
        }
      }
    }
  }

  // Every $('Node Name') reference in any expression / jsCode must resolve.
  const serialized = JSON.stringify(wf);
  const refPattern = /\$\(\s*'([^']+)'\s*\)/g;
  const seenRefs = new Set();
  let m;
  while ((m = refPattern.exec(serialized)) !== null) seenRefs.add(m[1]);
  for (const ref of seenRefs) {
    if (!names.has(ref)) {
      problems.push(`expression reference $('${ref}') does not match any node name`);
    }
  }

  // JSON round-trip
  try {
    JSON.parse(serialized);
  } catch (e) {
    problems.push(`workflow does not survive JSON round-trip: ${e.message}`);
  }

  if (problems.length > 0) {
    throw new Error(`Workflow "${wf.name}" failed validation:\n  - ${problems.join('\n  - ')}`);
  }

  return {
    name: wf.name,
    nodeCount: wf.nodes.length,
    connectionSources: Object.keys(wf.connections).length,
    expressionRefs: seenRefs.size,
  };
}
