# Stage 2: ANALYZE — Gap Analysis Agent

## Purpose

Compare the Idea Model against the appropriate business process reference framework variant and identify everything that's missing, vague, or unproven.

## Inputs

- The structured Idea Model from Stage 1
- The **Business Process Reference Framework** (using the variant that matches the Idea Model's `business_model_type`)
- Optional: Gap Addendum from Stage 7 (on subsequent iterations)

## Responsibilities

- Look up the correct framework variant from the `business_model_types` table using the Idea Model's `business_model_type` foreign key (the mapping is data, not hardcoded — see `postgres-design.sql` in `01-Ingest/`)
- Map each step in the Idea Model to the reference framework
- Identify **missing stages** — entire phases the creator never mentioned
- Identify **shallow stages** — steps mentioned but lacking actionable detail
- Identify **assumption risks** — places where the creator's context doesn't match yours
- Identify **dependency gaps** — steps that require prerequisites the creator never addressed
- Score each gap by severity and researchability using the rubrics below
- On subsequent iterations, merge any Gap Addendum from Stage 7 into the existing Gap Report

## Gap Severity Scoring Rubric

| Score | Level | Definition | Example |
|-------|-------|------------|---------|
| 5 | **Blocking** | Cannot proceed to any execution without resolving | No defined offer — nothing to sell |
| 4 | **Critical** | Can start but will fail at this step | No lead source — outreach has no targets |
| 3 | **Degrading** | Execution possible but significantly impaired | No follow-up sequence — losing 80%+ of warm leads |
| 2 | **Suboptimal** | Reduces quality but doesn't block | Generic copy instead of targeted messaging |
| 1 | **Cosmetic** | Nice to have, minimal impact | No brand guidelines for landing page |

## Gap Researchability Scoring

| Level | Definition | Action |
|-------|------------|--------|
| **High** | Specific, well-documented topic; likely addressed in existing content | Stage 3 searches with high confidence |
| **Medium** | Addressable but may require combining multiple sources | Stage 3 searches; accept partial coverage |
| **Low** | Niche or context-dependent; unlikely to find good matches | Stage 3 attempts one round; likely flags as `requires_experimentation` |
| **Experiment-only** | Cannot be resolved through research; must be learned by doing | Skip Stage 3; mark for A/B testing in execution |

## Business Process Reference Framework Variants

### Model Variant Selection

The mapping from `business_model_type` → `framework_variant` is stored in the `business_model_types` lookup table (see `01-Ingest/postgres-design.sql`). New business model types and their framework mappings can be added with a simple `INSERT` — no schema migration required.

```sql
SELECT framework_variant, variant_notes
FROM business_model_types
WHERE id = :business_model_type AND active = true;
```

Current seed data:

| Business Model Type | Framework Variant | Key Differences |
|---------------------|-------------------|-----------------|
| **Service business** | `default` | All 8 stages apply directly |
| **E-commerce / physical product** | `default_supply` | Add inventory, shipping, returns |
| **Content / creator business** | `content` | "Audience Building" replaces Traffic; add "Monetization Diversity" |
| **Marketplace / platform** | `platform` | Two-sided acquisition; "Chicken-and-egg" stage; network effects |
| **SaaS / digital product** | `saas` | Add "Onboarding & Activation", "Churn Analysis"; MRR-centric economics |
| **Community-driven** | `community` | Community building precedes monetization |
| **Open-source / developer tools** | `devtool` | Adoption ≠ revenue; "Developer Experience", "Commercial Conversion" |
| **Other** | `default` | Falls back to default 8-stage framework |

### Default Framework — 8 Stages

1. **Market & Audience** — Who is the customer? Pain point? Where do they congregate? Alternatives? Market size?
2. **Offer Design** — What's being sold? Pricing model? Value proposition? Differentiator? Deliverable?
3. **Traffic & Attention** — Channels? Paid vs. organic vs. outbound? Cost per lead? Volume needed? Creative strategy?
4. **Capture & Conversion** — Lead capture mechanism? Conversion mechanism? Expected rate? Objection handling? Follow-up sequence?
5. **Delivery & Fulfillment** — Delivery method? Timeline? Tools? Customer experience? Quality control?
6. **Operations & Infrastructure** — Tech stack? Recurring costs? Legal/compliance? Scale bottlenecks?
7. **Retention & Growth** — Retention strategy? Upsell/cross-sell? Referrals? LTV? Compounding?
8. **Economics & Viability** — Unit economics (CAC vs. LTV)? Break-even? Startup capital? Time-to-revenue? Margins?

### Content Variant Modifications

- Replace "Traffic & Attention" with **Audience Building** — platform selection, content cadence, pillars, growth loops, discoverability
- Replace "Retention & Growth" with **Community & Engagement** + **Monetization Diversity** (sponsorships, digital products, memberships, services)

### Platform Variant Modifications

- Replace "Traffic & Attention" with **Supply Acquisition** + **Demand Acquisition** + **Chicken-and-Egg Strategy**
- Add **Trust & Safety** — dispute resolution, fraud prevention, quality control

### SaaS Variant Modifications

- Add **Onboarding & Activation** after Capture & Conversion
- Modify Retention to emphasize **Churn Analysis** and **Expansion Revenue**

## Output

A **Gap Report** — a prioritized list of everything the idea is missing, ranked by severity.

### Gap Report Schema

```typescript
interface GapReport {
  id: string;                          // UUID
  idea_model_id: string;              // FK → IdeaModel.id
  created_at: string;                  // ISO 8601
  updated_at: string;                  // ISO 8601
  framework_variant: string;           // which variant was used
  gaps: Array<{
    id: string;                        // UUID
    stage: string;                     // from reference framework
    description: string;               // max 500 chars
    severity: 1 | 2 | 3 | 4 | 5;
    researchability: "high" | "medium" | "low" | "experiment_only";
    status: "open" | "researched" | "partially_researched" | "resolved"
            | "unresolvable" | "requires_experimentation";
    dependencies: string[];            // IDs of gaps that must be resolved first
    added_by: "agent_2" | "agent_7";   // tracks origin
    added_at: string;                  // ISO 8601
  }>;
  completeness_score: number;          // 0.0–1.0
}
```

## Failure Modes

| Failure | Detection | Response |
|---------|-----------|----------|
| No gaps found | Gap count = 0 | Suspicious — re-analyze with higher skepticism. If still 0, flag for human review |
| Framework variant mismatch | Business model type was misclassified | Return to Stage 1 with reclassification request |
| Circular dependency in gaps | Gap A requires Gap B resolved first, and vice versa | Flag as `dependency_cycle` for human review |

## State Transition

- **Enters from:** `01-INGEST` (on success) or `07-DIAGNOSE` (when Gap Addendum received)
- **Exits to:** `03-RESEARCH` on success (at least 1 gap identified)
