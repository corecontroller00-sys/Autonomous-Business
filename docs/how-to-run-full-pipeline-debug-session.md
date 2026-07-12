# How to Run a Full Pipeline Debug & Build Session

## The Prompt Pattern That Works

When you want Claude to build, test, and fix the entire pipeline end-to-end without stopping to ask questions, use this pattern:

```
Continue the conversation from where it left off without asking the user any further questions.
Resume directly — do not acknowledge the summary, do not recap what was happening,
do not preface with "I'll continue" or similar. Pick up the last task as if the break never happened.
```

### Why It Works

1. **"without asking any further questions"** — Forces Claude to make decisions instead of asking for permission at every step. Claude will try something, check if it worked, fix it if not, and move on.

2. **"Resume directly"** — Prevents the summary/recap behavior that wastes context. Claude jumps straight into running commands.

3. **"Pick up the last task as if the break never happened"** — Gives Claude a clear starting point instead of re-analyzing the whole project.

## The Full Kickoff Prompt (For Starting Fresh)

If you're not continuing from a previous session, use something like:

```
Run the full pipeline end-to-end for submission [ID]. Start by checking the current
status, then trigger/fix each phase until the submission reaches the final state.
Do not ask me questions — make reasonable decisions, test them, and fix any errors
you encounter. Keep going until the pipeline completes or you hit something that
genuinely requires my input.
```

## What Made This Session Productive

### 1. The Debug Loop
Claude followed this loop naturally for each phase:
```
Trigger workflow → Wait for completion → Check status →
  If error: Read execution_data for error details → Fix root cause → Re-trigger
  If success: Verify data was persisted → Check if next phase auto-triggered → Move on
```

### 2. Key Commands Claude Used Repeatedly
```bash
# Check workflow execution status
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c \
  "SELECT id, status, EXTRACT(EPOCH FROM (COALESCE(\"stoppedAt\", NOW()) - \"startedAt\"))::int as elapsed_seconds
   FROM execution_entity WHERE \"workflowId\" = '<ID>' ORDER BY \"startedAt\" DESC LIMIT 1"

# Check submission status
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT status, status_reason FROM submissions WHERE id = '<ID>'"

# Get execution error details (n8n stores errors in execution_data)
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -t -A -c \
  "SELECT data::text FROM execution_data WHERE \"executionId\" = <ID>" > /tmp/exec_data.json

# Parse the error (n8n uses indexed JSON format)
node -e "
const data = JSON.parse(require('fs').readFileSync('C:/Users/Stitch/AppData/Local/Temp/exec_data.json', 'utf8'));
data.forEach((v, i) => {
  if (typeof v === 'string' && (v.includes('error') || v.includes('Invalid') || v.includes('400'))) {
    console.log('[' + i + ']', v.substring(0, 400));
  }
});
"

# Trigger a workflow manually
curl -s http://localhost:5678/webhook/<phase> -X POST \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: phase01-ingest-secret" \
  -d '{"submission_id": "<ID>"}'

# Reset submission status for retry
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "UPDATE submissions SET status = '<previous_status>', status_reason = NULL WHERE id = '<ID>'"

# Restart n8n after workflow DB changes
docker restart n8n && sleep 10 && curl -s -o /dev/null -w '%{http_code}' http://localhost:5678/healthz
```

### 3. The Fix Pattern for n8n Workflows
When a workflow needs updating, Claude used Node.js scripts (not inline SQL) because:
- SQL quoting is a nightmare with inline bash
- `docker cp` path translation breaks on Windows
- Node.js `execSync` with `docker cp` + `docker exec psql -f` is reliable

```javascript
// Pattern: write SQL to file, docker cp to container, execute
const sqlPath = join(process.cwd(), 'fix_something.sql');
writeFileSync(sqlPath, sql, 'utf8');
execSync(`docker cp "${sqlPath}" n8n_supabase_4e5f11ea_n8n-postgres-1:/tmp/fix.sql`);
execSync('docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -f /tmp/fix.sql');
unlinkSync(sqlPath);
```

### 4. Waiting for Long-Running Workflows
Claude used `sleep N && check_status` instead of polling loops:
- RESEARCH with web search: 3-7 minutes
- SYNTHESIZE/EXECUTE/DIAGNOSE: 2-5 minutes
- MONITOR: 2-3 minutes
- Check every 2-3 minutes, not every 10 seconds

## Common Failure Patterns & Fixes

| Symptom | Root Cause | Fix |
|---------|-----------|-----|
| n8n execution error in <1 second | SQL syntax error in Postgres node | Check for `''value''` double-escaping; use single quotes |
| "Invalid callback payload" 400 | Zod schema doesn't match Claude's JSON output | Relax strict enums to `z.string()`, accept union types for flexible fields |
| "error_max_turns" | Claude ran out of tool-use turns (web search) | Increase `--max-turns` or reduce input size |
| "No JSON found in Claude result" | Output too large, token limit hit | Reduce input items (e.g., 63 gaps → 5) |
| Parse node nests data under wrong key | `{ key: parsed }` instead of `{ ...parsed }` | Spread parsed result: `{ ...parsed, metadata }` |
| Missing fields in callback | Parse node doesn't forward all required IDs | Add `submission_id`, `performance_report_id` etc. from Build Prompt node |
| n8n execution "crashed" | SSH timeout or n8n OOM during long Claude call | Reduce input size, check n8n container memory |

## Tips for Future Sessions

1. **Start with a specific submission ID** — Don't make Claude create a new submission. Point it at an existing one stuck at a specific phase.

2. **Tell Claude the current state** — "Submission X is in status Y. Run it through the remaining phases."

3. **Let Claude make mistakes** — The debug loop is fast. Fixing a schema mismatch takes 2 minutes. Asking permission first wastes more time.

4. **Context window management** — Each phase takes ~5-10 messages to debug. A full 8-phase run needs context continuation. The session summary + "continue without questions" pattern handles this.

5. **Don't interrupt the wait loops** — When Claude is sleeping for a workflow to complete, let it finish. Interrupting resets the timing.
