/**
 * Fix SYNTHESIZE workflow prompt: data_handling enum values must match the Zod schema.
 * Schema: "none" | "public_only" | "pii_involved"
 * Prompt was using: "none|anonymize|encrypt|delete_after"
 *
 * Run: node web/scripts/fix-synthesize-prompt.mjs
 */

import { execSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';

const WORKFLOW_ID = 'b3fb8dbf29354ee1aab8';

// Read current jsCode
const rawResult = execSync(
  `docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -t -A -c "SELECT node->'parameters'->>'jsCode' FROM workflow_entity, json_array_elements(nodes) AS node WHERE id = '${WORKFLOW_ID}' AND node->>'name' = 'Build Synthesis Prompt'"`,
  { encoding: 'utf8' }
).trim();

console.log('Current code length:', rawResult.length);

// Fix data_handling enum values
let fixed = rawResult.replace(
  '"data_handling": "none|anonymize|encrypt|delete_after"',
  '"data_handling": "none|public_only|pii_involved"'
);

console.log('Fixed data_handling:', fixed.includes('public_only'));

// Escape single quotes for SQL
const escaped = fixed.replace(/'/g, "''");

const sql = `UPDATE workflow_entity
SET nodes = (
  SELECT json_agg(
    CASE
      WHEN node->>'name' = 'Build Synthesis Prompt' THEN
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

const sqlPath = join(process.cwd(), 'fix_synth_prompt.sql');
writeFileSync(sqlPath, sql, 'utf8');

try {
  execSync(`docker cp "${sqlPath}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/fix_synth_prompt.sql`);
  const result = execSync(
    'docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/fix_synth_prompt.sql',
    { encoding: 'utf8' }
  );
  console.log('SQL result:', result);
} finally {
  try { unlinkSync(sqlPath); } catch {}
}

console.log('Done! Restart n8n and re-trigger synthesize.');
