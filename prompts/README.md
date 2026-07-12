# Pipeline Prompts

All prompts used by the 8-phase autonomous business idea testing pipeline.

Each file contains the prompt template as sent to Claude. Since the Claude Phase Runner cutover, prompt assembly happens **app-side**: the Next.js prompt builders in `web/src/lib/prompts/build/` load these templates, fill in the per-submission data, and hand the finished prompt to n8n. The n8n workflows no longer contain per-phase prompt logic.

## Workflow map

### INGEST (phase 01)

| Phase | Prompt file | Workflow | Notes |
|-------|-------------|----------|-------|
| 01 INGEST | `01-ingest.md` | `n8n-workflows/ingest-v3.json` (INGEST v3) | Process extraction from video transcripts; process-centric (v3) model |

### Phases 02–08 — generic Claude Phase Runner

Phases 02–08 all run through a **single generic n8n workflow**: the Claude Phase Runner (`n8n-workflows/claude-phase-runner.json`, webhook path `claude-phase`). The runner is phase-agnostic — it receives a pre-built prompt plus a phase name, executes Claude CLI over SSH, and posts the result to the phase's callback URL.

Per-phase configuration (max turns, timeout, model, callback path, prompt template, stuck-job threshold) lives in `web/src/lib/n8n/phase-config.json`, and the app-side prompt builders live in `web/src/lib/prompts/build/`:

| Phase | Prompt file | Prompt builder | Callback |
|-------|-------------|----------------|----------|
| 02 ANALYZE | `02-analyze.md` | `build/analyze.ts` | `/api/processes/{processId}/analyze/callback` |
| 03 RESEARCH | `03-research.md` | `build/research.ts` | `/api/submissions/{submissionId}/research/callback` |
| 04 SYNTHESIZE | `04-synthesize.md` | `build/synthesize.ts` | `/api/submissions/{submissionId}/synthesize/callback` |
| 05 EXECUTE | `05-execute.md` | `build/execute.ts` | `/api/executions/{executionLogId}/callback` |
| 06 MONITOR | `06-monitor.md` | `build/monitor.ts` | `/api/executions/{executionLogId}/monitor/callback` |
| 07 DIAGNOSE | `07-diagnose.md` | `build/diagnose.ts` | `/api/executions/{executionLogId}/diagnose/callback` |
| 08 ITERATE | `08-iterate-plan-revision.md` | `build/plan-revision.ts` | `/api/revisions/{revisionId}/plan/callback` |

## Deprecated per-phase workflows (pending cutover cleanup)

The original one-workflow-per-phase deployments are superseded by the Claude Phase Runner but their n8n workflow IDs are kept here until the old workflows are deleted:

| Phase | Old workflow ID | Status |
|-------|-----------------|--------|
| 01 INGEST | B2IuJap0ATyMOhyMFxelD | deprecated — replaced by `ingest-v3.json` |
| 02 ANALYZE | NMvVGqFKQZsFQFxOG0IAM | deprecated — replaced by Claude Phase Runner |
| 03 RESEARCH | e13e49333df447a9b9d5 | deprecated — replaced by Claude Phase Runner |
| 04 SYNTHESIZE | b3fb8dbf29354ee1aab8 | deprecated — replaced by Claude Phase Runner |
| 05 EXECUTE | c9eb0255fd92453797ae | deprecated — replaced by Claude Phase Runner |
| 06 MONITOR | af0da08ab04f4b0cb0e4 | deprecated — replaced by Claude Phase Runner |
| 07 DIAGNOSE | 42e41a5aa73844509efd | deprecated — replaced by Claude Phase Runner |
| 08 ITERATE | (created via script) | deprecated — replaced by Claude Phase Runner |

## Reference Prompts (design specs, not directly deployed)

| File | Description |
|------|-------------|
| `ref-ingest-detailed.md` | Full design doc for INGEST prompt (v2) |
| `ref-analyze-gap-template.md` | Template-based ANALYZE prompt (v1, uses framework variants) |
| `ref-analyze-business-plan.md` | Standalone business plan gap analyzer (human-facing) |
| `ref-research-credibility.md` | Research credibility scoring spec |
| `ref-synthesize-playbook.md` | Playbook generation spec with MVT framework |
| `ref-diagnose-spec.md` | Full diagnosis agent spec |
