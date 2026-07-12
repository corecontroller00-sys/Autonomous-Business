/**
 * Library tuning knobs (M4 core, M6 matching automation).
 */

/** Minimum process depth_score for automatic candidate promotion. */
export const AUTO_CANDIDATE_DEPTH = 0.7;

/** Minimum average step confidence for automatic candidate promotion. */
export const AUTO_CANDIDATE_MIN_AVG_CONFIDENCE = 0.7;

/** Minimum cosine similarity for a library process to be suggested for a gap. */
export const SUGGEST_THRESHOLD = parseFloat(
  process.env.LIBRARY_MATCH_SUGGEST_THRESHOLD ?? '0.55',
);

// M6 auto-accept flags (matching automation) — off by default.
export const AUTOACCEPT_ENABLED = process.env.LIBRARY_AUTOACCEPT_ENABLED === 'true';
export const AUTOACCEPT_MIN_SIMILARITY = parseFloat(
  process.env.LIBRARY_AUTOACCEPT_MIN_SIMILARITY ?? '0.8',
);
export const AUTOACCEPT_MIN_STATUS: 'validated' | 'proven' =
  process.env.LIBRARY_AUTOACCEPT_MIN_STATUS === 'proven' ? 'proven' : 'validated';
