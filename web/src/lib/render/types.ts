/**
 * Data shapes for the Markdown package renderer (M8a, Track 1 Phase 4).
 *
 * These are deliberately plain-object shapes (a subset of the Drizzle row
 * types) so every renderer stays pure and testable with fixture literals.
 * The DB loader in package-renderer.ts maps real rows into these shapes.
 */

export interface PackageSourceInfo {
  /** submissions.id */
  submissionId: string;
  /** submissions.url */
  url: string;
  /** source_documents.title (falls back to URL when missing) */
  title: string | null;
  /** source_documents.channel_name */
  channelName: string | null;
  /** source_documents.summary */
  summary: string | null;
  /** source_documents.business_model_type */
  businessModelType: string | null;
  /** source_documents.category_tags (string[] when present) */
  categoryTags: string[] | null;
  /** ISO date the source was ingested/documented */
  documentedAt: string | null;
}

export interface PackageProcessStep {
  stepNumber: number;
  title: string;
  instruction: string;
  tips: string[] | null;
  gotchas: string[] | null;
  expectedDuration: string | null;
  citationTimestampStart: string | null;
  citationTimestampEnd: string | null;
  citationQuote: string | null;
  confidence: string | null;
  /** M3 deterministic citation verification: null = not yet verified */
  citationVerified: boolean | null;
  citationMatchScore: string | null;
}

export interface PackageTechnique {
  name: string;
  description: string;
  implementation: string | null;
  whenToUse: string | null;
  whenNotToUse: string | null;
  citationQuote: string | null;
}

export interface PackageDecisionFrameworkOption {
  option: string;
  pros?: string[];
  cons?: string[];
  when_best?: string;
}

export interface PackageDecisionFramework {
  name: string;
  description: string;
  options: PackageDecisionFrameworkOption[];
  recommendation: string | null;
  citationQuote: string | null;
}

export interface PackageCommonMistake {
  mistake: string;
  consequence: string | null;
  fix: string | null;
  citationQuote: string | null;
}

export interface PackageProcessTool {
  toolName: string;
  purpose: string | null;
  isRequired: boolean;
  alternatives: string[] | null;
}

export interface PackageProcessMetric {
  metricName: string;
  value: string;
  citation: string | null;
  verified: boolean;
}

export interface PackageProcessAssumption {
  statement: string;
  riskLevel: 'high' | 'medium' | 'low';
  yourContext: string | null;
}

export interface PackageProcess {
  id: string;
  processNumber: number;
  name: string;
  category: string;
  goal: string;
  /** numeric string 0.00–1.00 */
  depthScore: string;
  prerequisites: string[] | null;
  expectedOutcome: string | null;
  citationTimestampStart: string | null;
  citationTimestampEnd: string | null;
  steps: PackageProcessStep[];
  techniques: PackageTechnique[];
  decisionFrameworks: PackageDecisionFramework[];
  commonMistakes: PackageCommonMistake[];
  tools: PackageProcessTool[];
  metrics: PackageProcessMetric[];
  assumptions: PackageProcessAssumption[];
}

export type PackageGapType = 'assumption' | 'open_question' | 'withheld';

export interface PackageGap {
  id: string;
  /** processes.process_number this gap's report belongs to (null when unlinked) */
  processNumber: number | null;
  stage: string;
  description: string;
  severity: number;
  researchability: string;
  status: string;
  gapType: PackageGapType;
  withheldTypes: string[] | null;
  impact: 'blocking' | 'degraded' | 'cosmetic' | null;
  recommendation: 'seek_elsewhere' | 'treat_as_incomplete' | 'safe_to_skip' | null;
  evidenceQuote: string | null;
  evidenceTimestamp: string | null;
  /** Names of accepted/applied library processes matched to this gap */
  libraryMatchNames: string[];
}

export type PlaybookStepOrigin = 'source_video' | 'library' | 'research' | 'synthesized' | null;

export interface PackagePlaybookStep {
  stepNumber: number;
  action: string;
  automationTier: string | null;
  successCriteria: string | null;
  estimatedCostUsd: string | null;
  estimatedHours: string | null;
  sourceType: PlaybookStepOrigin;
  /** library_processes.name when sourceType='library' */
  libraryProcessName: string | null;
}

export interface PackagePlaybook {
  version: number;
  status: string | null;
  changeSummary: string | null;
  mvt: unknown;
  budgetCapUsd: string | null;
  timeBudgetDays: number | null;
  abandonCriteria: unknown;
  steps: PackagePlaybookStep[];
}

export interface SubmissionPackageData {
  source: PackageSourceInfo;
  processes: PackageProcess[];
  gaps: PackageGap[];
  /** Count of research dossiers linked to this submission's gaps */
  researchDossierCount: number;
  /** Latest-version playbook for the submission, when one exists */
  playbook: PackagePlaybook | null;
}

export interface RenderedFile {
  /** POSIX-style relative path inside the package, e.g. `sops/01-....md` */
  path: string;
  content: string;
}
