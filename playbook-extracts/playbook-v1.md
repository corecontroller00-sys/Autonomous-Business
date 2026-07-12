# Execution Playbook v1

**Submission:** https://www.youtube.com/watch?v=9zBtU1mwOR4  
**Playbook ID:** `937c54a6-5dc1-409a-a241-afe28785a42a`  
**Status:** rejected  
**Created:** 2026-03-06 08:32:10.844731+00  
**Budget Cap:** $200.00  
**Time Budget:** 14 days  

---

## Minimum Viable Test (MVT)

| Field | Value |
|-------|-------|
| **Test Type** | prototype |
| **MVT Score** | 7/10 |
| **Estimated Cost** | $35 |
| **Estimated Hours** | 13h |

### Core Assumption

An automated n8n pipeline can discover relevant AI/automation tool reels from competitor Instagram accounts, transcribe the audio, and generate on-brand approximately 100-word scripts that are usable with minimal human editing — reducing content research and scripting time by at least 50% per video at a cost under $5 per usable script.

### Success Threshold

≥3 out of 10 processed reels produce a script rated usable by the channel owner without major revision, at a cost under $5 per usable script and with the pipeline completing without manual intervention

### Failure Threshold

Fewer than 1 out of 10 reels produces a usable script, or the pipeline requires manual intervention on more than 50% of runs, or cost per usable script exceeds $20, or Instagram blocking causes more than 50% of Apify runs to return empty results

---

## Abandon Criteria

| Criterion | Value |
|-----------|-------|
| **Max Iterations** | 3 |
| **Max Total Spend** | $500 |
| **Max Wall Clock Days** | 30 |
| **Zero Signal After MVT** | Yes |
| **Declining Trend Iterations** | 3 |
| **Core Assumption Miss Multiplier** | 3x |

---

## Execution Steps

### Step 1: Create a Google Cloud project

**Full Action:**

Create a Google Cloud project, enable the Google Sheets API explicitly under APIs & Services > Library, and create an OAuth 2.0 Client ID credential. Before clicking 'Create', register the n8n redirect URI (https://your-n8n-host/rest/oauth2-credential/callback for self-hosted; n8n Cloud provides this automatically). Download the client ID and client secret. If using n8n Cloud, skip OAuth setup entirely and use the built-in one-click Google sign-in.

**Tools Required:** Google Cloud Console

**Automation Tier:** `manual`

**Success Criteria:**

OAuth 2.0 credentials created, Google Sheets API status shows 'Enabled' in the API Library, redirect URI is pre-registered — no redirect_uri_mismatch or 403 API-not-enabled errors expected downstream.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 1h | none |

**Fallback:**

Switch to n8n Cloud to bypass self-hosted OAuth complexity entirely; one-click Google sign-in eliminates redirect URI configuration and most 403 failure modes.

---

### Step 2: Create a new Google Sheet named 'Instagram Reel Database'

**Full Action:**

Create a new Google Sheet named 'Instagram Reel Database'. Rename the default tab to 'Reals'. Add these 16 headers in Row 1: id, timestamp, short_code, caption, hashtags, url, comments_count, first_comment, display_url, video_url, likes_count, video_view_count, owner_username, video_duration, scraped_transcript, new_transcript. Freeze Row 1 via View > Freeze > 1 row. Share the sheet with the exact Google account used by the n8n OAuth credential to prevent 403 permission errors in multi-account setups.

**Tools Required:** Google Sheets

**Automation Tier:** `manual`

**Success Criteria:**

Sheet exists with all 16 headers in Row 1, Row 1 is frozen and remains visible when scrolling, sheet is editable by the n8n OAuth account.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 0.5h | public_only |

**Fallback:**

If Google Sheets proves too restrictive for array data or permissions management, substitute with Airtable (native array support, simpler OAuth) or Notion — both have first-class n8n integrations.

**Dependencies:** Steps 1

---

### Step 3: Set up the n8n instance (n8n Cloud strongly preferred to eliminate self-hosted OAuth redirect URI is

**Full Action:**

Set up the n8n instance (n8n Cloud strongly preferred to eliminate self-hosted OAuth redirect URI issues). In n8n, create a Google Sheets credential using the OAuth flow. Validate the connection by running a manual Get Rows operation against the Reals sheet — confirm it returns an empty array without authentication errors. Store all subsequent API keys (Apify, OpenAI, Perplexity) as named n8n Credentials rather than inline header strings to prevent exposure in workflow exports and logs.

**Tools Required:** n8n

**Automation Tier:** `semi`

**Success Criteria:**

Google Sheets Get Rows node returns an empty array (or existing rows) from the Reals sheet without 401 or 403 errors. n8n execution log shows successful credential exchange.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $20 | 1h | none |

**Fallback:**

For self-hosted failures: verify redirect URI matches exactly, confirm Google Sheets API is enabled (not just OAuth client created), and check that both client ID and secret are entered — all three are independent requirements that each cause distinct error modes.

**Dependencies:** Steps 1, 2

---

### Step 4: Create an Apify account

**Full Action:**

Create an Apify account. In the actor marketplace, locate the Apify-maintained Instagram Reels actor (Apify logo indicates official maintenance). Run a test with 2-3 target competitor Instagram usernames, limit 5 reels per profile, and explicitly configure residential proxies in the actor input — without residential proxies, Instagram's datacenter IP detection will cause inconsistent or immediate blocking. Inspect the returned JSON output schema carefully and document the exact field names (e.g., verify whether the actor returns 'videoUrl' or 'video_url', 'shortCode' or 'short_code') before building any column mappings in later steps.

**Tools Required:** Apify

**Automation Tier:** `manual`

**Success Criteria:**

Test run returns ≥5 reel records with non-null values for id, video_url (or equivalent), and caption. Actual JSON field names documented. Residential proxy configured and run completed without Instagram challenge responses.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $5 | 1h | public_only |

**Fallback:**

If Instagram blocks Apify actor consistently: test alternative actors in the Apify marketplace, evaluate RapidAPI-based Instagram scrapers, or pivot to manually curating a seed list of reel URLs from competitor research to test the transcription and scripting pipeline independently of the scraping layer.

---

### Step 5: In n8n

**Full Action:**

In n8n, add an HTTP Request node targeting Apify's 'run-sync-get-dataset-items' endpoint (not 'run actor synchronously' — the latter returns no data in the response body). Import the curl command from Apify's API explorer after a successful UI test. Store the Apify API token in an n8n Header Auth credential rather than hardcoding it in the node body. Set the HTTP node timeout to 300 seconds. In the actor input JSON body, set maximum reels per profile to 10 across 3 target accounts. Convert the actor URL format from slash-separated (apify/actor-name) to tilde-separated (apify~actor-name) before the API call. Pin output after a successful run to avoid repeated Apify charges during downstream development.

**Tools Required:** n8n, Apify API

**Automation Tier:** `semi`

**Success Criteria:**

n8n HTTP Request node returns ≥10 reel JSON objects with id, video_url, and caption fields. No timeout, 404 (wrong actor ID format), or 401 errors. Pinned output visible in node panel.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $3 | 1h | public_only |

**Fallback:**

If the sync endpoint times out for >10 reels: reduce to 5 reels per run per schedule cycle, or switch to Apify's async run endpoint with a webhook callback to n8n. If 404 persists despite tilde separator, verify the actor slug directly in the Apify UI URL bar.

**Dependencies:** Steps 3, 4

---

### Step 6: Build the deduplication logic in n8n as a three-node sequence: (1) Add a Split In Batches node set t

**Full Action:**

Build the deduplication logic in n8n as a three-node sequence: (1) Add a Split In Batches node set to batch size 1 — this rate-limits Google Sheets API calls to one per reel, preventing quota exhaustion. (2) Add a Google Sheets Get Rows node filtered on column 'id' equals {{$json.id}}; enable the 'Output data even if no results found' option — without this, new reels (zero results) produce no output and are silently dropped before reaching the Merge node. (3) Add a Merge node in Combine mode with type Keep Non-Matches, match field 'id', with Input 1 from the Google Sheets lookup and Input 2 from the Apify data routed around the lookup. Validate with two explicit test cases: one reel ID already in the sheet (expected: filtered out) and one new reel ID (expected: passes through).

**Tools Required:** n8n, Google Sheets

**Automation Tier:** `semi`

**Success Criteria:**

Merge node outputs exactly 1 item when given 1 existing and 1 new reel ID. Outputs 0 items when both IDs already exist in the sheet. Both test cases pass without manual inspection errors.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 2h | public_only |

**Fallback:**

If Merge anti-join logic proves unreliable across n8n versions: implement deduplication via a Code node using a JavaScript Set to collect IDs returned from Google Sheets, then filter the Apify array against that Set before appending.

**Dependencies:** Steps 3, 5

---

### Step 7: Add a Google Sheets Append Row node immediately after the deduplication Merge node to insert reel me

**Full Action:**

Add a Google Sheets Append Row node immediately after the deduplication Merge node to insert reel metadata before transcription begins. Switch to manual field mapping. Map scalar fields directly using the exact Apify JSON field names documented in Step 4. For the hashtags column, transform the array before mapping using the expression {{$json.hashtags.join(',')}} — appending a raw JavaScript array directly to Google Sheets produces '[object Object]' corruption. For fields that may be null or absent (first_comment, video_view_count), map with a null-coalescing fallback: {{$json.first_comment ?? ''}}.

**Tools Required:** n8n, Google Sheets

**Automation Tier:** `semi`

**Success Criteria:**

After one pipeline run, Google Sheets contains a new row with scalar fields populated correctly, hashtags displayed as comma-separated string (e.g., 'ai,automation,n8n'), and no '[object Object]' values in any column.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 0.5h | public_only |

**Fallback:**

If Apify field names differ from the expected schema: re-inspect the pinned output from Step 5 and update all expressions. Do not assume snake_case vs camelCase without verifying against live output.

**Dependencies:** Steps 6

---

### Step 8: Add an HTTP Request node to download the reel MP4

**Full Action:**

Add an HTTP Request node to download the reel MP4. Set Method: GET, URL: {{$json.video_url}}. CRITICAL: Set the Response Format field to 'File' (binary) — the default is JSON, which will corrupt binary MP4 data and cause Whisper to receive an unparseable payload; this single setting is the most common blocking failure for this step. Add a downstream OpenAI node: Resource: Audio, Operation: Transcribe Recording, Input Binary Field Name: data. Add an error-handling branch on the HTTP node: if the response status is not 200 (expired URL produces 403/410, deleted reel produces 404), log the reel ID to a separate 'Failed Downloads' Google Sheet tab and halt processing for that item without consuming an OpenAI API call.

**Tools Required:** n8n, OpenAI Whisper API

**Automation Tier:** `semi`

**Success Criteria:**

HTTP node returns binary Content-Type video/mp4. Whisper node returns a non-empty text transcription matching audible speech in the test reel. Error branch routes 403/404 responses without reaching Whisper.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $2 | 1.5h | public_only |

**Fallback:**

Video URLs expire within hours of scraping — the entire pipeline must complete the same day as the Apify scrape. If URL expiry is a consistent problem, the only reliable solution is to download the MP4 immediately at scrape time (Step 5) and store it temporarily, or trigger the full pipeline within 1 hour of scraping.

**Dependencies:** Steps 5, 6

---

### Step 9: Add an OpenAI 'Message a Model' node (model: GPT-4o

**Full Action:**

Add an OpenAI 'Message a Model' node (model: GPT-4o, temperature: 0.7) for relevance filtering. Configure three messages: (1) System: define the AI/automation channel context and role. (2) User message 1: task instructions requiring JSON output with schema {verdict: boolean, tools: string[], step_by_step: string, search_prompt: string, suggestion: string} — instruct that if verdict is false, all other fields must be empty strings. (3) User message 2: 'Transcript: {{$json.text}}'. Add an IF node immediately downstream: route verdict === true to continue processing; route verdict === false to a terminal node that skips remaining API calls (Perplexity, script-writing) for that reel.

**Tools Required:** n8n, OpenAI GPT-4o API

**Automation Tier:** `semi`

**Success Criteria:**

Node returns valid parseable JSON with verdict: true for a known AI-tool reel and verdict: false for a non-relevant reel (cooking, lifestyle, etc.). IF node correctly routes both branches without errors.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $1 | 1h | public_only |

**Fallback:**

If GPT-4o returns malformed JSON (missing braces, trailing comma): add a Code node with JSON.parse wrapped in try/catch to handle parse errors gracefully, or enable the OpenAI node's structured output mode if available in the installed n8n version.

**Dependencies:** Steps 8

---

### Step 10: Add an HTTP Request node for Perplexity API

**Full Action:**

Add an HTTP Request node for Perplexity API. Import curl from the Perplexity docs quickstart (check for trailing spaces in the model name field — a known documentation error). Store the Perplexity API key as an n8n Header Auth credential. In the request body, set the user message content to a valid n8n expression wrapping the entire string: {{"Tell me three interesting or peculiar things about " + $json.search_prompt}} — the full expression must be inside double curly braces; mixing string literals outside the braces causes a runtime parse error. Add a null guard: only execute this node if $json.search_prompt is non-null and non-empty. After the Perplexity node, add a Set node that extracts the clean text string via {{$json.choices[0].message.content}} before the value reaches the script-writing node.

**Tools Required:** n8n, Perplexity API

**Automation Tier:** `semi`

**Success Criteria:**

Perplexity returns ≥3 factual sentences about the target tool. Set node output contains a clean string, not a nested JSON object. Expression evaluates without parse errors in n8n execution log.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $2 | 1h | public_only |

**Fallback:**

If Perplexity is unavailable (429, 500, or account credit exhausted): route the error branch to a Set node that outputs an empty string for perplexity_output, and instruct the downstream script-writing prompt to omit the research section when this field is empty.

**Dependencies:** Steps 9

---

### Step 11: Add an OpenAI 'Message a Model' node (model: GPT-4o

**Full Action:**

Add an OpenAI 'Message a Model' node (model: GPT-4o, temperature: 0.7) named 'Write New Script'. Configure in this message order: (1) System: establish channel voice and writing assistant role. (2) User task message: output schema {script: string}, rules array — approximately 100 words, casual Spartan tone, no poetic language, newlines between sentences for teleprompter readability, end with 'comment [keyword] and I'll send it straight to your DMs'. (3) User few-shot example input: a real rough-draft version of a published script (made longer and blander), with labeled sections for tool_name, rough_draft_script, perplexity_output, step_by_step_guide, suggestions_for_improvement. (4) Assistant few-shot example output: the actual tight published script in JSON format. (5) User live data message: map rough_draft_script from {{$('Transcribe Video').first().json.text}}, tool_name from {{$('Filter and Generate Suggestions').item.json.tools.join(', ')}}, perplexity_output from the Set node output, step_by_step from {{$json.step_by_step}}, suggestion from {{$json.suggestion}}. Use .first() on Whisper output to avoid n8n item index mismatches.

**Tools Required:** n8n, OpenAI GPT-4o API

**Automation Tier:** `semi`

**Success Criteria:**

Output script is 80-120 words, matches the channel's established tone (qualitatively reviewed by channel owner), includes the CTA phrase, uses newlines between sentences. Channel owner rates the script as usable with at most minor edits.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $2 | 2h | public_only |

**Fallback:**

If output tone is consistently off-brand: the primary lever is the few-shot example pair — use a more extreme contrast between rough draft and polished output to sharpen the transformation signal. If output is too verbose: add an explicit hard word count limit to the rules array.

**Dependencies:** Steps 9, 10

---

### Step 12: Add a Google Sheets Update Row node

**Full Action:**

Add a Google Sheets Update Row node. Operation: Update Row. Match column: id, value: {{$('Append Reel Row').item.json.id}}. Map exactly two fields — no more: scraped_transcript mapped to {{$('Transcribe Video').item.json.text}}, and new_transcript mapped to {{$('Write New Script').item.json.script}}. Delete all other auto-mapped fields to prevent overwriting metadata columns that were correctly populated in Step 7.

**Tools Required:** n8n, Google Sheets

**Automation Tier:** `semi`

**Success Criteria:**

After pipeline run, the Google Sheets row for the test reel has both transcript columns populated. All other columns (id, caption, video_url, etc.) remain unchanged from their Step 7 values.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 0.5h | public_only |

**Fallback:**

If row match fails because the id is not found: verify the Append node in Step 7 completed successfully before the Update node runs. Add a Wait node (1-2 second delay) between the append and update operations if Google Sheets eventual consistency causes intermittent lookup failures.

**Dependencies:** Steps 7, 8, 11

---

### Step 13: Run the complete pipeline end-to-end with all pinned data removed

**Full Action:**

Run the complete pipeline end-to-end with all pinned data removed, processing 10 reels from 3 target competitor accounts. After execution, manually review all generated scripts in Google Sheets across three dimensions: (1) brand voice match rated 1-5, (2) factual accuracy about the identified tool rated 1-5, (3) usability without major edits (yes/no). Track: total API cost (sum of Apify, Whisper, GPT-4o, Perplexity charges), relevance filter pass rate (what percentage of reels were AI/tool content), and script quality acceptance rate (percentage rated usable).

**Tools Required:** n8n, Google Sheets, Apify, OpenAI API, Perplexity API

**Automation Tier:** `semi`

**Success Criteria:**

Pipeline processes 10 reels without uncaught errors. ≥3 reels pass the relevance filter. ≥2 generated scripts rated usable by channel owner without major revision. Total cost under $5 for the batch.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $5 | 2h | public_only |

**Fallback:**

Most likely failure points by node: expired video_url at download (run pipeline same day as scrape), '[object Object]' in hashtags column (verify .join() expression in Step 7), Perplexity parse error (verify {{}} wrapping of full expression), Whisper receiving corrupted payload (verify HTTP Response Format = File not JSON).

**Dependencies:** Steps 5, 6, 7, 8, 9, 10, 11, 12

---

### Step 14: Remove all pinned node data from the workflow

**Full Action:**

Remove all pinned node data from the workflow. Add a Schedule Trigger node set to run once daily at a fixed UTC time (e.g., 08:00 UTC). Activate the workflow. Monitor the first 3 automated daily runs via the n8n execution log. Set up an error workflow in n8n that fires if the Apify HTTP node returns an empty array (Instagram-blocked scrape returns HTTP 200 with 0 results — indistinguishable from a legitimately empty run without an explicit check) and sends an email or Slack alert. Verify: new rows appear in Google Sheets daily, no duplicate rows accumulate from prior runs, scripts are generated only for newly discovered reels.

**Tools Required:** n8n

**Automation Tier:** `full`

**Success Criteria:**

3 consecutive daily scheduled runs complete without manual intervention. Google Sheets gains new rows with transcripts and scripts after each run. No duplicate rows exist for reels processed on prior days.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $10 | 1h | public_only |

**Fallback:**

If Apify returns consistent empty results due to Instagram account-level or IP-level blocking: rotate the set of target accounts, reduce scraping frequency to every 2-3 days, or evaluate whether the scraping layer should be replaced with a manual URL input trigger as a stopgap while assessing a compliant data source.

**Dependencies:** Steps 13

---

### Step 15: After 7 days of automated runs

**Full Action:**

After 7 days of automated runs, pull all generated scripts from Google Sheets and conduct a structured quality assessment. Rate each script on: brand voice match (1-5), factual accuracy (1-5), usability without major edits (yes/no). Calculate pipeline-level metrics: relevance filter pass rate, script usability rate, cost per usable script, estimated time saved vs manual research and scripting. Use these metrics to make a go/iterate/abandon decision against the defined thresholds.

**Tools Required:** Google Sheets

**Automation Tier:** `manual`

**Success Criteria:**

≥50% of generated scripts rated usable (brand voice ≥3/5, factual accuracy ≥3/5, usable without major edits). Relevance filter correctly rejects ≥80% of non-AI reels. Estimated time savings ≥30 minutes per script versus unassisted research and writing.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 2h | public_only |

**Fallback:**

If script quality is consistently below threshold: the primary lever is the few-shot example pair — a stronger contrast between the rough draft input and the tight published output improves model behavior more reliably than prompt rule changes. If relevance filter is too permissive: tighten the verdict criteria in the system prompt to require tool demonstrations, not just mentions.

**Dependencies:** Steps 14

---

## Cost & Time Summary

| Metric | Value |
|--------|-------|
| **Total Estimated Cost** | $50.00 |
| **Total Estimated Hours** | 18.0h |
| **Number of Steps** | 15 |
| **Manual Steps** | 4 |
| **Automated Steps** | 11 |
