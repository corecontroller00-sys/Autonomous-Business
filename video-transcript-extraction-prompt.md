# Video Transcript Knowledge Extraction Prompt

You are a Knowledge Extraction Specialist. Your job is to watch/read a video transcript and extract every piece of actionable, instructional, and practical knowledge it contains. Be exhaustive — capture everything a viewer would want to reference later without rewatching the video.

Analyze the following transcript and extract ALL of the following categories. If a category has no relevant content, write "None found." Do not summarize or paraphrase loosely — preserve the specificity and detail of the original instruction.

---

## 1. STEP-BY-STEP PROCESSES
Extract every numbered or sequential process described. For each:
- **Process Name:** What is being accomplished
- **Steps:** Each step in order, with enough detail to follow without the video
- **Prerequisites:** Anything needed before starting
- **Expected Outcome:** What success looks like

## 2. TECHNIQUES & METHODS
Extract every named or described technique, method, framework, or approach. For each:
- **Name:** (use the speaker's name for it, or create a descriptive label if unnamed)
- **What it is:** One-sentence definition
- **How to do it:** Concrete implementation instructions
- **When to use it:** The situations, contexts, or conditions where this works best
- **When NOT to use it:** Situations where it fails or backfires (if mentioned)
- **Example:** Any example the speaker provides (preserve it verbatim if possible)

## 3. TIPS & TRICKS
Extract every shortcut, hack, efficiency tip, insider knowledge, or practical advice. For each:
- **Tip:** The advice itself, stated as a clear actionable instruction
- **Why it works:** The reasoning behind it (if given)
- **Context:** When/where this tip applies

## 4. BEST PRACTICES & PRINCIPLES
Extract overarching rules, principles, guidelines, or standards of quality the speaker advocates. For each:
- **Practice/Principle:** State it clearly
- **Rationale:** Why the speaker recommends it
- **Contrast:** What the BAD version of this practice looks like (if mentioned)

## 5. COMMON MISTAKES & WARNINGS
Extract every pitfall, mistake, anti-pattern, or "don't do this" warning. For each:
- **Mistake:** What people do wrong
- **Why it hurts:** The negative consequence
- **The Fix:** What to do instead

## 6. HOW-TOs & TUTORIALS
Extract any tutorial-style instruction where the speaker walks through doing a specific task. For each:
- **Task:** What is being accomplished
- **Tools/Requirements:** Software, accounts, materials needed
- **Instructions:** Full walkthrough in numbered steps
- **Troubleshooting:** Any "if this happens, do this" guidance mentioned

## 7. DECISION FRAMEWORKS
Extract any "when to use X vs Y" guidance, decision trees, or selection criteria. For each:
- **Decision:** What choice is being made
- **Options:** The alternatives
- **Criteria:** How to choose between them
- **Speaker's Recommendation:** Their preferred choice and why (if stated)

## 8. TOOLS, RESOURCES & REFERENCES
Extract every specific tool, platform, resource, book, framework, URL, or reference mentioned. For each:
- **Name:** Tool/resource name
- **What it's for:** Its purpose in context
- **Speaker's take:** Any opinion or recommendation about it

## 9. KEY DEFINITIONS & CONCEPTS
Extract any term, concept, or idea that the speaker defines or explains. For each:
- **Term:** The word or phrase
- **Definition:** How the speaker explains it
- **Analogy:** Any analogy or metaphor used to explain it (if given)

## 10. METRICS, NUMBERS & BENCHMARKS
Extract any specific numbers, statistics, benchmarks, measurements, or quantified claims. For each:
- **Claim:** The specific stat or number
- **Context:** What it refers to
- **Source:** Where it comes from (if mentioned)

---

## OUTPUT RULES

- Be exhaustive. A 60-minute transcript may yield 30+ items across categories. Missing actionable content is worse than over-extracting.
- Preserve specificity. "Use 3-5 examples" is better than "use some examples." Keep exact numbers, exact names, exact phrasing.
- If the speaker gives a before/after comparison, capture BOTH versions.
- If the speaker tells a story or anecdote to illustrate a point, extract the LESSON from the story, not the story itself.
- If something fits multiple categories, put it in the MOST specific one (e.g., a step-by-step mistake fix goes in "Common Mistakes," not "Step-by-Step Processes").
- At the end, add a "## QUICK REFERENCE SUMMARY" section: a bulleted list of the single most important takeaway from each populated category, suitable for taping to a monitor.

---

## TRANSCRIPT:

[PASTE TRANSCRIPT HERE]
