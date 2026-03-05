/**
 * Fixes n8n INGEST workflow error handling.
 * - Moves error connection targets from `error` key to `main[1]`
 * - Updates Code node JS with SSH exit code guards
 * - Improves error message extraction in On Error — Update Failed
 *
 * Usage: node scripts/fix-n8n-error-connections.mjs
 */
import pg from 'pg';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const WORKFLOW_ID = 'B2IuJap0ATyMOhyMFxelD';

const client = new pg.Client({
  host: 'localhost',
  port: 5439,
  user: 'postgres',
  password: 'xLDhCZVjtXvzinvLyKTp4DpPQ8hVx5GP',
  database: 'postgres',
});

async function main() {
  await client.connect();
  console.log('Connected to n8n postgres');

  // 1. Read current workflow
  const { rows } = await client.query(
    'SELECT nodes, connections, "activeVersionId" FROM workflow_entity WHERE id = $1',
    [WORKFLOW_ID]
  );
  if (rows.length === 0) throw new Error(`Workflow ${WORKFLOW_ID} not found`);

  const nodes = JSON.parse(JSON.stringify(rows[0].nodes));
  const connections = JSON.parse(JSON.stringify(rows[0].connections));
  const activeVersionId = rows[0].activeVersionId;
  console.log(`Found workflow, active version: ${activeVersionId}`);

  // 2. Fix connections: move error targets to main[1]
  let connFixed = 0;
  for (const [nodeName, outputs] of Object.entries(connections)) {
    if (outputs.error && outputs.error.length > 0) {
      if (!outputs.main) outputs.main = [[]];
      outputs.main[1] = outputs.error[0];
      delete outputs.error;
      connFixed++;
      console.log(`  Fixed connection: ${nodeName}`);
    }
  }
  console.log(`Fixed ${connFixed} node connections`);

  // 3. Update Code node JS
  const parseClaudeCode = readFileSync(
    resolve(__dirname, 'n8n-nodes/parse-claude-output.js'), 'utf-8'
  );
  const parseYtdlpCode = readFileSync(
    resolve(__dirname, 'n8n-nodes/parse-ytdlp-output.js'), 'utf-8'
  );

  // Improved error SQL for On Error \u2014 Update Failed
  // When continueErrorOutput items arrive, $json.error may be a string or an object
  const errorUpdateSql =
    "UPDATE submissions SET status = 'failed', " +
    "status_reason = '" +
    '{{ (typeof $json.error === "string" ? $json.error : ($json.error?.message ?? "Unknown error")).slice(0, 500).replace(/\'/g, "\'\'") }}' +
    "', processing_completed_at = NOW() " +
    "WHERE id = '{{ $(\"Webhook\").first().json.body.submission_id }}'";

  let nodesUpdated = 0;
  for (const node of nodes) {
    if (node.name === 'Parse Claude Output') {
      node.parameters.jsCode = parseClaudeCode;
      nodesUpdated++;
      console.log('  Updated node: Parse Claude Output');
    } else if (node.name === 'Parse yt-dlp Output') {
      node.parameters.jsCode = parseYtdlpCode;
      nodesUpdated++;
      console.log('  Updated node: Parse yt-dlp Output');
    } else if (node.name === 'On Error \u2014 Update Failed') {
      node.parameters.query = errorUpdateSql;
      nodesUpdated++;
      console.log('  Updated node: On Error \u2014 Update Failed');
    }
  }
  console.log(`Updated ${nodesUpdated} nodes`);

  // 4. Write back to workflow_entity
  await client.query(
    'UPDATE workflow_entity SET nodes = $1::json, connections = $2::json WHERE id = $3',
    [JSON.stringify(nodes), JSON.stringify(connections), WORKFLOW_ID]
  );
  console.log('Updated workflow_entity');

  // 5. Write back to workflow_history (active version)
  const histResult = await client.query(
    'UPDATE workflow_history SET nodes = $1::json, connections = $2::json WHERE "workflowId" = $3 AND "versionId" = $4',
    [JSON.stringify(nodes), JSON.stringify(connections), WORKFLOW_ID, activeVersionId]
  );
  console.log(`Updated workflow_history: ${histResult.rowCount} row(s)`);

  await client.end();
  console.log('\nDone! Restart n8n container to pick up changes:');
  console.log('  docker restart n8n_supabase_4e5f11ea_n8n-1');
}

main().catch((err) => {
  console.error('Error:', err.message);
  client.end();
  process.exit(1);
});
