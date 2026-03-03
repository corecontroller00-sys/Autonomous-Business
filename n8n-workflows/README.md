# n8n Workflow Setup

## Import Order

1. `phase-01-ingest-workflow.json` — Main INGEST pipeline
2. `phase-01-stuck-job-recovery.json` — Periodic stuck job recovery (every 5 min)

**How to import:** n8n → Workflows → New → Import from file

---

## Required Credentials

Before activating, configure these credentials in n8n (Settings → Credentials):

### 1. Postgres — AutonomousBusiness

| Field | Value |
|-------|-------|
| Host | `supabase-pooler` (Docker internal) or `localhost` |
| Port | `5432` |
| Database | `AutonomousBusiness` |
| User | `postgres.local-pooler` |
| Password | *(from supabase-pooler container env: POSTGRES_PASSWORD)* |
| SSL | Off |

After creating, replace `__POSTGRES_CREDENTIAL_ID__` in both workflow JSONs with the actual credential ID, or re-select it in the node editor UI.

### 2. SSH Password (already exists)

The SSH credential with ID `9mMCPfH4EiQ4Ky5l` is already configured from the existing "Claude Code Call" workflow. Both SSH nodes reference it automatically.

---

## Post-Import Configuration

### Next.js callback URL

The "HTTP — Callback to Next.js" node uses `host.docker.internal:3000`. If this doesn't resolve in your Docker setup, replace with your host machine's IP address:

```
http://192.168.x.x:3000/api/submissions/{{ $json.submissionId }}/callback
```

### Webhook Secret

The webhook trigger does not enforce a secret by default. To add header verification, add a Code node after the Webhook node:

```javascript
const secret = $input.first().json.headers['x-webhook-secret'];
if (secret !== 'your-secret-here') throw new Error('Unauthorized');
return $input.all();
```

### Activate

1. Activate "Phase 01 — INGEST" first
2. Then activate "INGEST — Stuck Job Recovery"
3. The webhook URL will be: `http://localhost:5678/webhook/ingest`

---

## yt-dlp Notes

- yt-dlp runs as `python -m yt_dlp` (not on PATH)
- Subtitles are downloaded to `/tmp/ytdlp_<video_id>.en.srt` on the host
- If yt-dlp fails to extract captions (e.g., video has no captions), the transcript field will be `null` and Claude will receive a note about unavailability
- Supadata fallback: add an IF node after "Parse yt-dlp Output" checking `$json.transcriptAvailable === false`, then route to an HTTP Request node calling the Supadata API

---

## Workflow Architecture

```
Webhook → Update to Processing → Log Audit → SSH: yt-dlp →
Parse yt-dlp → Persist Source Doc → Log yt-dlp Cost →
Build Prompt → SSH: Claude CLI → Parse Claude →
HTTP: Callback → Log n8n Run

Error path (from SSH nodes):
→ Update to Failed → Log Audit → Log n8n Run (error)
```
