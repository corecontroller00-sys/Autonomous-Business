/**
 * Fix EXECUTE workflow: include step IDs in prompt so Claude can reference them.
 * Run: node web/scripts/fix-execute-prompt.mjs
 */

import { execSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';

const WORKFLOW_ID = 'c9eb0255fd92453797ae';

// Updated Build Execution Prompt code — now includes step IDs
const newCode = `const data = $('Fetch Playbook Data').first().json;
const executionLogId = data.execution_log_id;
const playbookId = data.playbook_id;
const submissionId = data.submission_id;
const budgetCap = data.budget_cap_usd || 200;
const timeBudget = data.time_budget_days || 14;
const steps = typeof data.steps === 'string' ? JSON.parse(data.steps) : (data.steps || []);

const stepsText = steps.map(s => {
  return s.step_number + '. [Step ID: ' + s.id + '] **' + s.action + '**\\n   Tools: ' + JSON.stringify(s.tools_required || []) + '\\n   Automation: ' + s.automation_tier + '\\n   Success Criteria: ' + (s.success_criteria || 'N/A') + '\\n   Est. Cost: $' + (s.estimated_cost_usd || 0) + '\\n   Fallback: ' + (s.fallback || 'N/A') + '\\n   Dependencies: ' + JSON.stringify(s.dependencies || []) + '\\n   Data Handling: ' + (s.data_handling || 'none');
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

## CRITICAL: Output Format

Return ONLY valid JSON, no markdown fences, no extra text:
{
  "actions": [
    {
      "step_id": "<EXACT step ID UUID from above>",
      "action_taken": "Description of what was done",
      "parameters": {},
      "artifacts": [],
      "result": "success",
      "cost_usd": 0,
      "duration_seconds": 60,
      "pii_handled": false
    }
  ],
  "completed": true,
  "total_spend_usd": 0
}

IMPORTANT: Use the EXACT Step ID UUIDs shown in brackets above for each step_id field.\`;

const fs = require('fs');
const promptPath = '/data/shared/execute_prompt_' + submissionId + '.txt';
fs.writeFileSync(promptPath, prompt, 'utf8');

return [{
  json: {
    execution_log_id: executionLogId,
    playbook_id: playbookId,
    submission_id: submissionId,
    prompt_path: promptPath
  }
}];`;

// Escape for SQL
const escaped = newCode.replace(/'/g, "''");

const sql = `UPDATE workflow_entity
SET nodes = (
  SELECT json_agg(
    CASE
      WHEN node->>'name' = 'Build Execution Prompt' THEN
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

const sqlPath = join(process.cwd(), 'fix_execute.sql');
writeFileSync(sqlPath, sql, 'utf8');
try {
  execSync(`docker cp "${sqlPath}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/fix_execute.sql`);
  const result = execSync(
    'docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/fix_execute.sql',
    { encoding: 'utf8' }
  );
  console.log('SQL result:', result);
} finally {
  try { unlinkSync(sqlPath); } catch {}
}

// Also remove the Write Prompt File node from connections since we now write via fs
// And connect Build Execution Prompt directly to SSH
const connSql = `UPDATE workflow_entity
SET connections = (
  SELECT json_build_object(
    'Webhook — Execute', '{"main":[[{"node":"Fetch Playbook Data","type":"main","index":0}]]}'::json,
    'Fetch Playbook Data', '{"main":[[{"node":"Build Execution Prompt","type":"main","index":0}]]}'::json,
    'Build Execution Prompt', '{"main":[[{"node":"SSH — Claude CLI Execute","type":"main","index":0}]]}'::json,
    'SSH — Claude CLI Execute', '{"main":[[{"node":"Parse Claude Output","type":"main","index":0}],[{"node":"On Error — Update Failed","type":"main","index":0}]]}'::json,
    'Parse Claude Output', '{"main":[[{"node":"HTTP — Callback to Next.js","type":"main","index":0}]]}'::json,
    'HTTP — Callback to Next.js', '{"main":[[{"node":"Log n8n Run Success","type":"main","index":0}]]}'::json,
    'On Error — Update Failed', '{"main":[[{"node":"On Error — Log Audit","type":"main","index":0}]]}'::json,
    'On Error — Log Audit', '{"main":[[{"node":"On Error — Log n8n Run","type":"main","index":0}]]}'::json
  )::json
)
WHERE id = '${WORKFLOW_ID}';

UPDATE workflow_history
SET connections = (SELECT connections FROM workflow_entity WHERE id = '${WORKFLOW_ID}'),
    "updatedAt" = NOW()
WHERE "versionId" = (SELECT "activeVersionId" FROM workflow_entity WHERE id = '${WORKFLOW_ID}');
`;

const connSqlPath = join(process.cwd(), 'fix_execute_conn.sql');
writeFileSync(connSqlPath, connSql, 'utf8');
try {
  execSync(`docker cp "${connSqlPath}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/fix_execute_conn.sql`);
  const result2 = execSync(
    'docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/fix_execute_conn.sql',
    { encoding: 'utf8' }
  );
  console.log('Connections update:', result2);
} finally {
  try { unlinkSync(connSqlPath); } catch {}
}

console.log('Done! EXECUTE workflow updated with step IDs in prompt and fs-based prompt writing.');
