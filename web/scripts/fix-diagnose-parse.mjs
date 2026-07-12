/**
 * Fix DIAGNOSE Parse Claude Output node to include submission_id and performance_report_id.
 * Run: node web/scripts/fix-diagnose-parse.mjs
 */

import { execSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';

const WORKFLOW_ID = '42e41a5aa73844509efd';

const newCode = String.raw`const stdout = ($('SSH — Claude CLI Diagnose').first().json.stdout || '').trim();
const executionLogId = $('Build Diagnosis Prompt').first().json.execution_log_id;
const submissionId = $('Build Diagnosis Prompt').first().json.submission_id;
const performanceReportId = $('Build Diagnosis Prompt').first().json.performance_report_id;

try {
  const outer = JSON.parse(stdout);

  if (outer.is_error || outer.subtype === 'error_max_turns' || !outer.result) {
    return [{
      json: {
        execution_log_id: executionLogId,
        submission_id: submissionId,
        performance_report_id: performanceReportId,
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
    const fenceMatch = resultText.match(/` + '`' + '`' + '`' + String.raw`(?:json)?\n?([\s\S]+?)\n?` + '`' + '`' + '`' + String.raw`/);
    if (fenceMatch) {
      parsed = JSON.parse(fenceMatch[1]);
    } else {
      const jsonMatch = resultText.match(/\{[\s\S]*\}/);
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

  return [{
    json: {
      execution_log_id: executionLogId,
      submission_id: submissionId,
      performance_report_id: performanceReportId,
      ...parsed,
      metadata,
    }
  }];
} catch (e) {
  return [{
    json: {
      execution_log_id: executionLogId,
      submission_id: submissionId,
      performance_report_id: performanceReportId,
      error: true,
      error_message: 'Parse failed: ' + e.message,
      raw_output_preview: stdout.substring(0, 500)
    }
  }];
}`;

// Escape for SQL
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
WHERE id = '${WORKFLOW_ID}';

UPDATE workflow_history
SET nodes = (SELECT nodes FROM workflow_entity WHERE id = '${WORKFLOW_ID}'),
    "updatedAt" = NOW()
WHERE "versionId" = (SELECT "activeVersionId" FROM workflow_entity WHERE id = '${WORKFLOW_ID}');
`;

const sqlPath = join(process.cwd(), 'fix_diag_parse.sql');
writeFileSync(sqlPath, sql, 'utf8');
try {
  execSync(`docker cp "${sqlPath}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/fix_diag_parse.sql`);
  const result = execSync(
    'docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/fix_diag_parse.sql',
    { encoding: 'utf8' }
  );
  console.log(result);
} finally {
  try { unlinkSync(sqlPath); } catch {}
}

console.log('Done! DIAGNOSE Parse node now includes submission_id and performance_report_id.');
