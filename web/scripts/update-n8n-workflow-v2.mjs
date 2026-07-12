/**
 * Updates the n8n INGEST workflow for process-centric extraction (v2).
 * Updates BOTH workflow_entity AND workflow_history (active version).
 *
 * Usage: node scripts/update-n8n-workflow-v2.mjs
 */
import pg from 'pg';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const WORKFLOW_ID = 'B2IuJap0ATyMOhyMFxelD';

// n8n postgres connection (port 5439 on host)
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

  // 1. Read current workflow nodes
  const { rows } = await client.query(
    'SELECT nodes, "activeVersionId" FROM workflow_entity WHERE id = $1',
    [WORKFLOW_ID]
  );
  if (rows.length === 0) throw new Error(`Workflow ${WORKFLOW_ID} not found`);

  const nodes = JSON.parse(JSON.stringify(rows[0].nodes)); // deep clone
  const activeVersionId = rows[0].activeVersionId;
  console.log(`Found workflow with ${nodes.length} nodes, active version: ${activeVersionId}`);

  // 2. Read updated node code from files
  const buildPromptCode = readFileSync(resolve(__dirname, 'n8n-nodes/build-extraction-prompt.js'), 'utf-8');
  const parseOutputCode = readFileSync(resolve(__dirname, 'n8n-nodes/parse-claude-output.js'), 'utf-8');

  // New callback body expression
  const callbackJsonBody = '={{ JSON.stringify({ submission_id: $json.submissionId, video_id: $json.videoId, source_document_id: $json.sourceDocumentId, extraction_result: { source_metadata: $json.sourceMetadata, processes: $json.processes }, metadata: { extraction_duration_ms: $json.extractionDurationMs } }) }}';

  // 3. Update nodes in-place
  let updated = 0;
  for (const node of nodes) {
    if (node.name === 'Build Extraction Prompt') {
      node.parameters.jsCode = buildPromptCode;
      updated++;
      console.log('  Updated: Build Extraction Prompt');
    } else if (node.name === 'Parse Claude Output') {
      node.parameters.jsCode = parseOutputCode;
      updated++;
      console.log('  Updated: Parse Claude Output');
    } else if (node.name === 'HTTP — Callback to Next.js') {
      node.parameters.jsonBody = callbackJsonBody;
      updated++;
      console.log('  Updated: HTTP — Callback to Next.js');
    }
  }

  if (updated !== 3) {
    throw new Error(`Expected 3 nodes updated, got ${updated}`);
  }

  // 3b. Read connections and rewire: Build Extraction Prompt → SSH — Claude CLI
  //     (bypass the "Write Prompt File" Execute Command node to avoid E2BIG on large transcripts)
  const { rows: connRows } = await client.query(
    'SELECT connections FROM workflow_entity WHERE id = $1',
    [WORKFLOW_ID]
  );
  const connections = JSON.parse(JSON.stringify(connRows[0].connections));

  // "Build Extraction Prompt" main[0] currently → "Write Prompt File"
  // Rewire to → "SSH — Claude CLI"
  if (connections['Build Extraction Prompt']?.main?.[0]) {
    const mainOut = connections['Build Extraction Prompt'].main[0];
    const wpIdx = mainOut.findIndex(d => d.node === 'Write Prompt File');
    if (wpIdx >= 0) {
      mainOut[wpIdx].node = 'SSH — Claude CLI';
      console.log('  Rewired: Build Extraction Prompt → SSH — Claude CLI (bypassing Write Prompt File)');
    }
  }

  // Remove "Write Prompt File" connections (it's now orphaned)
  if (connections['Write Prompt File']) {
    delete connections['Write Prompt File'];
    console.log('  Removed: Write Prompt File connections');
  }

  // 4. Write back to workflow_entity (nodes + connections)
  await client.query(
    'UPDATE workflow_entity SET nodes = $1::json, connections = $2::json WHERE id = $3',
    [JSON.stringify(nodes), JSON.stringify(connections), WORKFLOW_ID]
  );
  console.log('Updated workflow_entity (nodes + connections)');

  // 5. Write back to workflow_history (active version)
  const histResult = await client.query(
    'UPDATE workflow_history SET nodes = $1::json, connections = $2::json WHERE "workflowId" = $3 AND "versionId" = $4',
    [JSON.stringify(nodes), JSON.stringify(connections), WORKFLOW_ID, activeVersionId]
  );
  console.log(`Updated workflow_history: ${histResult.rowCount} row(s)`);

  await client.end();
  console.log('Done! n8n INGEST workflow updated for process-centric extraction.');
}

main().catch((err) => {
  console.error('Error:', err.message);
  client.end();
  process.exit(1);
});
