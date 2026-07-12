# Phase 10 — WORKFLOW_GEN: Library Process → n8n Workflow Generation Prompt

**Source:** `web/src/lib/workflow-designer/prompt.ts` (compileSpecToPrompt)
**Runner:** generic Claude Phase Runner (webhook `claude-phase`)
**Callback:** `/api/workflow-specs/{specId}/callback`
**Model:** claude-sonnet-4-6 (5 max turns)

Not a submission phase. The Workflow Process Designer (`/library/[id]/workflow`)
lets a human edit a structured **WorkflowSpec** (trigger type, per-step
automate/human_gate/skip modes, tool hints, credential keys, inputs/outputs,
error policy) for a library process. The REAL prompt is compiled per-spec by
`compileSpecToPrompt` — this file documents the contract, it is not loaded at
runtime.

## Callback contract

Claude returns the n8n workflow JSON as THE result object, so the Claude Phase
Runner's parser spreads its keys at the TOP level of the callback payload:
`name`, `nodes`, `connections`, `settings` arrive alongside `spec_id`,
`library_process_id`, `run_id`, `phase`, and `metadata`. The callback route
reconstructs the workflow via `reconstructWorkflowJson` (pick of the four
workflow keys), runs `validateWorkflowJson`, and stores a versioned row in
`workflow_artifacts` together with the exact compiled prompt
(`workflow_specs.spec._lastCompiledPrompt`, copied to `prompt_used`).

Generated workflows are only ever imported to n8n **inactive**, by an explicit
human click on the artifact's "Import to n8n" button.

---

## Compiled prompt shape (per-spec)

```
You are an expert n8n workflow engineer. Design a complete, import-ready n8n
workflow implementing the business process specified below.

## Workflow            — name + description from the spec
## Trigger             — manual | webhook(path) | schedule(cron);
                         reusable:true → Execute Workflow Trigger sub-workflow
## Inputs              — name/description/example list
## Process Steps       — every spec step with [mode], instruction, tool hint,
                         credential placeholder instruction, notes
## Expected Outputs    — name/description list
## Error Handling      — stop | continue_and_flag
## HARD RULES          — see below
```

## Hard rules (machine-validated by `lib/workflow-designer/validate.ts`)

1. Output ONLY one valid JSON object — no fences, no commentary.
2. Top-level fields EXACTLY: `name`, `nodes`, `connections`, `settings`.
3. Every node has `id`, `name`, `type`, `typeVersion`, `position`, `parameters`;
   names and ids unique.
4. First node is the trigger matching the spec's trigger; exactly one trigger.
5. Each `automate` step → appropriate n8n node(s) named after the step.
6. Each `human_gate` step → explicit Wait/manual-approval node named after the
   step.
7. `skip` steps are omitted but listed in a "Skipped steps" sticky note.
8. NEVER real credentials — placeholders `REPLACE_WITH_<CREDENTIAL_KEY>` only.
9. Every connection references an existing node name; ONLY the `main`
   connection key (never `error` — the continueErrorOutput lesson).
10. Include a sticky-note node summarizing inputs/outputs/setup.
