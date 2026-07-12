// ============================================================================
// validateWorkflowJson — local structural validation of Claude-generated n8n
// workflow JSON. Ports the rules of scripts/n8n/node-builders.mjs
// validateWorkflow (issues collected instead of thrown) and adds a
// real-credential heuristic + sanitization to the fields the n8n create
// endpoint accepts ({name, nodes, connections, settings, staticData} only).
// ============================================================================

const TRIGGER_TYPES = new Set([
  'n8n-nodes-base.webhook',
  'n8n-nodes-base.scheduleTrigger',
  'n8n-nodes-base.manualTrigger',
  'n8n-nodes-base.executeWorkflowTrigger',
  'n8n-nodes-base.cron',
  'n8n-nodes-base.formTrigger',
]);

/** Only these top-level fields survive sanitization (n8n create endpoint). */
const ALLOWED_CREATE_FIELDS = ['name', 'nodes', 'connections', 'settings', 'staticData'] as const;

const CREDENTIAL_KEY_PATTERN = /api[_-]?key|password|secret/i;
const PLACEHOLDER_PREFIX = 'REPLACE_WITH_';

export interface WorkflowValidationResult {
  valid: boolean;
  issues: string[];
  /** Workflow object reduced to the allowed n8n create fields (null if the input was not an object). */
  sanitized: Record<string, unknown> | null;
}

interface NodeLike {
  id?: unknown;
  name?: unknown;
  type?: unknown;
  typeVersion?: unknown;
  position?: unknown;
  parameters?: unknown;
}

/**
 * Recursively flag values that look like REAL credentials: any object key
 * matching /api[_-]?key|password|secret/i whose string value is longer than
 * 20 chars and does not start with REPLACE_WITH_. (Heuristic — placeholders
 * and short config values pass; pasted live keys get caught.)
 */
function findCredentialLeaks(value: unknown, path: string, issues: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => findCredentialLeaks(item, `${path}[${i}]`, issues));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const childPath = path ? `${path}.${key}` : key;
    if (
      CREDENTIAL_KEY_PATTERN.test(key) &&
      typeof child === 'string' &&
      child.length > 20 &&
      !child.startsWith(PLACEHOLDER_PREFIX)
    ) {
      issues.push(
        `possible real credential at "${childPath}" — use a ${PLACEHOLDER_PREFIX}<KEY> placeholder instead`,
      );
    }
    findCredentialLeaks(child, childPath, issues);
  }
}

export function validateWorkflowJson(json: unknown): WorkflowValidationResult {
  const issues: string[] = [];

  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { valid: false, issues: ['workflow is not a JSON object'], sanitized: null };
  }
  const wf = json as Record<string, unknown>;

  // ── Top-level shape ──
  if (!wf.name || typeof wf.name !== 'string') issues.push('workflow has no name');
  const nodes = Array.isArray(wf.nodes) ? (wf.nodes as NodeLike[]) : null;
  if (!nodes || nodes.length === 0) issues.push('workflow has no nodes');
  const connections =
    wf.connections && typeof wf.connections === 'object' && !Array.isArray(wf.connections)
      ? (wf.connections as Record<string, Record<string, unknown>>)
      : null;
  if (!connections) issues.push('workflow has no connections');

  // ── Nodes ──
  const names = new Set<string>();
  const ids = new Set<string>();
  let triggers = 0;

  for (const node of nodes ?? []) {
    const label = typeof node.name === 'string' ? node.name : '<unnamed>';
    for (const field of ['id', 'name', 'type'] as const) {
      if (!node[field] || typeof node[field] !== 'string') {
        issues.push(`node "${label}" missing/invalid field: ${field}`);
      }
    }
    if (typeof node.typeVersion !== 'number') {
      issues.push(`node "${label}" missing/invalid field: typeVersion`);
    }
    if (
      !Array.isArray(node.position) ||
      node.position.length !== 2 ||
      (node.position as unknown[]).some((p) => typeof p !== 'number')
    ) {
      issues.push(`node "${label}" missing/invalid field: position`);
    }
    if (node.parameters == null || typeof node.parameters !== 'object') {
      issues.push(`node "${label}" missing/invalid field: parameters`);
    }
    if (typeof node.name === 'string') {
      if (names.has(node.name)) issues.push(`duplicate node name: "${node.name}"`);
      names.add(node.name);
    }
    if (typeof node.id === 'string') {
      if (ids.has(node.id)) issues.push(`duplicate node id: "${node.id}"`);
      ids.add(node.id);
    }
    if (typeof node.type === 'string' && TRIGGER_TYPES.has(node.type)) triggers += 1;
  }

  if (nodes && nodes.length > 0 && triggers === 0) {
    issues.push('workflow has no trigger node');
  }

  // ── Connections ──
  for (const [source, outputs] of Object.entries(connections ?? {})) {
    if (!names.has(source)) {
      issues.push(`connection source "${source}" is not an existing node`);
    }
    if (!outputs || typeof outputs !== 'object') {
      issues.push(`connection "${source}" has an invalid outputs object`);
      continue;
    }
    for (const key of Object.keys(outputs)) {
      if (key !== 'main') {
        issues.push(
          `connection "${source}" uses forbidden output key "${key}" — ` +
            'error routes MUST use main[1] (continueErrorOutput lesson)',
        );
      }
    }
    const main = (outputs as { main?: unknown }).main;
    for (const branch of Array.isArray(main) ? main : []) {
      for (const target of Array.isArray(branch) ? branch : []) {
        const targetNode = (target as { node?: unknown })?.node;
        if (typeof targetNode !== 'string' || !names.has(targetNode)) {
          issues.push(
            `connection "${source}" → "${String(targetNode)}" targets a non-existent node`,
          );
        }
      }
    }
  }

  // ── Expression references: every $('Node Name') must resolve ──
  let serialized = '';
  try {
    serialized = JSON.stringify(wf);
    JSON.parse(serialized);
  } catch (e) {
    issues.push(
      `workflow does not survive JSON round-trip: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  if (serialized) {
    const refPattern = /\$\(\s*'([^']+)'\s*\)/g;
    const seenRefs = new Set<string>();
    let m: RegExpExecArray | null;
    while ((m = refPattern.exec(serialized)) !== null) seenRefs.add(m[1]);
    for (const ref of seenRefs) {
      if (!names.has(ref)) {
        issues.push(`expression reference $('${ref}') does not match any node name`);
      }
    }
  }

  // ── Credential heuristic ──
  findCredentialLeaks(wf, '', issues);

  // ── Sanitize to the allowed create fields ──
  const sanitized: Record<string, unknown> = {};
  for (const field of ALLOWED_CREATE_FIELDS) {
    if (wf[field] !== undefined) sanitized[field] = wf[field];
  }
  if (sanitized.settings === undefined) sanitized.settings = { executionOrder: 'v1' };

  return { valid: issues.length === 0, issues, sanitized };
}
