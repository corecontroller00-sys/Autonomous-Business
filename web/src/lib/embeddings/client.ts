/**
 * Embeddings client (M4 library core).
 *
 * Providers: Voyage AI (default) or OpenAI, selected via EMBEDDING_PROVIDER.
 * Always requests 1024-dim vectors to match the pgvector column width.
 */

import { logApiCall } from '@/lib/audit/api-cost';

/** Thrown when the provider API key is missing so callers can degrade gracefully. */
export class EmbeddingsUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmbeddingsUnavailableError';
  }
}

export type EmbeddingKind = 'document' | 'query';

const MAX_BATCH_SIZE = 128;
const MAX_RETRIES = 2; // retries after the initial attempt
const RETRY_BASE_DELAY_MS = 300;

export const EMBEDDING_DIMENSIONS = 1024;

function provider(): 'voyage' | 'openai' {
  return process.env.EMBEDDING_PROVIDER === 'openai' ? 'openai' : 'voyage';
}

/** The model identifier rows are stamped with (used to detect stale embeddings). */
export function currentEmbeddingModel(): string {
  if (provider() === 'openai') return 'text-embedding-3-small';
  return process.env.EMBEDDING_MODEL ?? 'voyage-3.5-lite';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ProviderRequest {
  url: string;
  apiKey: string;
  body: Record<string, unknown>;
}

function buildRequest(texts: string[], kind: EmbeddingKind): ProviderRequest {
  if (provider() === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new EmbeddingsUnavailableError(
        'OPENAI_API_KEY is not set — embeddings are unavailable (EMBEDDING_PROVIDER=openai)',
      );
    }
    return {
      url: 'https://api.openai.com/v1/embeddings',
      apiKey,
      body: {
        model: 'text-embedding-3-small',
        input: texts,
        dimensions: EMBEDDING_DIMENSIONS,
      },
    };
  }

  const apiKey = process.env.VOYAGE_API_KEY;
  if (!apiKey) {
    throw new EmbeddingsUnavailableError(
      'VOYAGE_API_KEY is not set — embeddings are unavailable (EMBEDDING_PROVIDER=voyage)',
    );
  }
  return {
    url: 'https://api.voyageai.com/v1/embeddings',
    apiKey,
    body: {
      model: currentEmbeddingModel(),
      input: texts,
      input_type: kind,
      output_dimension: EMBEDDING_DIMENSIONS,
    },
  };
}

interface EmbeddingsApiResponse {
  data: { index: number; embedding: number[] }[];
  usage?: { total_tokens?: number };
}

async function embedBatch(texts: string[], kind: EmbeddingKind): Promise<number[][]> {
  const { url, apiKey, body } = buildRequest(texts, kind);
  const startedAt = Date.now();

  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      await sleep(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1));
    }

    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      // Network error — retryable
      lastError = err instanceof Error ? err : new Error(String(err));
      continue;
    }

    if (res.status === 429 || res.status >= 500) {
      lastError = new Error(
        `Embeddings API ${provider()} returned ${res.status} (attempt ${attempt + 1}/${MAX_RETRIES + 1})`,
      );
      continue;
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const error = new Error(
        `Embeddings API ${provider()} returned ${res.status}: ${detail.slice(0, 500)}`,
      );
      await logUsage(null, Date.now() - startedAt, false, error.message);
      throw error;
    }

    const json = (await res.json()) as EmbeddingsApiResponse;
    const sorted = [...json.data].sort((a, b) => a.index - b.index);
    await logUsage(json.usage?.total_tokens ?? null, Date.now() - startedAt, true);
    return sorted.map((d) => d.embedding);
  }

  const error =
    lastError ?? new Error(`Embeddings API ${provider()} failed after retries`);
  await logUsage(null, Date.now() - startedAt, false, error.message);
  throw error;
}

async function logUsage(
  tokens: number | null,
  durationMs: number,
  success: boolean,
  errorMessage?: string,
): Promise<void> {
  try {
    await logApiCall({
      stage: 'analyze',
      serviceName: provider(),
      operation: 'embed',
      modelVersion: currentEmbeddingModel(),
      apiUnits: tokens ?? undefined,
      apiUnitType: tokens != null ? 'tokens' : undefined,
      requestDurationMs: durationMs,
      success,
      errorMessage,
    });
  } catch (err) {
    console.error('Failed to log embeddings API call:', err);
  }
}

/**
 * Embed texts, preserving order. Batches into chunks of ≤128; retries
 * 429/5xx responses twice with exponential backoff. Throws
 * EmbeddingsUnavailableError when the provider API key is missing.
 */
export async function embed(
  texts: string[],
  kind: EmbeddingKind,
): Promise<number[][]> {
  if (texts.length === 0) return [];

  // Fail fast (before any network calls) when no key is configured.
  buildRequest(texts.slice(0, 1), kind);

  const results: number[][] = [];
  for (let i = 0; i < texts.length; i += MAX_BATCH_SIZE) {
    const batch = texts.slice(i, i + MAX_BATCH_SIZE);
    const embeddings = await embedBatch(batch, kind);
    results.push(...embeddings);
  }
  return results;
}
