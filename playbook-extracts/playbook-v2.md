# Execution Playbook v2

**Submission:** https://www.youtube.com/watch?v=9zBtU1mwOR4  
**Playbook ID:** `fe8999d8-555e-4dc2-8a41-a86b36627c04`  
**Status:** approved  
**Created:** 2026-03-06 08:32:37.118665+00  
**Budget Cap:** $150.00  
**Time Budget:** 14 days  

---

## Minimum Viable Test (MVT)

| Field | Value |
|-------|-------|
| **Test Type** | prototype |
| **MVT Score** | 6/10 |
| **Estimated Cost** | $15 |
| **Estimated Hours** | 18h |

### Core Assumption

An n8n pipeline can reliably scrape Instagram reels from AI/automation niche accounts, transcribe their audio via OpenAI Whisper, and generate an on-brand 80-120 word script via GPT-4o that a human reviewer rates ≥6/10 for post-readiness — at a total cost of ≤$0.15 per usable script and without requiring manual intervention per reel

### Success Threshold

≥3 of 5 scraped reels produce a human-approved script (≥6/10 rating) at ≤$0.15 cost per reel, with the pipeline completing end-to-end without manual intervention for ≥60% of reels across 2 consecutive daily runs

### Failure Threshold

Fewer than 1 of 5 reels produces an approvable script after 3 few-shot prompt iterations, OR cost per reel exceeds $0.50, OR ≥80% of scrape attempts are blocked by Instagram anti-scraping measures within the first 7 days

---

## Abandon Criteria

| Criterion | Value |
|-----------|-------|
| **Max Iterations** | 3 |
| **Max Total Spend** | $150 |
| **Max Wall Clock Days** | 14 |
| **Zero Signal After MVT** | Yes |
| **Declining Trend Iterations** | 3 |
| **Core Assumption Miss Multiplier** | 3x |

---

## Execution Steps

### Step 1: Legal and compliance risk assessment: Review Instagram ToS Section 3

**Full Action:**

Legal and compliance risk assessment: Review Instagram ToS Section 3.2 (prohibiting automated data collection) and Meta Platform Terms. Document a written risk posture decision — either (a) accept ToS risk with mitigations (residential proxies, rate limiting, no commercial redistribution of raw content) or (b) pivot to a scraping-permitted source such as YouTube Shorts via the official YouTube Data API v3 or TikTok public feeds. If using this for commercial content distribution, seek legal review before proceeding with Instagram scraping.

**Tools Required:** Meta Platform Terms documentation, legal review

**Automation Tier:** `manual`

**Success Criteria:**

Written decision document exists: either a signed-off risk acceptance with named mitigations, or a confirmed alternative content source that does not violate ToS

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 2h | public_only |

**Fallback:**

Pivot to YouTube Shorts via official YouTube Data API v3 (10,000 free units/day, no ToS conflict). Apify has a YouTube Shorts actor with equivalent output schema.

---

### Step 2: Google Cloud Console setup: Create a new GCP project

**Full Action:**

Google Cloud Console setup: Create a new GCP project. Navigate to APIs & Services > Library and explicitly enable the Google Sheets API (required separately from OAuth credential creation — omitting this causes 403 'API not enabled' errors). Go to Credentials > Create OAuth 2.0 Client ID (type: Web application). Add the authorized redirect URI: https://your-n8n-host/rest/oauth2-credential/callback before attempting OAuth. Copy Client ID and Client Secret. Store both in n8n's Credentials store under a Google Sheets credential — do not hardcode in node configuration. If using n8n Cloud, use the one-click 'Sign in with Google' flow instead to skip all manual GCP steps.

**Tools Required:** Google Cloud Console, n8n Credentials store

**Automation Tier:** `manual`

**Success Criteria:**

n8n Google Sheets credential shows Connected status and a test Get Rows operation on the target sheet returns data without a 403 error

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 1h | none |

**Fallback:**

Switch to n8n Cloud tier to use one-click Google OAuth and eliminate manual GCP setup. Alternatively, use Airtable or Notion as the database — both have native n8n nodes that avoid Google OAuth complexity entirely.

**Dependencies:** Steps 1

---

### Step 3: Create Google Sheets database: Create a new Google Sheet named 'Instagram Reel Database'

**Full Action:**

Create Google Sheets database: Create a new Google Sheet named 'Instagram Reel Database'. Rename Sheet1 to 'Reals'. Add 16 column headers in Row 1: id, timestamp, short_code, caption, hashtags, url, comments_count, first_comment, display_url, video_url, likes_count, video_view_count, owner_username, video_duration, scraped_transcript, new_transcript. Freeze Row 1 via View > Freeze > 1 row. Confirm the sheet is owned by or explicitly shared with the Google account authenticated in the n8n OAuth credential — a permission mismatch produces a silent 403 on append.

**Tools Required:** Google Sheets

**Automation Tier:** `manual`

**Success Criteria:**

Sheet has 16 correct column headers in Row 1, header row is frozen, and the n8n Google Sheets Append Row node can write a test row without permission or field-name errors

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 0.5h | public_only |

**Fallback:**

If Google Sheets authentication remains broken after 30 minutes of debugging: substitute Airtable (free tier supports the required schema, n8n native node, no OAuth complexity) and migrate the sheet structure there.

**Dependencies:** Steps 2

---

### Step 4: Apify actor setup and proxy configuration: On apify

**Full Action:**

Apify actor setup and proxy configuration: On apify.com, search 'Instagram Reels' and select the Apify-maintained actor (Apify logo). In the actor input form, configure: target usernames (1-2 AI/automation accounts), 'Maximum reels per profile': 5. Critically, configure Residential Proxy in the proxy settings — datacenter IPs are immediately and consistently blocked by Instagram; this is not optional. Run the actor in the Apify UI. Inspect the JSON output to verify field names exactly as returned (note camelCase vs snake_case, e.g., videoUrl vs video_url). Record the actor ID from the page URL and substitute the forward slash with a tilde for API calls (e.g., apify/instagram-reel-scraper becomes apify~instagram-reel-scraper). Test that at least one returned video_url is accessible in a browser within 1 hour of scrape.

**Tools Required:** Apify, Apify Residential Proxy

**Automation Tier:** `semi`

**Success Criteria:**

Actor run returns ≥3 reels with non-null id, video_url, and caption fields. At least one video_url loads in browser within 60 minutes of scrape. Exact output field names are documented for use in n8n mapping.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $2 | 1h | public_only |

**Fallback:**

If actor is broken or Instagram-blocked: search Apify marketplace for alternative Instagram Reels actors. If all Instagram actors fail: pivot to YouTube Shorts source (YouTube Data API v3, free, no proxy required). For MVT only: manually download 5 reels and upload MP4s directly to test the transcription and script generation steps.

**Dependencies:** Steps 1

---

### Step 5: Build n8n Apify HTTP Request node: In Apify API docs

**Full Action:**

Build n8n Apify HTTP Request node: In Apify API docs, locate the 'Run actor synchronously and get dataset items' endpoint — not 'Run actor synchronously' (which starts the run but returns no data). Test in Apify's built-in API explorer with your Bearer token, actor ID, and JSON input body copied from the actor's JSON tab. After a successful explorer test, click 'Copy curl'. In n8n, add an HTTP Request node, click 'Import from curl', paste the curl string. Replace the API token value in the Authorization header with a reference to an n8n Header Auth credential (do not hardcode the token). Set node timeout to 360 seconds minimum. Set Response Format to JSON. Pin the output after a successful run by hovering the output panel and pressing P.

**Tools Required:** n8n, n8n HTTP Request node, Apify API

**Automation Tier:** `semi`

**Success Criteria:**

n8n HTTP Request node returns a JSON array of ≥3 reels with all expected fields. Node completes without timeout error at a batch size of 5 reels. Apify API token is stored in n8n Credentials, not in the node body.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $1 | 1.5h | public_only |

**Fallback:**

If sync endpoint times out at higher reel counts: switch to Apify's async run endpoint with an n8n polling loop (HTTP Request node checking run status every 15s until complete). If n8n's HTTP timeout is not configurable on your tier: use the Apify n8n community node instead.

**Dependencies:** Steps 4

---

### Step 6: Implement deduplication logic in n8n: After the Apify node

**Full Action:**

Implement deduplication logic in n8n: After the Apify node, add a Loop (Split in Batches) node set to batch size 1 — this rate-limits Google Sheets API calls to 1 per item, preventing 429 quota errors. Add a Google Sheets Get Rows node filtered by column 'id' equals {{$json.id}}. Enable 'Output data even if no results found' — without this, new reels (zero rows found) produce no output and are silently dropped by the downstream Merge node. Add a Merge node: Mode: Combine, Type: Keep Non-Matches, match field: id. Connect Input 1 to Google Sheets Get Rows output; connect Input 2 to Apify data routed around the lookup. Verify with a deliberate test: one ID already in the sheet, one not — Merge node must output exactly 1 item.

**Tools Required:** n8n Loop node, n8n Google Sheets node, n8n Merge node

**Automation Tier:** `semi`

**Success Criteria:**

Merge node outputs exactly the count of reels with IDs absent from the sheet. Re-running with identical input produces 0 output items after first successful run. Google Sheets API returns no 429 errors at batch size 1.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 2h | public_only |

**Fallback:**

If Merge node anti-join logic is unreliable across n8n versions: replace with an IF node after Google Sheets Get Rows — continue only if returned row count equals 0. Simpler and equivalent deduplication logic.

**Dependencies:** Steps 3, 5

---

### Step 7: Build video download and Whisper transcription nodes: Add an HTTP Request node after the deduplicati

**Full Action:**

Build video download and Whisper transcription nodes: Add an HTTP Request node after the deduplication Merge node. Set Method: GET, URL: {{$json.video_url}}. Set Response Format to 'File' (binary) — this is mandatory; the default JSON setting corrupts binary MP4 data and will silently break the Whisper call. Add error handling: if HTTP response status is not 200 or content-type is not video/mp4 (e.g., an HTML login-redirect page from Instagram blocking the request), route to an error log node and skip to the next item. Add n8n OpenAI node: Resource: Audio, Operation: Transcribe Recording. Set 'Input Binary Field Name' to 'data'. Set language parameter explicitly (e.g., 'en') rather than relying on auto-detection. Connect OpenAI API key via n8n Credentials store. Test within 2 hours of scraping to avoid signed CDN URL expiry. Pin transcription output after a successful run.

**Tools Required:** n8n HTTP Request node, OpenAI Whisper API, n8n OpenAI node

**Automation Tier:** `semi`

**Success Criteria:**

Whisper returns a non-empty text string matching the audible content of the reel. Error branch correctly catches and logs HTTP failures (403, 410, non-MP4 content-type) without crashing the workflow. Binary response format is confirmed set to 'File'.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $2 | 2h | public_only |

**Fallback:**

If video_url values consistently expire before download: move the HTTP Request download node to immediately after the Apify node (before any other processing) to minimize the window between scrape and download. If Whisper returns 429 rate limit errors: add a Wait node (30-second delay) between loop iterations.

**Dependencies:** Steps 5, 6

---

### Step 8: Build GPT-4o relevance filter and content generation node: Add n8n OpenAI node

**Full Action:**

Build GPT-4o relevance filter and content generation node: Add n8n OpenAI node, operation: Message a Model, model: gpt-4o, Temperature: 0.7. Configure three messages: (1) System: 'You are a helpful, intelligent admin assistant. We are an AI and automation Instagram channel. I am looking through news archives to find mentions of tools that I can repurpose into content for my channel.' (2) User task prompt specifying JSON output schema: {verdict: bool, tools: string[], step_by_step: string, search_prompt: string, suggestion: string} — instruct all non-verdict fields to be empty string/array when verdict is false. (3) User data message: 'Transcript: {{$json.text}}'. Add an IF node after: route verdict=true items to the script pipeline; route verdict=false items to an archive-only path that still appends metadata to Sheets but skips transcription and script generation. Test with 3 known-relevant and 2 known-irrelevant reels.

**Tools Required:** n8n OpenAI node, GPT-4o

**Automation Tier:** `semi`

**Success Criteria:**

Filter correctly classifies ≥4 of 5 test reels. JSON output parses cleanly with all 5 fields present for verdict=true items. Irrelevant reels exit via the false branch without triggering errors downstream.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $1 | 2h | public_only |

**Fallback:**

If JSON output is malformed or intermittently unparseable: add a Code node to parse and validate the JSON with try/catch, defaulting to verdict=false on parse failure. If classification accuracy is poor: add 2 few-shot examples directly into the filter prompt (one true, one false) to anchor the model's classification behavior.

**Dependencies:** Steps 7

---

### Step 9: Build Perplexity API research enrichment node: Obtain API key from perplexity

**Full Action:**

Build Perplexity API research enrichment node: Obtain API key from perplexity.ai > Settings > API. In Perplexity docs Quickstart, copy the sample curl — verify the model name has no trailing space (a known docs bug causing 'invalid model' errors). Import curl to n8n HTTP Request node via 'Import from curl'. Store the Perplexity API key as an n8n Header Auth credential. Replace the hardcoded query string with a valid n8n expression using full curly-brace wrapping: {{"Tell me three interesting or peculiar things about " + $json.search_prompt}}. Add a null guard before the node: if search_prompt is empty or null, skip the API call and output an empty string. Use model 'sonar' rather than 'sonar-pro' for cost efficiency on factual three-fact lookups. Add a Set node after the HTTP Request to extract the response text: {{$json.choices[0].message.content}}. Set 'Continue on Fail' on the HTTP Request node and handle errors with an empty string fallback so the script-writing node is not blocked by Perplexity downtime.

**Tools Required:** Perplexity API, n8n HTTP Request node

**Automation Tier:** `semi`

**Success Criteria:**

Node returns a non-empty string with 2-3 relevant facts for a known tool name. Set node correctly extracts the text content field. Null search_prompt input is handled gracefully without making an API call. HTTP errors produce an empty string fallback, not a workflow crash.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $1 | 1.5h | public_only |

**Fallback:**

If Perplexity is unavailable or costs exceed budget: replace with a GPT-4o call instructed to recall known facts from training data (no web search, free from the existing OpenAI credential). If Perplexity returns consistently off-topic results: add a system prompt constraining output to exactly 3 bullet points under 50 words each.

**Dependencies:** Steps 8

---

### Step 10: Build AI script rewriting node with few-shot examples: Add n8n OpenAI node

**Full Action:**

Build AI script rewriting node with few-shot examples: Add n8n OpenAI node, Message a Model, gpt-4o, Temperature: 0.7. Configure 5 messages in order: (1) System: 'You are a helpful, intelligent writing assistant. I run an AI and automation Instagram channel.' (2) User task prompt: JSON output schema {script: string}, rules array — casual Spartan tone, ~100 words, no poetic language, \n between sentences, end with 'comment [keyword] and I\'ll send it straight to your DMs'. (3) User few-shot example input: hardcoded verbose rough draft, tool name, perplexity facts, step-by-step guide, improvement suggestions for a real tool you have covered. (4) Assistant few-shot response: the actual published tight script in {"script": "..."} format — this contrast between long input and tight output is the primary tone transfer mechanism. (5) User live data message mapping all 5 fields with expressions, using .first() on Whisper output to handle n8n item index mismatches: rough_draft_script: {{$('Transcribe Video').first().json.text}}, tool_name: {{$json.tools.join(', ')}}, perplexity_output: {{$json.perplexity_content}}, step_by_step_guide: {{$json.step_by_step}}, suggestions_for_improvement: {{$json.suggestion}}.

**Tools Required:** n8n OpenAI node, GPT-4o

**Automation Tier:** `semi`

**Success Criteria:**

Output script is 80-120 words, casual tone, contains the CTA phrase, has newline breaks between sentences, and is substantively different from the input transcript. Human reviewer rates ≥6/10 for post-readiness on first run without prompt adjustment.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $1 | 3h | public_only |

**Fallback:**

If tone is consistently wrong: the few-shot example pair is the primary lever — improve it by using a more extreme contrast (longer, blander rough draft input vs. tighter published output). If JSON output is intermittently malformed: add a Code node to extract the script field with JSON.parse and a regex fallback.

**Dependencies:** Steps 8, 9

---

### Step 11: Build Google Sheets append and update nodes: (A) Append Row — place immediately after deduplication 

**Full Action:**

Build Google Sheets append and update nodes: (A) Append Row — place immediately after deduplication merge node, before any AI processing, to lock in the row early. Transform the hashtags array before appending: {{$json.hashtags.join(', ')}} — Google Sheets has no array cell type; raw array appends produce '[object Object]' corruption. Map all 14 metadata fields using manual field mapping. (B) Update Row — place after script rewriting node. Set 'Column to match on' to 'id'. Map id from the append step: {{$('Add Entries').item.json.id}}. Map scraped_transcript: {{$('Transcribe Video').item.json.text}}. Map new_transcript to the script field path in the GPT-4o output JSON. Update only these two columns to avoid overwriting already-correct metadata. Add a Wait node (2 seconds) in the loop to buffer against Google Sheets API quota limits.

**Tools Required:** n8n Google Sheets node (Append Row), n8n Google Sheets node (Update Row), Google Sheets

**Automation Tier:** `semi`

**Success Criteria:**

After processing 3 reels end-to-end, the Google Sheet contains 3 rows with all 14 metadata fields populated, hashtags stored as comma-separated strings, and both transcript columns filled. Re-running the workflow produces no new duplicate rows.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 1.5h | public_only |

**Fallback:**

If Google Sheets API quota is consistently exhausted: increase the Wait node delay to 5 seconds, or reduce the daily run batch size. If the hashtags field remains corrupted despite .join(): use a Code node to explicitly convert the array to a string before the append node.

**Dependencies:** Steps 3, 6, 7, 10

---

### Step 12: End-to-end pipeline integration test with 5 live reels: Unpin all pinned node data

**Full Action:**

End-to-end pipeline integration test with 5 live reels: Unpin all pinned node data. Set Apify to scrape 5 reels from 2 target accounts mixing known-relevant and known-irrelevant profiles. Run the full workflow live. Verify each stage: deduplication filters already-seen IDs, video downloads succeed before URL expiry, Whisper transcriptions are accurate, GPT-4o filter correctly classifies content, Perplexity returns relevant facts, final scripts are 80-120 words and on-brand, Google Sheet rows are correctly appended and updated with no duplicates. Log the cost per reel and any errors. The target cost is ≤$0.15 per reel across all API calls.

**Tools Required:** n8n, Google Sheets

**Automation Tier:** `semi`

**Success Criteria:**

≥3 of 5 reels complete the full pipeline without manual intervention. Each successful reel produces a script rated ≥6/10 by human review. Cost per completed reel is ≤$0.15. No duplicate rows appear in the sheet after the run.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $3 | 3h | public_only |

**Fallback:**

If fewer than 3 reels complete: identify the highest-frequency failure node and fix before re-testing. Most likely failure modes in priority order: (1) Instagram CDN URL expiry — move download node earlier, (2) proxy blocking — increase residential proxy rotation, (3) Whisper binary format error — confirm Response Format is set to File. Re-test with a 2-reel batch after each fix.

**Dependencies:** Steps 6, 7, 8, 9, 10, 11

---

### Step 13: Manual content review and quality gate: After each pipeline run

**Full Action:**

Manual content review and quality gate: After each pipeline run, review generated scripts in the Google Sheet. For each script evaluate: word count (target 80-120), tone (casual, Spartan, no poetic language), presence of the CTA phrase, factual accuracy of any Perplexity-sourced claims, and absence of content duplicating already-posted scripts. Approve scripts for the recording queue or flag for revision with a note. Track the approval rate across the first 7 days of production. Use approval rate as the primary feedback signal for few-shot example quality.

**Tools Required:** Google Sheets

**Automation Tier:** `manual`

**Success Criteria:**

≥50% of generated scripts approved for recording without revision by day 7. Approval rate improves to ≥70% by day 14 as the few-shot example pair is refined based on rejection patterns.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 0.5h | public_only |

**Fallback:**

If approval rate stays below 30% after 3 iterations of few-shot example refinement: the pipeline's quality ceiling is insufficient for direct use. Pivot to using generated scripts as rough drafts only, with a human editor doing light revision before recording — reducing the quality bar for the automated step.

**Dependencies:** Steps 12

---

### Step 14: Schedule workflow and activate production: Replace the manual trigger with an n8n Schedule trigger s

**Full Action:**

Schedule workflow and activate production: Replace the manual trigger with an n8n Schedule trigger set to run once daily at a consistent off-peak time (e.g., 06:00 UTC). Remove all pinned node data from every node in the workflow. Increase Apify limit to 10-20 reels per run across 5-10 target accounts. Activate the workflow. Monitor the first 3 automated runs in the n8n execution log. Configure cost alert thresholds in Apify and OpenAI billing dashboards at 50% of the monthly budget cap. After 7 consecutive days of stable automated runs with no manual intervention required, the pipeline is in production.

**Tools Required:** n8n Schedule trigger, Apify billing dashboard, OpenAI billing dashboard

**Automation Tier:** `full`

**Success Criteria:**

Workflow runs automatically for 7 consecutive days without manual intervention. Each run produces ≥1 script that passes the quality gate. Weekly total API spend is within budget. n8n execution log shows no unhandled errors.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $15 | 1h | public_only |

**Fallback:**

If automated runs fail silently without notification: add an n8n Error Trigger workflow that sends an email or Slack message on any execution failure. If Instagram blocking frequency increases after going to daily schedule: reduce to every 48 hours and cut reels-per-run to 5.

**Dependencies:** Steps 12, 13

---

## Cost & Time Summary

| Metric | Value |
|--------|-------|
| **Total Estimated Cost** | $26.00 |
| **Total Estimated Hours** | 22.5h |
| **Number of Steps** | 14 |
| **Manual Steps** | 4 |
| **Automated Steps** | 10 |
