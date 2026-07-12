# Fix INGEST Pipeline Error Handling

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix n8n INGEST workflow error handling so SSH failures properly mark submissions as `failed`, fix reprocess route to clean stale data, and clean up currently stuck submissions.

**Architecture:** The n8n INGEST workflow has `onError: "continueErrorOutput"` on all processing nodes, which routes errors to `main[1]` (second main output). But the connections wire error targets to the `error` key instead of `main[1]`, so errors go nowhere. Fix the connections, add exit-code guards in Code nodes, fix the reprocess route to clean up stale records before re-triggering, and clean up current stuck state.

**Tech Stack:** n8n (workflow JSON in PostgreSQL), Next.js API routes (TypeScript/Drizzle ORM), PostgreSQL

---

## Context

### Root Cause
When `onError: "continueErrorOutput"` is set on an n8n node, errors route to `main[1]` (second output). But the workflow connections use the `error` key (a separate mechanism for unhandled crashes). Since `continueErrorOutput` catches errors before they reach the `error` path, the error items go to `main[1]` which has no connection — errors silently vanish.

### Current State
- 5 submissions stuck in `processing` (n8n completed but callback never fired)
- Duplicate `source_documents` from repeated reprocess attempts (up to 3 per submission)
- Prompt files left on shared volume: `C:\host-n8n-supabase\shared\prompt_*.txt`

### Key Files
- `web/src/app/api/submissions/[id]/reprocess/route.ts` — reprocess endpoint
- `web/src/app/api/submissions/[id]/callback/route.ts` — callback endpoint (reference only)
- `web/scripts/n8n-nodes/parse-claude-output.js` — Parse Claude Output node code
- `web/scripts/update-n8n-workflow-v2.mjs` — existing workflow update script (pattern to follow)
- `C:\scripts\claude-extract.sh` — Claude CLI wrapper (reference only)

### n8n Details
- Workflow ID: `B2IuJap0ATyMOhyMFxelD`
- n8n postgres: container `n8n_supabase_4e5f11ea_n8n-postgres-1`, user `postgres`, db `postgres`, host port 5439
- App postgres: container `supabase-db`, user `postgres`, db `AutonomousBusiness`
- Must update BOTH `workflow_entity` AND `workflow_history` (active version)

---

## Task 1: Clean Up Stuck Submissions

**Files:**
- Create: `web/scripts/cleanup-stuck-submissions.sql`

**Step 1: Write the cleanup SQL script**

This script resets the 5 stuck `processing` submissions to `failed`, removes duplicate source_documents (keeping only the newest per submission), and deletes orphaned prompt files reference.

```sql
-- cleanup-stuck-submissions.sql
-- Run against AutonomousBusiness database on supabase-db container

BEGIN;

-- 1. Mark stuck processing submissions as failed
UPDATE submissions
SET status = 'failed',
    status_reason = 'Stuck in processing — n8n error handling bug (continueErrorOutput → error key mismatch)',
    processing_completed_at = NOW()
WHERE status = 'processing'
  AND processing_started_at < NOW() - INTERVAL '10 minutes';

-- 2. Remove duplicate source_documents (keep newest per submission_id)
DELETE FROM source_documents
WHERE id NOT IN (
  SELECT DISTINCT ON (submission_id) id
  FROM source_documents
  ORDER BY submission_id, created_at DESC
);

-- 3. Log the cleanup in audit_log
INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, metadata)
SELECT 'batch_cleanup', 'submission', id, 'ingest', 'admin',
       jsonb_build_object('reason', 'n8n error handling fix — stuck processing cleanup')
FROM submissions
WHERE status = 'failed'
  AND status_reason LIKE 'Stuck in processing%';

COMMIT;
```

**Step 2: Run the cleanup script**

Run:
```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -f - < web/scripts/cleanup-stuck-submissions.sql
```

Or pipe it directly:
```bash
cat web/scripts/cleanup-stuck-submissions.sql | docker exec -i supabase-db psql -U postgres -d AutonomousBusiness
```

Expected: 5 submissions updated to `failed`, duplicate source_documents removed.

**Step 3: Verify the cleanup**

Run:
```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "SELECT status, count(*) FROM submissions GROUP BY status;"
```

Expected: 0 rows with `processing`, 5 with `failed`, 7 with `ingested`.

Run:
```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "SELECT submission_id, count(*) FROM source_documents GROUP BY submission_id HAVING count(*) > 1;"
```

Expected: 0 rows (no duplicates).

**Step 4: Clean up leftover prompt files from shared volume**

Run:
```bash
rm -f /c/host-n8n-supabase/shared/prompt_*.txt
```

**Step 5: Commit**

```bash
git add web/scripts/cleanup-stuck-submissions.sql
git commit -m "chore: add cleanup script for stuck processing submissions"
```

---

## Task 2: Fix Reprocess Route — Clean Stale Data

**Files:**
- Modify: `web/src/app/api/submissions/[id]/reprocess/route.ts`

The reprocess route currently resets the submission status and triggers n8n, but doesn't clean up stale `source_documents` or `processes` (and their cascading children) from previous attempts. This causes duplicate source_documents and potential unique constraint violations on processes.

**Step 1: Write the updated reprocess route**

Edit `web/src/app/api/submissions/[id]/reprocess/route.ts`. Add deletion of stale `processes` (cascade handles child tables) and `source_documents` before re-triggering. Use a transaction to ensure atomicity.

```typescript
import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, sourceDocuments, processes } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { triggerIngestWorkflow } from '@/lib/n8n/trigger';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  if (submission.status !== 'failed' && submission.status !== 'processing' && submission.status !== 'queued') {
    return apiError(
      'INVALID_STATUS',
      `Cannot reprocess a submission with status '${submission.status}'. Expected 'failed', 'processing', or 'queued'.`,
      409,
    );
  }

  const oldStatus = submission.status;

  // Clean up stale data and reset status in a transaction
  const [updated] = await db.transaction(async (tx) => {
    // Delete old processes (cascade deletes process_steps, techniques, etc.)
    await tx.delete(processes).where(eq(processes.submissionId, id));
    // Delete old source_documents
    await tx.delete(sourceDocuments).where(eq(sourceDocuments.submissionId, id));

    return tx
      .update(submissions)
      .set({
        status: 'queued',
        processingStartedAt: null,
        processingWorkerId: null,
        processingCompletedAt: null,
        statusReason: null,
      })
      .where(eq(submissions.id, id))
      .returning();
  });

  await logAudit({
    eventType: 'manual_reprocess',
    entityType: 'submission',
    entityId: id,
    stage: 'ingest',
    actor: 'user',
    oldValue: { status: oldStatus },
    newValue: { status: 'queued' },
  });

  await triggerIngestWorkflow({
    id: updated.id,
    url: updated.url,
    source: updated.source,
    annotations: updated.annotations ?? undefined,
  });

  return Response.json({ id: updated.id, status: updated.status });
}
```

Key changes from current code:
- Added `sourceDocuments` and `processes` imports
- Wrapped in `db.transaction()` to atomically clean up + reset
- Deletes `processes` (cascade handles all 7 child tables) and `source_documents` before resetting
- Also clears `processingCompletedAt` and `statusReason` on reset

**Step 2: Verify it compiles**

Run:
```bash
cd web && npx tsc --noEmit
```

Expected: No type errors.

**Step 3: Commit**

```bash
git add web/src/app/api/submissions/[id]/reprocess/route.ts
git commit -m "fix: reprocess route cleans stale source_documents and processes before re-triggering"
```

---

## Task 3: Fix n8n Workflow Error Handling

**Files:**
- Modify: `web/scripts/n8n-nodes/parse-claude-output.js` (add SSH exit code check)
- Create: `web/scripts/n8n-nodes/parse-ytdlp-output.js` (add SSH exit code check)
- Create: `web/scripts/fix-n8n-error-connections.mjs` (connection fix script)

### Step 1: Update Parse Claude Output with SSH exit code guard

Edit `web/scripts/n8n-nodes/parse-claude-output.js`. Add an exit code check at the top so that when SSH — Claude CLI returns code != 0, we throw immediately with a useful message instead of failing cryptically on `JSON.parse('')`.

```javascript
const sshResult = $input.first().json;

// Guard: SSH command failed (non-zero exit code)
if (sshResult.code !== 0) {
  throw new Error(
    `Claude CLI failed with exit code ${sshResult.code}. ` +
    `stderr: ${(sshResult.stderr || '').slice(0, 300)}. ` +
    `stdout: ${(sshResult.stdout || '').slice(0, 300)}`
  );
}

const stdout = (sshResult.stdout || '').trim();
const startTime = new Date($('Update to Processing').first().json.processing_started_at || Date.now()).getTime();
const extractionDurationMs = Date.now() - startTime;

let sourceMetadata;
let extractedProcesses;
try {
  // Claude CLI --output-format json returns { "type": "result", "result": "<text>" }
  const outer = JSON.parse(stdout);
  const resultText = (typeof outer.result === 'string') ? outer.result : stdout;

  // Try direct parse first
  try {
    const parsed = JSON.parse(resultText);
    sourceMetadata = parsed.source_metadata || {};
    extractedProcesses = parsed.processes || [];
  } catch {
    // Fall back: strip markdown fences if LLM ignored instructions
    const fenceMatch = resultText.match(/```(?:json)?\n?([\s\S]+?)\n?```/);
    if (fenceMatch) {
      const parsed = JSON.parse(fenceMatch[1]);
      sourceMetadata = parsed.source_metadata || {};
      extractedProcesses = parsed.processes || [];
    } else {
      throw new Error('Could not parse inner JSON from Claude result');
    }
  }
} catch (e) {
  throw new Error(`Claude output parse failed: ${e.message}. stdout (first 500): ${stdout.slice(0, 500)}`);
}

const ytdlp = $('Parse yt-dlp Output').first().json;
const webhook = $('Webhook').first().json.body;
const sourceDocId = $('Persist Source Document').first().json.id;

return [{
  json: {
    submissionId: webhook.submission_id,
    videoId: ytdlp.videoId,
    sourceDocumentId: sourceDocId,
    sourceMetadata,
    processes: extractedProcesses,
    extractionDurationMs
  }
}];
```

### Step 2: Create Parse yt-dlp Output with SSH exit code guard

Create `web/scripts/n8n-nodes/parse-ytdlp-output.js`. This is the current code from the n8n node with an SSH exit code guard added at the top.

```javascript
const sshResult = $input.first().json;

// Guard: SSH command failed (non-zero exit code)
if (sshResult.code !== 0) {
  throw new Error(
    `yt-dlp failed with exit code ${sshResult.code}. ` +
    `stderr: ${(sshResult.stderr || '').slice(0, 300)}. ` +
    `stdout: ${(sshResult.stdout || '').slice(0, 300)}`
  );
}

const stdout = sshResult.stdout || '';
const webhookBody = $('Webhook').first().json.body;

// Parse metadata line
const metaMatch = stdout.match(/META:([^\n]+)/);
if (!metaMatch) throw new Error('yt-dlp metadata not found. stdout: ' + stdout.slice(0, 300));

const parts = metaMatch[1].split('|||');
const videoId = (parts[0] || '').trim();
const title = (parts[1] || '').trim();
const channelName = (parts[2] || '').trim();
const uploadDate = (parts[3] || '').trim();
const duration = parseInt(parts[4] || '0') || 0;

// Extract transcript (everything after separator)
const sepIdx = stdout.indexOf('---TRANSCRIPT---\n');
let transcript = null;
let transcriptAvailable = false;

if (sepIdx >= 0) {
  const raw = stdout.slice(sepIdx + '---TRANSCRIPT---\n'.length).trim();
  if (raw && raw !== 'TRANSCRIPT_UNAVAILABLE') {
    transcript = raw;
    transcriptAvailable = true;
  }
}

return [{
  json: {
    videoId,
    title,
    channelName,
    uploadDate,
    duration,
    transcript,
    transcriptAvailable,
    submissionId: webhookBody.submission_id,
    submissionUrl: webhookBody.url,
    submissionSource: webhookBody.source,
    annotations: webhookBody.annotations || null
  }
}];
```

### Step 3: Create the connection fix + node update script

Create `web/scripts/fix-n8n-error-connections.mjs`. This script:
1. Fixes connections: moves `error` targets to `main[1]` for all `continueErrorOutput` nodes
2. Updates Code node JavaScript (Parse Claude Output + Parse yt-dlp Output)
3. Improves the "On Error — Update Failed" SQL to extract better error messages
4. Updates both `workflow_entity` and `workflow_history`

```javascript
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
  password: 'postgres',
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
      // Ensure main has at least 1 entry
      if (!outputs.main) outputs.main = [[]];
      // Add error targets as main[1]
      outputs.main[1] = outputs.error[0];
      // Remove the error key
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

  // Improved error SQL for On Error — Update Failed
  const errorUpdateSql =
    `UPDATE submissions SET status = 'failed', ` +
    `status_reason = '` +
    `{{ (typeof $json.error === "string" ? $json.error : ($json.error?.message ?? "Unknown error")).slice(0, 500).replace(/'/g, "''") }}` +
    `', processing_completed_at = NOW() ` +
    `WHERE id = '{{ $('Webhook').first().json.body.submission_id }}'`;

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
      console.log('  Updated node: On Error — Update Failed');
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
```

### Step 4: Run the fix script

Run:
```bash
cd web && node scripts/fix-n8n-error-connections.mjs
```

Expected output:
```
Connected to n8n postgres
Found workflow, active version: <uuid>
  Fixed connection: Write Prompt File
  Fixed connection: SSH — Claude CLI
  Fixed connection: Parse Claude Output
  Fixed connection: Parse yt-dlp Output
  Fixed connection: SSH — yt-dlp Extract
  Fixed connection: Build Extraction Prompt
  Fixed connection: Persist Source Document
  Fixed connection: HTTP — Callback to Next.js
Fixed 8 node connections
  Updated node: Parse Claude Output
  Updated node: Parse yt-dlp Output
  Updated node: On Error — Update Failed
Updated 3 nodes
Updated workflow_entity
Updated workflow_history: 1 row(s)
```

### Step 5: Restart n8n to pick up workflow changes

Run:
```bash
docker restart n8n_supabase_4e5f11ea_n8n-1
```

Wait a few seconds, then verify it's running:
```bash
docker ps | grep n8n.*n8n-1
```

### Step 6: Verify connections were fixed

Run:
```bash
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -t -c "SELECT connections::text FROM workflow_entity WHERE id = 'B2IuJap0ATyMOhyMFxelD';" | python -c "
import json, sys
conns = json.loads(sys.stdin.read().strip())
for name, outputs in conns.items():
    if 'error' in outputs:
        print(f'FAIL: {name} still has error key')
    main_count = len(outputs.get('main', []))
    if main_count > 1:
        print(f'OK: {name} has main[1] error route')
"
```

Expected: All nodes show `OK: ... has main[1] error route`, no `FAIL` lines.

### Step 7: Commit

```bash
git add web/scripts/n8n-nodes/parse-claude-output.js web/scripts/n8n-nodes/parse-ytdlp-output.js web/scripts/fix-n8n-error-connections.mjs
git commit -m "fix: n8n INGEST error handling — route continueErrorOutput to main[1]

The n8n workflow had onError: continueErrorOutput on all processing nodes,
which routes errors to main[1] (second output). But connections wired error
targets to the 'error' key (a different mechanism), so errors vanished silently.

- Move error connection targets from 'error' key to 'main[1]' for all 8 nodes
- Add SSH exit code guards in Parse Claude Output and Parse yt-dlp Output
- Improve error message extraction in On Error — Update Failed node"
```

---

## Task 4: Reprocess the 5 Failed Submissions

After Tasks 1-3 are complete and n8n is restarted.

**Step 1: Reprocess each failed submission via the API**

Run these sequentially (not all at once — space them out to avoid concurrent Claude CLI issues):

```bash
# List the failed submissions first
docker exec supabase-db psql -U postgres -d AutonomousBusiness -t -c \
  "SELECT id FROM submissions WHERE status = 'failed' ORDER BY submitted_at;"
```

Then reprocess one at a time, waiting for each to complete (~5 min each):

```bash
# Replace <ID> with each submission ID from the list above
curl -s -X POST http://localhost:3000/api/submissions/<ID>/reprocess | jq .
```

Wait ~5 minutes between each, then check status:
```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT id, status, status_reason FROM submissions ORDER BY submitted_at DESC;"
```

**Step 2: If any still fail, check error handling worked**

If a submission moves to `failed` (not stuck in `processing`), the fix is working. Check the status_reason for details:

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT id, status_reason FROM submissions WHERE status = 'failed';"
```

Also check audit_log for the error details:
```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT entity_id, metadata::text FROM audit_log WHERE event_type = 'status_change' AND (new_value::jsonb->>'status') = 'failed' ORDER BY created_at DESC LIMIT 10;"
```

**Step 3: Final verification**

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT status, count(*) FROM submissions GROUP BY status ORDER BY status;"
```

Expected: Most/all submissions in `ingested` status. Any that fail should have clear `status_reason` instead of being stuck in `processing`.
