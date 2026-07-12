# Execution Playbook v3

**Submission:** https://www.youtube.com/watch?v=9zBtU1mwOR4  
**Playbook ID:** `42473879-20b2-464c-bf04-8c56cb7478f9`  
**Status:** approved  
**Created:** 2026-03-06 18:06:42.805923+00  
**Budget Cap:** $200.00  
**Time Budget:** 14 days  

---

## Minimum Viable Test (MVT)

| Field | Value |
|-------|-------|
| **Test Type** | prototype |
| **MVT Score** | 7/10 |
| **Estimated Cost** | $42 |
| **Estimated Hours** | 13h |

### Core Assumption

Scraping public Instagram reels about AI/automation tools, transcribing audio with OpenAI Whisper, and rewriting via GPT-4o with channel-specific few-shot examples produces scripts that match the channel's established voice well enough to require less than 5 minutes of editing per script — making automated content research faster and cheaper than manual research

### Success Threshold

At least 50% of GPT-4o generated scripts from relevant reels require less than 5 minutes of editing to be publishable; at least 1 script requires zero edits; average edit time across all relevant scripts is under 10 minutes

### Failure Threshold

Fewer than 1 in 5 generated scripts is usable without major rewriting exceeding 15 minutes, OR Instagram blocking prevents reliable scraping (fewer than 3 successful scrapes across 3 attempts), OR fewer than 20% of scraped reels contain relevant tool content

---

## Abandon Criteria

| Criterion | Value |
|-----------|-------|
| **Max Iterations** | 3 |
| **Max Total Spend** | $200 |
| **Max Wall Clock Days** | 14 |
| **Zero Signal After MVT** | Yes |
| **Declining Trend Iterations** | 3 |
| **Core Assumption Miss Multiplier** | 3x |

---

## Execution Steps

### Step 1: Conduct legal and terms-of-service risk assessment before committing any infrastructure spend

**Full Action:**

Conduct legal and terms-of-service risk assessment before committing any infrastructure spend. Review Instagram ToS Section 4 (Prohibitions on automated data collection) and Meta Platform Terms. Document a written risk decision: IP bans, account suspension, and potential DMCA-adjacent exposure are live operational risks. Determine acceptable risk posture and minimum mitigations (residential proxy rotation, rate limiting, no PII storage, targeting only public accounts). Decision must be made before any Apify spend.

**Tools Required:** Instagram ToS, Meta Platform Terms

**Automation Tier:** `manual`

**Success Criteria:**

Written risk memo exists stating go/no-go on scraping, with documented mitigations. If go: proxy strategy is defined. If no-go: fallback content sourcing method is chosen.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 2h | public_only |

**Fallback:**

If legal risk is unacceptable, pivot to manual curation: human researcher browses Instagram Reels Explore for AI/tool content and records 5 URLs per day. Replace Apify node with a manual n8n webhook trigger where the researcher submits a reel URL to kick off transcription and rewriting pipeline.

---

### Step 2: Set up Google Cloud Console for Sheets API access: (1) Create new GCP project

**Full Action:**

Set up Google Cloud Console for Sheets API access: (1) Create new GCP project. (2) Go to APIs and Services > Library, search 'Google Sheets API', click Enable — this step is mandatory and separate from OAuth credential creation; skipping it causes 403 'API not enabled' errors. (3) Go to APIs and Services > Credentials > Create Credentials > OAuth 2.0 Client ID. (4) Set Application Type to 'Web Application'. (5) Under Authorized Redirect URIs, add the exact n8n callback: https://[your-n8n-host]/rest/oauth2-credential/callback — must match character-for-character with no trailing slash; mismatch causes redirect_uri_mismatch error blocking all auth. (6) Save client ID and client secret securely.

**Tools Required:** Google Cloud Console, n8n instance (cloud or self-hosted)

**Automation Tier:** `manual`

**Success Criteria:**

Google Sheets API shows 'Enabled' in GCP Library. OAuth 2.0 Client ID exists with the correct redirect URI registered. Client ID and secret are saved. GCP account matches the Google account that owns the target spreadsheet.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 1h | none |

**Fallback:**

If self-hosted OAuth configuration is too complex, switch to n8n Cloud which provides one-click Google OAuth without manual GCP credential setup, eliminating redirect URI configuration entirely.

**Dependencies:** Steps 1

---

### Step 3: Create the Google Sheets database: (1) Create new Google Sheet named 'Instagram Reel Database'

**Full Action:**

Create the Google Sheets database: (1) Create new Google Sheet named 'Instagram Reel Database'. (2) Rename default tab to 'Reals'. (3) Add exactly these headers in Row 1: id, timestamp, short_code, caption, hashtags, url, comments_count, first_comment, display_url, video_url, likes_count, video_view_count, owner_username, video_duration, scraped_transcript, new_transcript. (4) Format header row: light blue background, dark blue text. (5) Select all columns > Format > Text wrapping > Clip. (6) Go to View > Freeze > 1 row — required so headers remain visible during data inspection; omitting this defeats usability during debugging. (7) Verify the sheet owner account is the same Google account that will authenticate in n8n; if different accounts are used, share the sheet explicitly with edit access to the n8n auth account.

**Tools Required:** Google Sheets

**Automation Tier:** `manual`

**Success Criteria:**

Sheet 'Instagram Reel Database' exists with tab 'Reals' containing 16 headers in Row 1. Row 1 is frozen. Sheet is accessible by the n8n OAuth account.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 0.5h | public_only |

**Fallback:**

If Google Sheets causes persistent permission or auth issues across accounts, replace with Airtable: it has a native n8n integration node, supports array field types natively, and avoids the OAuth redirect URI complexity.

**Dependencies:** Steps 2

---

### Step 4: Authenticate n8n Google Sheets credential and verify connectivity: (1) In n8n

**Full Action:**

Authenticate n8n Google Sheets credential and verify connectivity: (1) In n8n, go to Credentials > New > Google Sheets OAuth2 API. (2) Paste client ID and client secret from GCP. (3) Click 'Sign in with Google' and complete OAuth flow — the redirect URI registered in step 2 must match what n8n sends or the flow fails. (4) Confirm credential shows 'Connected'. (5) Add a test Google Sheets Get Rows node pointing at 'Instagram Reel Database' > 'Reals' sheet. Execute it. Success is 0 rows returned with no error. A 403 error means Sheets API was not enabled in GCP Library (fix: return to step 2). A redirect_uri_mismatch error means the registered URI does not match n8n's actual host (fix: update GCP registered URIs).

**Tools Required:** n8n, Google Sheets, Google Cloud Console

**Automation Tier:** `manual`

**Success Criteria:**

n8n credential shows 'Connected'. Test Get Rows node returns 0 rows with HTTP 200. No 403 or OAuth errors.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $20 | 1h | none |

**Fallback:**

If OAuth flow fails repeatedly, check n8n logs for the exact redirect URI being sent and compare it character-by-character against the GCP registered URI. If the n8n host uses HTTP instead of HTTPS, GCP OAuth will reject it — use n8n Cloud or set up a reverse proxy with TLS for self-hosted instances.

**Dependencies:** Steps 2, 3

---

### Step 5: Set up Apify and test Instagram Reels actor: (1) Create Apify account

**Full Action:**

Set up Apify and test Instagram Reels actor: (1) Create Apify account. (2) In actor marketplace, search 'Instagram Reels' and select the Apify-maintained actor (identified by Apify's own logo — more stable, better maintained). (3) In actor input form, enter 1-2 target public Instagram usernames for an AI/automation account. (4) Set resultsLimit to 5. (5) CRITICAL: Configure Residential Proxy in the proxy settings section — datacenter IPs are aggressively blocked by Instagram; without residential proxies, scrapes fail inconsistently or immediately. Use Apify's built-in residential proxy pool. (6) Click Run. Wait up to 60 seconds. (7) Open the output dataset and document exact field names with casing (e.g., is it 'videoUrl' or 'video_url', 'shortCode' or 'short_code') — Apify actor schemas vary and wrong field names cause silent empty columns in the sheet.

**Tools Required:** Apify, Apify Residential Proxy

**Automation Tier:** `semi`

**Success Criteria:**

Actor run returns 5 reel records with non-empty id, video URL, and caption fields. Exact JSON field names are documented. Actor completes under 60 seconds for 5 reels.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $10 | 1h | public_only |

**Fallback:**

If actor returns 0 results despite residential proxy, reduce target account activity level (avoid very large accounts with heavy anti-bot protection), reduce resultsLimit to 3, and add a 10-second delay between profile requests in actor settings. If actor appears broken or outdated (common after Instagram API changes), search Apify marketplace for alternative Instagram scraper actors and re-test.

**Dependencies:** Steps 1

---

### Step 6: Integrate Apify into n8n via HTTP Request node: (1) In Apify API docs

**Full Action:**

Integrate Apify into n8n via HTTP Request node: (1) In Apify API docs, locate the 'Run actor synchronously and get dataset items' endpoint — NOT 'Run actor synchronously' which starts the run but returns no data. (2) In Apify's built-in API explorer, paste your Bearer token, actor ID using tilde separator (e.g., apify~instagram-reel-scraper — the URL uses forward slash but the API requires tilde), and input JSON from step 5. Send request and verify reel data returns. (3) Click 'Copy curl'. (4) In n8n, add HTTP Request node, click 'Import from curl', paste the full curl string — n8n auto-reconstructs method, URL, headers, and body. (5) Store Apify API key in n8n Credentials as a Header Auth credential, not hardcoded in the node body (hardcoding exposes key in workflow exports and version history). (6) Set node request timeout to 120 seconds minimum under Options to prevent n8n timing out before Apify returns data. (7) Test with resultsLimit 3. Pin output with 'P' key.

**Tools Required:** n8n HTTP Request node, Apify API, n8n Credentials store

**Automation Tier:** `semi`

**Success Criteria:**

HTTP Request node returns 3 reel objects with non-empty id and video URL. Response arrives within 60 seconds. Apify API key is in n8n Credentials, not hardcoded. Output is pinned for downstream development.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $2 | 1.5h | public_only |

**Fallback:**

If synchronous endpoint times out for larger reel counts (limit > 10 or multiple profiles), switch to Apify async pattern: use the non-sync run endpoint to start the job, then poll the run status endpoint until complete, then fetch dataset items. Implement this as a 3-node chain in n8n (trigger run, Wait node, fetch items). If curl import breaks node configuration, configure the HTTP Request node manually: POST method, Apify run URL, JSON body, Authorization Bearer header.

**Dependencies:** Steps 4, 5

---

### Step 7: Implement deduplication logic using Merge node anti-join: (1) After the Apify HTTP Request node outp

**Full Action:**

Implement deduplication logic using Merge node anti-join: (1) After the Apify HTTP Request node output, add a Split in Batches node (Loop) with batch size 1 and a 1-second delay between iterations — required to avoid Google Sheets API rate limit (100 requests per 100 seconds). (2) Inside the loop, add Google Sheets Get Rows node: operation Get Rows, filter column 'id' equals {{$json.id}} (using actual field name from step 5 inspection). Enable 'Output data even if no results found' — without this, new reels with zero matches produce no output and are silently dropped. (3) Add Merge node: Mode=Combine, Type=Keep Non-Matches, match field=id. Connect Input 1 to Google Sheets lookup output; connect Input 2 to Apify data bypassing the lookup. Merge outputs only items whose IDs are absent from the sheet. (4) Validate: manually insert one ID into the sheet, run 2 reels through — expect 1 output. Add the second ID and re-run — expect 0 outputs.

**Tools Required:** n8n Split in Batches node, n8n Merge node, n8n Google Sheets node (Get Rows)

**Automation Tier:** `full`

**Success Criteria:**

With 1 existing ID in sheet and 2 input reels, Merge outputs exactly 1 item. With both IDs in sheet, Merge outputs 0 items. Both test cases pass without error.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 1.5h | public_only |

**Fallback:**

If the Merge node anti-join behaves unexpectedly across n8n versions, implement manually: use an IF node to check if Google Sheets Get Rows returned rowCount > 0. If yes, route to a dead-end Stop node. If no (new reel), continue downstream. This is functionally equivalent to the Merge anti-join but more explicit and debuggable.

**Dependencies:** Steps 4, 6

---

### Step 8: Append new reel metadata to Google Sheets: (1) After the Merge node (new reels only)

**Full Action:**

Append new reel metadata to Google Sheets: (1) After the Merge node (new reels only), add Google Sheets Append Row node. Connect credential. Select 'Instagram Reel Database' > 'Reals'. Switch to Manual field mapping. (2) Map each Apify output field to the correct column header using the exact field names documented in step 5 — mismatched names silently produce empty columns. (3) For hashtags: use expression {{$json.hashtags.join(', ')}} to convert array to comma-separated string — raw array append produces '[object Object]' corruption in all Google Sheets cells. (4) For null/missing fields (e.g., video_view_count absent on older reels): use {{$json.fieldName ?? ''}} to default to empty string rather than error. (5) Run and confirm a complete row appears in the sheet with no '[object Object]' values in any column.

**Tools Required:** n8n Google Sheets node (Append Row)

**Automation Tier:** `full`

**Success Criteria:**

New reel row appears in sheet with all available fields populated. hashtags column shows readable comma-separated text. No '[object Object]' in any cell. id column is populated and correct.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 1h | public_only |

**Fallback:**

If field mapping silently produces empty columns due to field name mismatches, insert a Set node before the Append to explicitly rename fields using nullish-coalescing expressions (e.g., set canonical 'reel_id' = {{$json.id ?? $json.reel_id ?? $json.shortCode}}). This creates a stable intermediate schema regardless of upstream actor field naming.

**Dependencies:** Steps 7

---

### Step 9: Implement video download and Whisper transcription: (1) Add HTTP Request node after step 8 (or in pa

**Full Action:**

Implement video download and Whisper transcription: (1) Add HTTP Request node after step 8 (or in parallel branch). Set Method=GET, URL={{$json.video_url}} using actual field name from step 5. CRITICAL: In the Response settings, set Response Format to 'File' (binary) — the default JSON mode corrupts MP4 binary data and produces an unparseable payload; this single misconfiguration blocks all transcription on a default n8n setup. (2) Add a conditional guard: if the video URL was scraped more than 2 hours ago, skip download (CDN URLs expire within hours). (3) Add OpenAI node: Resource=Audio, Operation=Transcribe Recording. Store OpenAI API key in n8n Credentials. Set Input Binary Field Name to 'data'. Optionally set Language if channel content is consistently one language — improves accuracy vs. auto-detect. (4) Enable 'Continue on Fail' on the HTTP Request node. Add IF node checking for empty or error text output and route failures to a log/skip branch.

**Tools Required:** n8n HTTP Request node (binary mode), OpenAI Whisper API via n8n OpenAI node, n8n Credentials store

**Automation Tier:** `full`

**Success Criteria:**

HTTP Request returns binary content-type video/mp4. Whisper outputs non-empty text string for a reel with spoken audio. 403 expired-URL responses route to error branch without crashing workflow. Binary mode is confirmed set (not JSON).

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $1 | 1h | public_only |

**Fallback:**

If video URLs are consistently expired by the time this step runs, enforce a maximum lag constraint: only process reels scraped within the last 1 hour by checking the timestamp field. For files exceeding Whisper's 25MB limit, add a HEAD request node before GET to read Content-Length header and skip oversized files. If Whisper returns 429 rate limit, add a Wait node (30 seconds) before the Whisper call.

**Dependencies:** Steps 8

---

### Step 10: Implement AI content relevance filtering via GPT-4o: (1) Add OpenAI Message a Model node

**Full Action:**

Implement AI content relevance filtering via GPT-4o: (1) Add OpenAI Message a Model node. Model=gpt-4o, Temperature=0.7. (2) System message: 'You are a helpful, intelligent admin assistant. We are an AI and automation Instagram channel. I am looking through news archives to find mentions of tools that I can repurpose into content for my channel.' (3) User message 1 (task with JSON schema): 'Take as input a transcription and determine if it is about a tool, a technology, or AI. If verdict true: identify tools, write detailed step-by-step instructions (free or low-cost tools preferred), write search_prompt as [tool name] [type of tool], write one improvement suggestion for an AI automation audience. Return JSON: {"verdict": true/false, "tools": [array], "step_by_step": "instructions", "search_prompt": "tool name type", "suggestion": "suggestion"}. If verdict false, leave all other fields empty strings or empty arrays.' (4) User message 2 (data): 'Transcript: {{$json.text}}'. (5) Add IF node: if verdict === false, route to a branch that stops processing for this reel. If verdict === true, continue to Perplexity and script rewriting.

**Tools Required:** GPT-4o via n8n OpenAI node

**Automation Tier:** `full`

**Success Criteria:**

Node returns valid parseable JSON with verdict field for all inputs. Relevant reels return verdict=true with non-empty tools array. Irrelevant reels return verdict=false and are halted. JSON parse error rate below 5% across 10 test reels.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $1 | 1h | public_only |

**Fallback:**

If JSON parse errors are frequent, add a Code node after the OpenAI node to extract JSON from the response using a regex (extract content between first '{' and last '}') with try/catch fallback returning verdict=false. If verdict=true rate is under 20% on clearly relevant reels, broaden prompt criteria to include 'automation workflows, software tools, productivity apps, AI models'.

**Dependencies:** Steps 9

---

### Step 11: Set up Perplexity API research integration: (1) At perplexity

**Full Action:**

Set up Perplexity API research integration: (1) At perplexity.ai > Settings > API, add payment method and generate API key. Store in n8n Credentials as Header Auth. (2) Copy sample curl from docs.perplexity.ai Quickstart. Check model name for trailing spaces (known Perplexity docs bug causing 'invalid model' errors). Use 'sonar' model (cheaper, sufficient for 3-fact lookups) rather than 'sonar-pro'. (3) In n8n, add HTTP Request node, Import from curl. (4) Replace hardcoded query with correct n8n expression — the full string must be inside double curly braces: {{"Tell me three interesting or peculiar things about " + $json.search_prompt}}. Mixing string literals outside {{ }} with expressions inside causes a parse error. (5) Add IF guard before this node: check search_prompt is non-null and non-empty — empty search_prompt sends a nonsense query and wastes credits. (6) After the node, add Set node to extract response text: perplexity_facts = {{$json.choices[0].message.content}}. (7) Enable 'Continue on Fail' and set a fallback literal 'No additional research available' for downstream use.

**Tools Required:** Perplexity API (sonar model), n8n HTTP Request node, n8n Credentials store

**Automation Tier:** `semi`

**Success Criteria:**

Perplexity node returns factual content about the tool in search_prompt. perplexity_facts Set node outputs readable text. Empty search_prompt is caught by IF guard before API call. Non-2xx responses route to fallback text without crashing workflow.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $2 | 1.5h | public_only |

**Fallback:**

If Perplexity API is unavailable, over budget, or returns off-topic results, replace with a second GPT-4o call: 'From your training data, list 3 specific and interesting facts about [tool name]. Keep each fact under 30 words.' This eliminates real-time web dependency at ~$0.01/call. Insert result into the same perplexity_facts variable for transparent downstream compatibility.

**Dependencies:** Steps 10

---

### Step 12: Implement GPT-4o script rewriting with few-shot examples: (1) Add OpenAI Message a Model node named 

**Full Action:**

Implement GPT-4o script rewriting with few-shot examples: (1) Add OpenAI Message a Model node named 'Write New Script'. Model=gpt-4o, Temperature=0.7. (2) System message: 'You are a helpful, intelligent writing assistant. I run an AI and automation Instagram channel.' (3) User message 1 (rules): 'Write a new ~100-word script. Return JSON: {"script": "script text"}. Rules: casual Spartan tone, no poetic or flowery language, add \n between each sentence for teleprompter readability, end with: comment [keyword] and I will send it straight to your DMs.' (4) User message 2 (few-shot input): hardcoded block with tool_name (a real tool you have covered), rough_draft_script (take one of your actual scripts and have AI rewrite it to be longer, vague, and circular — this creates a clear before state), perplexity_output (bullet facts about that tool), step_by_step_guide (usage instructions), suggestions_for_improvement (editorial notes). (5) Assistant message (few-shot output): your actual published tight script in JSON format {"script": "..."}. This contrast teaches the model the exact transformation. (6) User message 3 (live data): rough_draft_script={{$('Transcribe Video').first().json.text}}, tool_name={{$('Filter and Generate Suggestions').item.json.tools.join(', ')}}, perplexity_output={{$('Extract Perplexity Facts').item.json.perplexity_facts}}, step_by_step_guide={{$json.step_by_step}}, suggestions_for_improvement={{$json.suggestion}}. Use .first() on Whisper output to handle n8n item index mismatches.

**Tools Required:** GPT-4o via n8n OpenAI node, online word counter (for calibrating few-shot examples)

**Automation Tier:** `semi`

**Success Criteria:**

Generated script is 80-120 words. Contains CTA ('comment [keyword] and I'll send it straight to your DMs'). No poetic or flowery language. Newlines present between sentences. Human reviewer rates output as requiring less than 5 minutes of editing.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $1 | 2h | public_only |

**Fallback:**

If output quality is consistently poor, the primary lever is the few-shot example pair — replace it with a better before/after pair using an actual weaker draft and your best-performing script. If scripts are consistently over 120 words, add 'exactly 80 words' as a hard rule. If tone is wrong, add 3 negative examples ('do NOT write like this') to the rules message.

**Dependencies:** Steps 10, 11

---

### Step 13: Write transcripts and generated scripts back to Google Sheets: (1) Add Google Sheets Update Row node

**Full Action:**

Write transcripts and generated scripts back to Google Sheets: (1) Add Google Sheets Update Row node. Connect credential, select 'Instagram Reel Database' > 'Reals'. Set 'Column to match on' to 'id'. Set match value to {{$('Apify HTTP Request').item.json.id}} or whatever upstream node holds the original reel id. (2) In field mapping, add ONLY two fields: scraped_transcript = {{$('Transcribe Recording').item.json.text}} and new_transcript = {{$('Write New Script').item.json.message.content[0].text}} (inspect actual GPT-4o output JSON structure first to confirm exact path). Delete all other auto-mapped fields — updating only these two prevents overwriting already-correct metadata columns. (3) Run and verify the matching row now has both transcript columns populated without any other columns cleared.

**Tools Required:** n8n Google Sheets node (Update Row)

**Automation Tier:** `full`

**Success Criteria:**

Target row in Reals sheet has scraped_transcript and new_transcript populated. All other columns retain original values. Row is matched by id not row number. Zero rows updated is treated as an error (means the Append in step 8 failed).

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 0.5h | public_only |

**Fallback:**

If Update Row finds zero matching rows (Append from step 8 did not create the row), add a Get Rows node before Update to confirm the id exists and route to a conditional Append if it does not. If the GPT-4o output path is wrong, use n8n's output inspector on the Write New Script node to navigate the actual JSON structure and update the expression.

**Dependencies:** Steps 8, 12

---

### Step 14: Run end-to-end pipeline test with 10 live reels across 2-3 target accounts: (1) Unpin all pinned tes

**Full Action:**

Run end-to-end pipeline test with 10 live reels across 2-3 target accounts: (1) Unpin all pinned test data in every node — pinned data bypasses live execution and produces false confidence. (2) Set Apify resultsLimit to 10. (3) Execute the complete workflow from the trigger node. (4) Monitor each node in real time for errors. (5) After completion, inspect Google Sheets: verify 10 new rows exist, hashtags column is readable comma-separated text, scraped_transcript is populated for all rows, new_transcript is populated only for relevant reels, no '[object Object]' anywhere. (6) Check Apify and OpenAI dashboards to confirm actual cost for 10 reels is under $5.

**Tools Required:** n8n (full workflow active), Google Sheets, Apify dashboard, OpenAI usage dashboard

**Automation Tier:** `semi`

**Success Criteria:**

10 reels processed without workflow crash. Google Sheets shows 10 new rows with correct field populations. At least 3 reels classified as relevant with non-empty new_transcript. Total API spend for this run is under $5.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $5 | 2h | public_only |

**Fallback:**

If workflow crashes mid-run, identify the failing node from n8n execution log, fix the specific misconfiguration, and re-run with a fresh 10-reel batch (adjust Apify target accounts to get new data). Do not retry the same exact run — debug the root cause first. Common failure points: HTTP binary mode not set (step 9), n8n expression syntax error in Perplexity node (step 11), expired CDN URLs (add immediate-processing time constraint).

**Dependencies:** Steps 7, 8, 9, 10, 11, 12, 13

---

### Step 15: Human script quality evaluation: For each reel classified as relevant by GPT-4o (expected 3-7 of 10 

**Full Action:**

Human script quality evaluation: For each reel classified as relevant by GPT-4o (expected 3-7 of 10 reels), open the new_transcript column in Google Sheets and evaluate each script against: (1) Tone accuracy 1-5: does it match your established channel voice? (2) Factual accuracy 1-5: are tool claims correct? (3) Estimated edit time in minutes to make it publishable. Record scores in a separate Evaluation tab. Calculate average edit time across all relevant scripts. Compare against baseline: how long does your current manual research and scripting take per reel?

**Tools Required:** Google Sheets, channel reference scripts for voice comparison

**Automation Tier:** `manual`

**Success Criteria:**

At least 50% of generated scripts (minimum 2 of expected 4 relevant reels) score 3 or higher on tone accuracy AND require less than 5 minutes of editing. Average edit time across all relevant scripts is under 10 minutes. At least one script is usable with zero edits.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $0.00 | 1h | public_only |

**Fallback:**

If fewer than 50% of scripts meet quality threshold, identify the primary failure mode before additional spend: (a) Wrong tone — improve few-shot example with a better before/after pair. (b) Factual errors — add 'verify all claims before publishing' instruction and check Perplexity facts quality. (c) Too generic — investigate whether Perplexity is returning useful facts or generic descriptions. Fix the single largest failure mode and run 10 more reels before reassessing.

**Dependencies:** Steps 14

---

### Step 16: Activate production scheduling after MVT passes quality threshold: (1) Replace manual trigger with n

**Full Action:**

Activate production scheduling after MVT passes quality threshold: (1) Replace manual trigger with n8n Schedule Trigger node set to run once daily at a consistent time (e.g., 8 AM local time). (2) Verify all pinned test data is removed from every node — confirm by checking each node for the pin icon. (3) Increase Apify resultsLimit to 20-30 reels across your full target account list. (4) Add n8n Error Trigger workflow that fires on any main workflow failure and sends notification via email or Slack with the error message and failing node name. (5) Run manually one final time with Schedule Trigger in place to confirm end-to-end execution. (6) Monitor the first 3 automated daily runs in Google Sheets to confirm new rows are appending each day.

**Tools Required:** n8n Schedule Trigger node, n8n Error Trigger node, email or Slack for error notifications

**Automation Tier:** `semi`

**Success Criteria:**

Workflow executes automatically at scheduled time without manual intervention for 3 consecutive days. Google Sheets receives new rows each morning. Error notification fires correctly on a test-induced failure. No pinned data present in any node.

| Est. Cost | Est. Hours | Data Handling |
|-----------|------------|---------------|
| $2 | 0.5h | public_only |

**Fallback:**

If scheduler fails to trigger, verify the n8n instance is running 24/7 (cloud instance or always-on VPS — self-hosted servers that sleep will miss scheduled runs). As backup, create a daily cron job via server cron or GitHub Actions (free tier) that sends an HTTP POST to an n8n Webhook Trigger node, replacing the Schedule Trigger entirely.

**Dependencies:** Steps 14, 15

---

## Cost & Time Summary

| Metric | Value |
|--------|-------|
| **Total Estimated Cost** | $44.00 |
| **Total Estimated Hours** | 19.0h |
| **Number of Steps** | 16 |
| **Manual Steps** | 5 |
| **Automated Steps** | 11 |
