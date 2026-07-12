import Link from 'next/link';

export const metadata = {
  title: 'How the Pipeline Works — Autonomous Business Idea Agent',
};

const PHASES: {
  id: string;
  n: string;
  name: string;
  tagline: string;
  what: string[];
  output: string;
  auto: string;
}[] = [
  {
    id: 'ingest',
    n: '1',
    name: 'INGEST',
    tagline: 'Turn a video into structured, cited processes.',
    what: [
      'Downloads the video’s transcript (auto-captions) and stores it as the single source of truth.',
      'Claude extracts every distinct business process the creator teaches: numbered steps with the actual how-to, tips, gotchas, tools, metrics, and assumptions.',
      'Every step must carry a citation — a timestamp plus a verbatim quote from the transcript. Nothing enters a process without one.',
      'Each process gets an honest depth score (0–1): can you execute this from the video alone, or was it only mentioned in passing?',
    ],
    output: 'Processes with steps, citations, and depth scores on the submission page.',
    auto: 'Runs immediately after you submit a URL.',
  },
  {
    id: 'verify',
    n: '1.5',
    name: 'CITATION VERIFICATION',
    tagline: 'Mechanically re-check every quote against the transcript.',
    what: [
      'A deterministic (non-AI) pass fuzzy-matches each step’s citation quote against the stored transcript near its claimed timestamp.',
      'Verified steps get a checkmark and match score. Failed citations downgrade the step’s confidence — a claim we can’t trace to the source is treated as unreliable.',
      'This is the pipeline’s defense against extraction hallucination: extraction says “the video said X at 12:34”, verification proves it.',
    ],
    output: 'Per-step verification badges; corpus-wide verification rates feed library quality scores.',
    auto: 'Runs automatically right after ingest completes.',
  },
  {
    id: 'analyze',
    n: '2',
    name: 'ANALYZE',
    tagline: 'Find what the video did NOT give you.',
    what: [
      'For each extracted process, Claude (with raw transcript excerpts as evidence) identifies every gap between “what the video taught” and “what you’d need to actually execute”.',
      'Each gap is classified into one of three buckets: assumption (source was silent, we inferred), open question (only the creator or an expert could answer), or withheld (the creator deliberately gatekept it — “I won’t share our exact strategy…”).',
      'Withheld gaps require verbatim quoted evidence and get an impact rating (blocking / degraded / cosmetic) plus a remediation route (seek elsewhere / treat as incomplete / safe to skip).',
      'Every gap also gets a severity (1–5) for research prioritization and a researchability rating.',
      'If the process library holds a proven process matching a gap (e.g. another video’s customer-acquisition process), it is suggested here instead of being researched from scratch.',
    ],
    output: 'The Gap Analysis section: typed, evidenced gaps with a completeness score per process.',
    auto: 'Auto-fires per process as ingest lands. High-depth processes are auto-promoted to the library as candidates.',
  },
  {
    id: 'research',
    n: '3',
    name: 'RESEARCH',
    tagline: 'Fill the gaps from the rest of the internet.',
    what: [
      'A long-running Claude agent (up to 50 web-search turns) researches the highest-severity open gaps — the ones not already covered by a library match.',
      'Every source found is scored 0–1 for credibility across five signals: verifiable outcomes, practitioner indicators, cross-source corroboration, recency, engagement quality.',
      'When credible sources disagree, the conflict is recorded with a resolution type — often “A/B test it”, turning disagreements into experiments instead of assumptions.',
      'Each researched gap is marked researched / partially researched / still open, so synthesis knows how solid the ground is.',
    ],
    output: 'Research dossiers per gap with scored sources and conflicts.',
    auto: 'Auto-fires once, when the last process finishes analysis.',
  },
  {
    id: 'synthesize',
    n: '4',
    name: 'SYNTHESIZE',
    tagline: 'Compose everything into an executable playbook.',
    what: [
      'Claude merges the video’s processes, the research findings, and any accepted library processes into one step-by-step execution playbook.',
      'The playbook defines a minimum viable test (MVT), a budget cap, a time budget, and abandon criteria — the guardrails every later phase respects.',
      'Each playbook step is tagged with its origin: from the source video, from the library, from research, or synthesized.',
      'Where research found contradictions it may propose an A/B experiment with variant playbooks.',
    ],
    output: 'A versioned playbook awaiting your review.',
    auto: 'Auto-fires when research completes — then STOPS at the first human gate.',
  },
  {
    id: 'gate',
    n: '⏸',
    name: 'APPROVAL GATE',
    tagline: 'Nothing spends money or executes without a decision.',
    what: [
      'The playbook appears on the Approvals page with a 72-hour countdown. Approve to continue, reject to halt. Expired gates pause the submission until re-triggered — silence never approves anything.',
      'Later gates guard revisions, budget increases, iteration continuations, and abandon/success confirmation.',
      'The autopilot (Settings → Automation) can auto-approve routine re-approvals within strict budget/iteration caps at semi or full autonomy — but the first playbook of any idea, abandons, and budget increases always require a human.',
    ],
    output: 'Your decision, audit-logged — whether made by you or (within policy) by the autopilot.',
    auto: 'Never automatic on the first cycle.',
  },
  {
    id: 'plan',
    n: '4.5',
    name: 'PLAN REVISION',
    tagline: 'Map playbook steps to automatable tooling.',
    what: [
      'Each playbook step is assessed against the tool registry: can it run fully automated (an n8n workflow), semi-automated, or does it need a human?',
      'The result is a concrete revision — a versioned execution plan with workflow definitions — that gets its own approval gate.',
    ],
    output: 'A revision with an automation assessment, awaiting approval.',
    auto: 'Auto-fires after playbook approval.',
  },
  {
    id: 'execute',
    n: '5',
    name: 'EXECUTE (simulated)',
    tagline: 'Run the playbook — currently as a simulation.',
    what: [
      'Claude walks the approved playbook step by step and records what each action would do, its cost, its result, and any artifacts.',
      'Execution is simulated in this version: no real ads are bought and no real pages are published. The data model is built so real executors can plug in per step type later.',
      'Spend is tracked against the budget cap either way — the accounting is real even when the actions are not.',
    ],
    output: 'An execution log with per-action results and spend.',
    auto: 'Auto-fires after revision approval.',
  },
  {
    id: 'monitor',
    n: '6',
    name: 'MONITOR',
    tagline: 'Observe performance — repeatedly, on a schedule.',
    what: [
      'Assesses the execution’s performance: quantitative metrics vs. expectations, qualitative signals (sentiment, objections), and slow-burn indicators.',
      'Unlike the old single-shot design, monitoring re-runs on an interval (default 24h, configurable). Each observation is compared with the previous one to compute a trend.',
      'Improving or flat trends keep observing quietly. A declining trend, a decisive result, or the observation cap escalates to diagnosis.',
    ],
    output: 'Performance reports accumulating over time.',
    auto: 'First run fires after execution; re-runs are driven by the 5-minute heartbeat.',
  },
  {
    id: 'diagnose',
    n: '7',
    name: 'DIAGNOSE',
    tagline: 'Decide what the results mean.',
    what: [
      'Claude classifies the outcome — working / partial / not working / insufficient data — and recommends a next move: tweak, pivot, research more, or abandon.',
      'It generates testable hypotheses with supporting and contradicting evidence, may file a change request against the playbook, and can register newly-discovered gaps.',
      'A “working” diagnosis upgrades any library processes the playbook used — execution evidence is how library entries climb from candidate to validated to proven.',
    ],
    output: 'A diagnosis report driving the iteration decision.',
    auto: 'Fires when monitoring escalates.',
  },
  {
    id: 'iterate',
    n: '8',
    name: 'ITERATE',
    tagline: 'Close the loop — improve, pivot, or stop.',
    what: [
      'A tweak or pivot recommendation creates an iteration gate; approval loops back to SYNTHESIZE for the next playbook version, carrying everything learned.',
      'Safety rails bound the loop: iteration cap, budget cap, time budget, and oscillation detection (A→B→A flip-flopping forces a stop-and-confirm).',
      'At semi/full autonomy the autopilot can approve tweak (and at full, pivot) iterations within your cost caps — every action audit-logged, kill switch always available.',
      'Abandon and success are always confirmed by a human. Always.',
    ],
    output: 'Either the next iteration, or a final SUCCEEDED / ABANDONED verdict.',
    auto: 'Semi/full autonomy automates the middle; the ends stay human.',
  },
];

const SCORES: { name: string; where: string; meaning: string }[] = [
  {
    name: 'Step confidence (0–1)',
    where: 'Each process step on the submission page',
    meaning:
      'How faithfully the step captures what the source actually taught. High = the creator demonstrated it explicitly and completely; low = pieced together from passing mentions. Enforced by citation verification: a step whose quote cannot be verified against the transcript is capped at 0.4 regardless of what extraction claimed.',
  },
  {
    name: 'Citation match (✓ / ⚠)',
    where: 'Next to step citations',
    meaning:
      'Mechanical proof that the step’s quoted evidence really appears in the transcript near the claimed timestamp, with a similarity score. ⚠ UNVERIFIED means the quote could not be found — treat the step as unreliable.',
  },
  {
    name: 'Depth score (0–1)',
    where: 'Each process header',
    meaning:
      'Could you execute this process from the video alone? 0.8+ = executable as taught; below 0.4 = the video mostly gestures at it. Processes scoring ≥ 0.7 are auto-promoted to the library as candidates.',
  },
  {
    name: 'Completeness (0–1, initial → with research)',
    where: 'Gap analysis, per process',
    meaning:
      'How execution-ready the process is. The initial number is ANALYZE’s verdict on the video alone and never changes. The “with research” number adds severity-weighted credit for every gap that research or a library match closed.',
  },
  {
    name: 'Gap severity (1–5)',
    where: 'Each gap',
    meaning:
      '5 = blocking (cannot proceed without resolving), 4 = will fail at this step, 3 = significantly impaired, 2 = quality loss, 1 = cosmetic. Drives research prioritization.',
  },
  {
    name: 'Source credibility (0–1)',
    where: 'Research dossier sources',
    meaning:
      'Trustworthiness of an external research source, averaged from five signals: verifiable outcomes, practitioner indicators, cross-source corroboration, recency, and engagement quality. This scores the evidence found on the web — not the original video.',
  },
  {
    name: 'Classification confidence (0–1)',
    where: 'Source classification card',
    meaning:
      'How confidently the source video was classified into its business-model type (e.g. SaaS, content, services). Low values mean the video straddles models — read its processes with that in mind.',
  },
];

const EXTRAS: { title: string; body: string }[] = [
  {
    title: 'The Process Library',
    body: 'Proven processes get promoted into a reusable library (automatically when extraction depth ≥ 0.7, or manually from any submission). When ANALYZE finds a gap in a new video — say, great product development but no customer acquisition — the library is searched for a matching process from other videos. Accepting a match fills the gap with battle-tested content instead of web research, and playbook steps built from it are tracked so real execution results feed back into the library entry’s reputation (candidate → validated → proven).',
  },
  {
    title: 'The Heartbeat & Watchdog',
    body: 'An n8n schedule ticks every 5 minutes: it expires stale gates, requeues stuck jobs (up to 3 retries before failing with a reason), drains the submission queue, re-runs interval monitoring, evaluates autopilot approvals, advances A/B experiments, takes a daily pipeline-health snapshot, and runs a weekly self-retrospective whose improvement suggestions appear on the Health page. If the app was down when a result arrived, the watchdog notices and retries — the pipeline heals itself.',
  },
  {
    title: 'Costs & Audit',
    body: 'Every AI call logs its real dollar cost per phase (see the Budget page and each submission’s cost section). Every state change, gate decision, and autopilot action is written to the audit trail — including who (or what) decided.',
  },
];

export default function HelpPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold">How the Pipeline Works</h1>
        <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
          One YouTube URL goes in. The system extracts the business processes the
          video teaches, finds what the creator left out (or deliberately kept
          back), fills those gaps from research and the process library, composes
          an executable playbook, and then tests and improves it in a loop &mdash;
          pausing for your approval at every consequential step.
        </p>
      </div>

      <div className="space-y-6">
        {PHASES.map((p) => (
          <section
            key={p.id}
            id={p.id}
            className="border rounded-lg p-4 sm:p-5 bg-white scroll-mt-20"
          >
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-xs font-mono rounded bg-muted px-2 py-0.5">
                {p.n}
              </span>
              <h2 className="text-lg font-semibold">{p.name}</h2>
              <span className="text-sm text-muted-foreground">{p.tagline}</span>
            </div>
            <ul className="mt-3 space-y-1.5 text-sm leading-relaxed list-disc pl-5">
              {p.what.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
            <div className="mt-3 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
              <p>
                <span className="font-medium text-foreground">You see:</span>{' '}
                {p.output}
              </p>
              <p>
                <span className="font-medium text-foreground">Automation:</span>{' '}
                {p.auto}
              </p>
            </div>
          </section>
        ))}
      </div>

      <section id="scores" className="border rounded-lg p-4 sm:p-5 bg-white scroll-mt-20">
        <h2 className="text-base font-semibold">What the scores mean</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Every number in the app answers a different question — none of them is
          &ldquo;is this advice true?&rdquo;. High scores mean faithfully captured and
          well-evidenced, not guaranteed to work.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b">
                <th className="py-2 pr-3 font-medium">Score</th>
                <th className="py-2 pr-3 font-medium">Where</th>
                <th className="py-2 font-medium">Meaning</th>
              </tr>
            </thead>
            <tbody>
              {SCORES.map((s) => (
                <tr key={s.name} className="border-b last:border-0 align-top">
                  <td className="py-2 pr-3 font-medium whitespace-nowrap">{s.name}</td>
                  <td className="py-2 pr-3 text-muted-foreground">{s.where}</td>
                  <td className="py-2 leading-relaxed">{s.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="space-y-4">
        {EXTRAS.map((e) => (
          <section key={e.title} className="border rounded-lg p-4 sm:p-5 bg-white">
            <h2 className="text-base font-semibold">{e.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {e.body}
            </p>
          </section>
        ))}
      </div>

      <p className="text-xs text-muted-foreground pb-8">
        Quick links:{' '}
        <Link className="underline hover:text-foreground" href="/submit">
          Submit a video
        </Link>{' '}
        &middot;{' '}
        <Link className="underline hover:text-foreground" href="/approvals">
          Pending approvals
        </Link>{' '}
        &middot;{' '}
        <Link className="underline hover:text-foreground" href="/library">
          Process library
        </Link>{' '}
        &middot;{' '}
        <Link className="underline hover:text-foreground" href="/settings/automation">
          Autonomy settings
        </Link>{' '}
        &middot;{' '}
        <Link className="underline hover:text-foreground" href="/health">
          Pipeline health
        </Link>
      </p>
    </div>
  );
}
