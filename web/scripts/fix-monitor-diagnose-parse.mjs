/**
 * Fix MONITOR and DIAGNOSE Parse Claude Output nodes to spread Claude's
 * output at top level instead of nesting under a key.
 *
 * Run: node web/scripts/fix-monitor-diagnose-parse.mjs
 */

import { execSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';

const WORKFLOWS = [
  {
    id: 'af0da08ab04f4b0cb0e4',
    name: 'MONITOR',
    sshNodeName: 'SSH — Claude CLI Monitor',
    buildNodeName: 'Build Monitor Prompt',
  },
  {
    id: '42e41a5aa73844509efd',
    name: 'DIAGNOSE',
    sshNodeName: 'SSH — Claude CLI Diagnose',
    buildNodeName: 'Build Diagnosis Prompt',
  },
];

for (const wf of WORKFLOWS) {
  // Build new Parse Claude Output code that spreads parsed result at top level
  const newCode = `const stdout = ($('${wf.sshNodeName}').first().json.stdout || '').trim();
const executionLogId = $('${wf.buildNodeName}').first().json.execution_log_id;

try {
  const outer = JSON.parse(stdout);

  if (outer.is_error || outer.subtype === 'error_max_turns' || !outer.result) {
    return [{
      json: {
        execution_log_id: executionLogId,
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
    duration_ms: outer.duration_ms || outer.duration_api_ms,
    model_version: outer.model || undefined,
    input_tokens: outer.usage?.input_tokens,
    output_tokens: outer.usage?.output_tokens,
  };

  // IMPORTANT: spread parsed result at top level (not nested under a key)
  return [{
    json: {
      execution_log_id: executionLogId,
      ...parsed,
      metadata,
    }
  }];
} catch (e) {
  return [{
    json: {
      execution_log_id: executionLogId,
      error: true,
      error_message: 'Parse failed: ' + e.message,
      raw_output_preview: stdout.substring(0, 500)
    }
  }];
}`;

  const escaped = newCode.replace(/'/g, "''");

  const sql = `UPDATE workflow_entity
SET nodes = (
  SELECT json_agg(
    CASE
      WHEN node->>'name' = 'Parse Claude Output' THEN
        jsonb_set(node::jsonb, '{parameters,jsCode}', to_jsonb('${escaped}'::text))::json
      ELSE node
    END
  )::json
  FROM json_array_elements(nodes) AS node
)
WHERE id = '${wf.id}';

UPDATE workflow_history
SET nodes = (SELECT nodes FROM workflow_entity WHERE id = '${wf.id}'),
    "updatedAt" = NOW()
WHERE "versionId" = (SELECT "activeVersionId" FROM workflow_entity WHERE id = '${wf.id}');
`;

  const sqlPath = join(process.cwd(), `fix_${wf.name.toLowerCase()}_parse.sql`);
  writeFileSync(sqlPath, sql, 'utf8');
  try {
    execSync(`docker cp "${sqlPath}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/fix_${wf.name.toLowerCase()}_parse.sql`);
    const result = execSync(
      `docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/fix_${wf.name.toLowerCase()}_parse.sql`,
      { encoding: 'utf8' }
    );
    console.log(`${wf.name}: ${result.trim()}`);
  } finally {
    try { unlinkSync(sqlPath); } catch {}
  }
}

console.log('Done! Both MONITOR and DIAGNOSE Parse nodes fixed.');
