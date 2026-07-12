/**
 * Cowork backfill importer CLI (M5).
 *
 * One-time import of Cowork "video-to-process-docs" Markdown packages into the
 * DB as submissions + processes + gaps, seeding the process library.
 *
 * Usage (run from web/):
 *   npm run import:cowork -- <packageDir> [--dry-run] [--promote]
 *   npm run import:cowork -- --all [--root <path>] [--dry-run] [--promote]
 *
 * --dry-run parses and prints a summary without opening a DB connection.
 * --promote promotes High-confidence processes into the library after import.
 */
import * as fs from 'fs';
import * as path from 'path';
import { config } from 'dotenv';
import { parsePackage, classifyCategory, type ParsedPackage } from './parse-package';

// Load web/.env.local before any dynamic import of DB modules.
config({ path: path.resolve(__dirname, '..', '..', '.env.local') });

const DEFAULT_ROOT =
  'C:\\Users\\Stitch\\AppData\\Roaming\\Claude\\local-agent-mode-sessions\\8cac3118-1118-46dd-b991-928515639a9b\\99ca3be5-279a-4697-a543-7bc07ecdebde';

interface CliArgs {
  packageDir?: string;
  all: boolean;
  root: string;
  dryRun: boolean;
  promote: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { all: false, root: DEFAULT_ROOT, dryRun: false, promote: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') args.all = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--promote') args.promote = true;
    else if (a === '--root') args.root = argv[++i];
    else if (!a.startsWith('--')) args.packageDir = a;
    else {
      console.error(`Unknown flag: ${a}`);
      process.exit(2);
    }
  }
  if (!args.all && !args.packageDir) {
    console.error('Usage: import-cowork-package.ts <packageDir> | --all [--root <path>] [--dry-run] [--promote]');
    process.exit(2);
  }
  return args;
}

/** Discover package dirs: <root>/local_<uuid>/outputs/<slug>/ containing manifest.md. */
function discoverPackages(root: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(root)) {
    console.error(`Root not found: ${root}`);
    process.exit(2);
  }
  for (const localDir of fs.readdirSync(root)) {
    if (!localDir.startsWith('local_')) continue;
    const outputs = path.join(root, localDir, 'outputs');
    if (!fs.existsSync(outputs) || !fs.statSync(outputs).isDirectory()) continue;
    for (const slug of fs.readdirSync(outputs)) {
      const pkgDir = path.join(outputs, slug);
      if (!fs.statSync(pkgDir).isDirectory()) continue;
      if (!fs.existsSync(path.join(pkgDir, 'manifest.md'))) continue; // skips tooling outputs
      out.push(pkgDir);
    }
  }
  return out.sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
}

function summarizeDryRun(pkg: ParsedPackage): void {
  const steps = pkg.processes.reduce((n, p) => n + (p.sop?.steps.length ?? 0), 0);
  const tools = pkg.processes.reduce((n, p) => n + (p.sop?.tools.length ?? 0), 0);
  const mistakes = pkg.processes.reduce(
    (n, p) => n + (p.sop ? p.sop.commonMistakes.length + p.sop.troubleshooting.length : 0),
    0,
  );
  console.log(`\n=== ${pkg.slug}`);
  console.log(`  url: ${pkg.manifest.url ?? '(none — will use fallback)'}`);
  console.log(`  title: ${pkg.manifest.title ?? '(none)'}`);
  console.log(
    `  processes: ${pkg.processes.length} | steps: ${steps} | tools: ${tools} | mistakes+troubleshooting: ${mistakes}`,
  );
  console.log(
    `  gaps: withheld=${pkg.withheld.length} open_questions=${pkg.openQuestions.length} assumptions=${pkg.assumptions.length}`,
  );
  for (const p of pkg.processes) {
    const cat = classifyCategory(p.name, p.purpose);
    console.log(
      `    P${p.number} [${p.confidence.padEnd(6)}] ${cat.padEnd(18)} ${p.name}` +
        (p.sop ? ` (${p.sop.steps.length} steps)` : ' (NO SOP)'),
    );
  }
  if (pkg.warnings.length > 0) {
    for (const w of pkg.warnings) console.log(`    warn: ${w}`);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const packageDirs = args.all ? discoverPackages(args.root) : [args.packageDir!];

  if (packageDirs.length === 0) {
    console.error('No packages found.');
    process.exit(1);
  }
  console.log(`Found ${packageDirs.length} package(s)${args.dryRun ? ' (dry run)' : ''}.`);

  let errors = 0;

  if (args.dryRun) {
    let totalProcs = 0;
    let totalSteps = 0;
    let totalGaps = 0;
    for (const dir of packageDirs) {
      try {
        const pkg = parsePackage(dir);
        summarizeDryRun(pkg);
        totalProcs += pkg.processes.length;
        totalSteps += pkg.processes.reduce((n, p) => n + (p.sop?.steps.length ?? 0), 0);
        totalGaps += pkg.withheld.length + pkg.openQuestions.length + pkg.assumptions.length;
      } catch (err) {
        errors++;
        console.error(`ERROR ${path.basename(dir)}: ${(err as Error).message}`);
      }
    }
    console.log(
      `\nDry-run totals: ${packageDirs.length} packages, ${totalProcs} processes, ${totalSteps} steps, ~${totalGaps} gap items (pre-fanout), ${errors} errors`,
    );
    process.exit(errors > 0 ? 1 : 0);
  }

  // Real import: only now load DB-touching code.
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set (expected in web/.env.local).');
    process.exit(2);
  }
  // The shared connection (src/lib/db/connection.ts) runs postgres.js with
  // prepared statements enabled. Against the Supavisor TRANSACTION-mode pooler
  // (port 6543) that silently corrupts multi-statement transactions (verified:
  // half the per-package transactions landed on wrong backend sessions and
  // vanished). Rewrite to the SESSION-mode pooler (port 5432) for this
  // one-shot transactional import.
  if (process.env.DATABASE_URL.includes(':6543/')) {
    process.env.DATABASE_URL = process.env.DATABASE_URL.replace(':6543/', ':5432/');
    console.log('Rewrote DATABASE_URL to session-mode pooler (6543 -> 5432) for transactional safety.');
  }
  const { importPackage, closeDb } = await import('./db-import');

  const totals = {
    imported: 0,
    skipped: 0,
    processes: 0,
    steps: 0,
    tools: 0,
    mistakes: 0,
    decisions: 0,
    processAssumptions: 0,
    gapsWithheld: 0,
    gapsOpenQuestion: 0,
    gapsAssumption: 0,
    promoted: 0,
  };

  for (const dir of packageDirs) {
    const slug = path.basename(dir);
    try {
      const pkg = parsePackage(dir);
      const r = await importPackage(pkg, { promote: args.promote });
      if (r.skipped) {
        totals.skipped++;
        console.log(`SKIP     ${slug} (already imported as submission ${r.submissionId})`);
        continue;
      }
      totals.imported++;
      totals.processes += r.processCount;
      totals.steps += r.stepCount;
      totals.tools += r.toolCount;
      totals.mistakes += r.mistakeCount;
      totals.decisions += r.decisionCount;
      totals.processAssumptions += r.assumptionRowCount;
      totals.gapsWithheld += r.gapCounts.withheld;
      totals.gapsOpenQuestion += r.gapCounts.openQuestion;
      totals.gapsAssumption += r.gapCounts.assumption;
      totals.promoted += r.promotedCount;
      const gapsTotal = r.gapCounts.withheld + r.gapCounts.openQuestion + r.gapCounts.assumption;
      console.log(
        `IMPORTED ${slug}: ${r.processCount} processes, ${r.stepCount} steps, ${gapsTotal} gaps ` +
          `(w=${r.gapCounts.withheld} q=${r.gapCounts.openQuestion} a=${r.gapCounts.assumption})` +
          (args.promote ? `, promoted ${r.promotedCount}` : ''),
      );
      for (const w of r.warnings) console.log(`  warn: ${w}`);
    } catch (err) {
      errors++;
      console.error(`ERROR    ${slug}: ${(err as Error).message}`);
    }
  }

  console.log(
    `\nTotals: imported=${totals.imported} skipped=${totals.skipped} errors=${errors}\n` +
      `  processes=${totals.processes} steps=${totals.steps} tools=${totals.tools} ` +
      `mistakes=${totals.mistakes} decision_frameworks=${totals.decisions} process_assumptions=${totals.processAssumptions}\n` +
      `  gaps: withheld=${totals.gapsWithheld} open_question=${totals.gapsOpenQuestion} assumption=${totals.gapsAssumption}` +
      (args.promote ? `\n  library promotions=${totals.promoted}` : ''),
  );

  await closeDb();
  process.exit(errors > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
