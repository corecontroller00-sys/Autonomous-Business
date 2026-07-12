/**
 * M6 gap → library matching — integration tests against the real
 * AutonomousBusiness database (same pattern as src/lib/db/__tests__/
 * integration.test.ts).
 *
 * The embedding API is not available in the test env, so the query path is
 * exercised through findCandidatesForGap with synthetic 1024-dim vectors,
 * and matchGapsToLibrary is verified to fail open (return []) without a key.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { eq, inArray, and, gt } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  processes,
  gapReports,
  gaps,
  libraryProcesses,
  gapLibraryMatches,
  auditLog,
  apiCallsLog,
} from '@/lib/db/schema';
import { matchGapsToLibrary, findCandidatesForGap } from '../match';
import { assessMatchFit } from '../fit-assessment';

const RUN_TAG = Date.now();
const URL_A = `https://www.youtube.com/watch?v=m6-match-a-${RUN_TAG}`;
const URL_B = `https://www.youtube.com/watch?v=m6-match-b-${RUN_TAG}`;
const TEST_STARTED_AT = new Date();

/** 1024-dim unit vector with a single 1 at `index`. */
function unitVec(index: number): number[] {
  const v = new Array<number>(1024).fill(0);
  v[index] = 1;
  return v;
}

let subA: string; // library source submission
let subB: string; // gap-owning submission
let processA: string;
let processB: string;
let libraryProcessId: string;
let gapReportB: string;
let gapId: string;

beforeAll(async () => {
  // Submission A + process A → promoted library process (with fake embedding)
  const [sa] = await db
    .insert(submissions)
    .values({ url: URL_A, source: 'human', status: 'analyzed' })
    .returning();
  subA = sa.id;

  const [pa] = await db
    .insert(processes)
    .values({
      submissionId: subA,
      processNumber: 1,
      totalProcessesInSource: 1,
      name: 'M6 Library Source Process',
      category: 'outreach',
      goal: 'Book calls with cold email',
      depthScore: '0.90',
    })
    .returning();
  processA = pa.id;

  const [lp] = await db
    .insert(libraryProcesses)
    .values({
      sourceProcessId: processA,
      sourceSubmissionId: subA,
      name: 'M6 Cold Email Library Process',
      summary: 'Cold email outreach playbook',
      category: 'outreach',
      businessFunction: 'customer_acquisition',
      goal: 'Book calls with cold email',
      contentSnapshot: {
        steps: [
          { step_number: 1, title: 'Build lead list', instruction: 'Scrape leads.' },
        ],
        techniques: [],
        tools: [],
        common_mistakes: [],
        metrics: [],
        decision_frameworks: [],
      },
      status: 'validated',
      depthScore: '0.90',
      embedding: unitVec(0),
      embeddingModel: 'test-fake',
      embeddedAt: new Date(),
      promotedBy: 'human',
    })
    .returning();
  libraryProcessId = lp.id;

  // Submission B + process B + gap report + gap (the gap to match)
  const [sb] = await db
    .insert(submissions)
    .values({ url: URL_B, source: 'human', status: 'analyzed' })
    .returning();
  subB = sb.id;

  const [pb] = await db
    .insert(processes)
    .values({
      submissionId: subB,
      processNumber: 1,
      totalProcessesInSource: 1,
      name: 'M6 Gap Owner Process',
      category: 'conversion',
      goal: 'Sell a course',
      depthScore: '0.50',
    })
    .returning();
  processB = pb.id;

  const [gr] = await db
    .insert(gapReports)
    .values({
      processId: processB,
      frameworkVariant: 'conversion',
      completenessScore: '0.40',
      iteration: 1,
    })
    .returning();
  gapReportB = gr.id;

  const [g] = await db
    .insert(gaps)
    .values({
      gapReportId: gapReportB,
      stage: 'lead outreach and marketing',
      description: 'No process for booking calls with cold traffic',
      severity: 4,
      researchability: 'high',
      status: 'open',
    })
    .returning();
  gapId = g.id;
});

afterAll(async () => {
  // gap_library_matches cascade away with gaps (gapId FK)
  if (gapReportB) await db.delete(gapReports).where(eq(gapReports.id, gapReportB));
  if (libraryProcessId) {
    await db.delete(auditLog).where(eq(auditLog.entityId, libraryProcessId));
    await db.delete(libraryProcesses).where(eq(libraryProcesses.id, libraryProcessId));
  }
  if (processA) await db.delete(processes).where(eq(processes.id, processA));
  if (processB) await db.delete(processes).where(eq(processes.id, processB));
  const subIds = [subA, subB].filter(Boolean);
  if (subIds.length > 0) {
    await db.delete(auditLog).where(inArray(auditLog.entityId, subIds));
    await db.delete(submissions).where(inArray(submissions.id, subIds));
  }
  if (gapId) await db.delete(auditLog).where(eq(auditLog.entityId, gapId));
  // fit-assessment api log rows (no submission id) created during this run
  await db
    .delete(apiCallsLog)
    .where(
      and(
        eq(apiCallsLog.operation, 'fit_assessment'),
        eq(apiCallsLog.modelVersion, 'claude-haiku-4-5'),
        gt(apiCallsLog.createdAt, TEST_STARTED_AT),
      ),
    );
});

describe('findCandidatesForGap', () => {
  it('excludes library processes from the same submission', async () => {
    const result = await findCandidatesForGap(
      { id: gapId, stage: 'lead outreach and marketing', submissionId: subA },
      unitVec(0),
    );
    expect(result.matchCount).toBe(0);
    expect(result.matchIds).toHaveLength(0);
  });

  it('applies the business-function filter derived from the gap stage', async () => {
    // 'pricing strategy revenue' → monetization_pricing, which excludes the
    // customer_acquisition library process even with a perfect vector.
    const result = await findCandidatesForGap(
      { id: gapId, stage: 'pricing strategy revenue', submissionId: subB },
      unitVec(0),
    );
    expect(result.matchCount).toBe(0);
  });

  it('drops candidates below the similarity threshold', async () => {
    // Orthogonal vector → cosine similarity 0 < SUGGEST_THRESHOLD.
    const result = await findCandidatesForGap(
      { id: gapId, stage: 'lead outreach and marketing', submissionId: subB },
      unitVec(1),
    );
    expect(result.matchCount).toBe(0);
    const rows = await db
      .select()
      .from(gapLibraryMatches)
      .where(eq(gapLibraryMatches.gapId, gapId));
    expect(rows).toHaveLength(0);
  });

  it('inserts a suggested match and increments times_suggested', async () => {
    const result = await findCandidatesForGap(
      { id: gapId, stage: 'lead outreach and marketing', submissionId: subB },
      unitVec(0), // identical to the library embedding → similarity 1
    );
    expect(result.matchCount).toBe(1);
    expect(result.matchIds).toHaveLength(1);

    const [match] = await db
      .select()
      .from(gapLibraryMatches)
      .where(eq(gapLibraryMatches.gapId, gapId));
    expect(match).toBeDefined();
    expect(match.libraryProcessId).toBe(libraryProcessId);
    expect(match.status).toBe('suggested');
    expect(match.rank).toBe(1);
    expect(Number(match.similarity)).toBeCloseTo(1.0, 2);

    const [lp] = await db
      .select({ timesSuggested: libraryProcesses.timesSuggested })
      .from(libraryProcesses)
      .where(eq(libraryProcesses.id, libraryProcessId));
    expect(lp.timesSuggested).toBe(1);
  });

  it('dedupes on (gapId, libraryProcessId) and does not re-increment counters', async () => {
    const result = await findCandidatesForGap(
      { id: gapId, stage: 'lead outreach and marketing', submissionId: subB },
      unitVec(0),
    );
    // Candidate still found, but nothing new inserted.
    expect(result.matchCount).toBe(1);
    expect(result.matchIds).toHaveLength(0);

    const rows = await db
      .select()
      .from(gapLibraryMatches)
      .where(eq(gapLibraryMatches.gapId, gapId));
    expect(rows).toHaveLength(1);

    const [lp] = await db
      .select({ timesSuggested: libraryProcesses.timesSuggested })
      .from(libraryProcesses)
      .where(eq(libraryProcesses.id, libraryProcessId));
    expect(lp.timesSuggested).toBe(1);
  });

  it('matches an unknown stage against the whole library (no function filter)', async () => {
    const result = await findCandidatesForGap(
      { id: gapId, stage: 'zz completely unknown stage zz', submissionId: subB },
      unitVec(0),
    );
    // Match already exists → kept but not re-inserted.
    expect(result.matchCount).toBe(1);
    expect(result.matchIds).toHaveLength(0);
  });
});

describe('matchGapsToLibrary without an embedding key', () => {
  const savedVoyage = process.env.VOYAGE_API_KEY;
  const savedOpenai = process.env.OPENAI_API_KEY;
  const savedProvider = process.env.EMBEDDING_PROVIDER;

  afterEach(() => {
    if (savedVoyage === undefined) delete process.env.VOYAGE_API_KEY;
    else process.env.VOYAGE_API_KEY = savedVoyage;
    if (savedOpenai === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = savedOpenai;
    if (savedProvider === undefined) delete process.env.EMBEDDING_PROVIDER;
    else process.env.EMBEDDING_PROVIDER = savedProvider;
  });

  it('fails open: returns [] and leaves gaps untouched', async () => {
    delete process.env.VOYAGE_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.EMBEDDING_PROVIDER;

    const results = await matchGapsToLibrary([gapId]);
    expect(results).toEqual([]);

    // The gap is still open — nothing was mutated by the failed matching.
    const [g] = await db.select().from(gaps).where(eq(gaps.id, gapId));
    expect(g.status).toBe('open');
  });

  it('returns [] for an empty input without touching the DB', async () => {
    await expect(matchGapsToLibrary([])).resolves.toEqual([]);
  });
});

describe('assessMatchFit with a mocked Anthropic API', () => {
  const savedKey = process.env.ANTHROPIC_API_KEY;

  afterEach(() => {
    if (savedKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = savedKey;
    vi.unstubAllGlobals();
  });

  it('updates the match row with verdict/score/rationale', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';

    const [match] = await db
      .select({ id: gapLibraryMatches.id })
      .from(gapLibraryMatches)
      .where(eq(gapLibraryMatches.gapId, gapId));
    expect(match).toBeDefined();

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          content: [
            {
              type: 'text',
              text: '```json\n{"verdict": "strong", "fit_score": 0.9, "rationale": "Directly covers cold email booking."}\n```',
            },
          ],
          usage: { input_tokens: 500, output_tokens: 60 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await assessMatchFit([match.id]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('test-key');
    expect(headers['anthropic-version']).toBe('2023-06-01');
    const body = JSON.parse(init.body as string) as { model: string };
    expect(body.model).toBe('claude-haiku-4-5');

    const [updated] = await db
      .select()
      .from(gapLibraryMatches)
      .where(eq(gapLibraryMatches.id, match.id));
    expect(updated.fitVerdict).toBe('strong');
    expect(Number(updated.fitScore)).toBeCloseTo(0.9, 2);
    expect(updated.fitAssessment).toBe('Directly covers cold email booking.');
  });

  it('leaves the row unchanged when the model output is malformed', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';

    const [match] = await db
      .select()
      .from(gapLibraryMatches)
      .where(eq(gapLibraryMatches.gapId, gapId));

    // Reset fit fields so we can observe "no update".
    await db
      .update(gapLibraryMatches)
      .set({ fitVerdict: null, fitScore: null, fitAssessment: null })
      .where(eq(gapLibraryMatches.id, match.id));

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: 'I am unable to produce JSON today.' }],
            usage: { input_tokens: 500, output_tokens: 20 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await assessMatchFit([match.id]);

    const [after] = await db
      .select()
      .from(gapLibraryMatches)
      .where(eq(gapLibraryMatches.id, match.id));
    expect(after.fitVerdict).toBeNull();
    expect(after.fitScore).toBeNull();
    expect(after.fitAssessment).toBeNull();
  });
});
