-- Update n8n INGEST workflow for process-centric extraction (v2)
-- Must update BOTH workflow_entity AND workflow_history for changes to take effect

-- Step 1: Update "Build Extraction Prompt" node jsCode
UPDATE workflow_entity
SET nodes = (
  SELECT jsonb_agg(
    CASE
      WHEN elem->>'name' = 'Build Extraction Prompt' THEN
        jsonb_set(elem, '{parameters,jsCode}', to_jsonb(
'const ytdlp = $(''Parse yt-dlp Output'').first().json;
const webhook = $(''Webhook'').first().json.body;

// Format upload date as YYYY-MM-DD
let publishedDate = ''Unknown'';
if (ytdlp.uploadDate && ytdlp.uploadDate.length === 8) {
  publishedDate = `${ytdlp.uploadDate.slice(0,4)}-${ytdlp.uploadDate.slice(4,6)}-${ytdlp.uploadDate.slice(6,8)}`;
}

const PROMPT_TEMPLATE = `You are a **Process Extraction Specialist** — you read source material and produce a library of executable processes. Each process is a standalone, actionable procedure for accomplishing a specific business task.

You do not evaluate whether processes are good or bad. You extract what the source describes, rate instructional depth honestly, and cite everything.

Your output feeds a pipeline where errors compound across 7 subsequent stages. Every summarized-away instruction, every inflated depth score, every missing technique degrades every decision downstream. Be rigorous. Be detailed. Be honest.

---

Annotations: {{annotations}}

---

Source Context:
- URL: {{source_url}}
- Creator: {{source_creator}}
- Published date: {{source_published_date}}
- Source type: {{source_type}}

For youtube_video sources, citation timestamps use MM:SS format.

---

Phase 1 — Source-Level Classification:
Classify the overall source (not individual processes):
- business_model_type: service | ecommerce | content_creator | marketplace | saas | community | devtool | other
- classification_confidence: 0.0-1.0 (below 0.3 = other)
- summary: max 500 chars — what does the source cover?
- category_tags: 3-7 freeform tags
- time_sensitivity: evergreen | trending | time_boxed | unknown
- market_window_deadline: date if time_boxed, else null

Phase 2 — Process Identification:
Scan for every distinct standalone process. Different goals = different processes. A source about "starting a dropshipping store" might contain: product sourcing (detailed), store setup (detailed), Facebook ads (overview), email marketing (barely mentioned) = 4 processes.

Phase 3 — Depth Scoring (0.0-1.0 per process):
- 0.8-1.0: Comprehensive — detailed steps, tips, gotchas, techniques, decision frameworks. Executable from this source alone.
- 0.5-0.79: Substantial — main steps with some specifics, but gaps remain.
- 0.2-0.49: Overview — high level what-to-do without how.
- 0.0-0.19: Mentioned in passing.
DEPTH HONESTY IS CRITICAL. A video great on sourcing (0.9) but hand-wavy on marketing (0.15) should reflect that asymmetry.

Phase 4 — Rich Extraction Per Process:
- steps: step_number, title, instruction (ACTUAL HOW-TO not summary — "Go to AliExpress, search keyword, filter by 4+ stars" NOT "Find a supplier"), tips[], gotchas[], expected_duration, citation_timestamp_start/end, citation_quote, confidence
- techniques: name, description, implementation, when_to_use, when_not_to_use, citation_*
- decision_frameworks: name, description, options[{option, pros[], cons[], when_best}], recommendation, citation_quote
- common_mistakes: mistake, consequence, fix, citation_quote
- tools: tool_name, purpose, is_required, alternatives[]
- metrics: metric_name, value (string), citation, verified (always false)
- assumptions: statement, risk_level (high/medium/low), your_context

RULES: Every step MUST have a citation. Do not merge steps. Do not add steps not in source. instruction field = actual how-to, not summary.

---

Return ONLY valid JSON. No markdown fences. No commentary.

{"source_metadata": {"business_model_type": "", "classification_confidence": 0.0, "summary": "", "category_tags": [], "time_sensitivity": "", "market_window_deadline": null}, "processes": [{"name": "", "category": "", "goal": "", "depth_score": 0.0, "prerequisites": [], "expected_outcome": "", "citation_timestamp_start": null, "citation_timestamp_end": null, "steps": [{"step_number": 1, "title": "", "instruction": "", "tips": [], "gotchas": [], "expected_duration": null, "citation_timestamp_start": null, "citation_timestamp_end": null, "citation_quote": "", "confidence": 0.0}], "techniques": [], "decision_frameworks": [], "common_mistakes": [], "tools": [], "metrics": [], "assumptions": []}]}

---

Source Transcript:

{{transcript}}`;

const transcript = ytdlp.transcript || ''(No transcript available)'';

const prompt = PROMPT_TEMPLATE
  .replace(''{{annotations}}'', webhook.annotations || ''None provided'')
  .replace(''{{source_url}}'', webhook.url)
  .replace(''{{source_creator}}'', ytdlp.channelName || ''Unknown'')
  .replace(''{{source_published_date}}'', publishedDate)
  .replace(''{{source_type}}'', ''youtube_video'')
  .replace(''{{transcript}}'', transcript);

// Escape single quotes for shell safety
const escapedPrompt = prompt.replace(/''/g, "''\"''\"''" );

const base64Prompt = Buffer.from(prompt).toString(''base64'');
return [{ json: { prompt, escapedPrompt, base64Prompt, submissionId: webhook.submission_id } }];'::text
        ))
      WHEN elem->>'name' = 'Parse Claude Output' THEN
        jsonb_set(elem, '{parameters,jsCode}', to_jsonb(
'const stdout = ($input.first().json.stdout || '''').trim();
const startTime = new Date($(''Update to Processing'').first().json.processing_started_at || Date.now()).getTime();
const extractionDurationMs = Date.now() - startTime;

let sourceMetadata;
let extractedProcesses;
try {
  // Claude CLI --output-format json returns { "type": "result", "result": "<text>" }
  const outer = JSON.parse(stdout);
  const resultText = (typeof outer.result === ''string'') ? outer.result : stdout;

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
      throw new Error(''Could not parse inner JSON from Claude result'');
    }
  }
} catch (e) {
  throw new Error(`Claude output parse failed: ${e.message}. stdout (first 500): ${stdout.slice(0, 500)}`);
}

const ytdlp = $(''Parse yt-dlp Output'').first().json;
const webhook = $(''Webhook'').first().json.body;
const sourceDocId = $(''Persist Source Document'').first().json.id;

return [{
  json: {
    submissionId: webhook.submission_id,
    videoId: ytdlp.videoId,
    sourceDocumentId: sourceDocId,
    sourceMetadata,
    processes: extractedProcesses,
    extractionDurationMs
  }
}];'::text
        ))
      WHEN elem->>'name' = 'HTTP — Callback to Next.js' THEN
        jsonb_set(elem, '{parameters,jsonBody}', to_jsonb(
'={{ JSON.stringify({ submission_id: $json.submissionId, video_id: $json.videoId, source_document_id: $json.sourceDocumentId, extraction_result: { source_metadata: $json.sourceMetadata, processes: $json.processes }, metadata: { extraction_duration_ms: $json.extractionDurationMs } }) }}'::text
        ))
      ELSE elem
    END
  )::json
  FROM jsonb_array_elements(nodes::jsonb) AS elem
)
WHERE id = 'B2IuJap0ATyMOhyMFxelD';

-- Step 2: Copy updated nodes to workflow_history (active version)
UPDATE workflow_history
SET nodes = (SELECT nodes FROM workflow_entity WHERE id = 'B2IuJap0ATyMOhyMFxelD')
WHERE "workflowId" = 'B2IuJap0ATyMOhyMFxelD'
AND "versionId" = (
  SELECT "activeVersionId" FROM workflow_entity WHERE id = 'B2IuJap0ATyMOhyMFxelD'
);
