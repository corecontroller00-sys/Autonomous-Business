import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Avoid real DB writes from usage logging in unit tests
vi.mock('@/lib/audit/api-cost', () => ({
  logApiCall: vi.fn().mockResolvedValue(undefined),
}));

import { embed, EmbeddingsUnavailableError, currentEmbeddingModel } from '../client';

function mockEmbeddingsResponse(inputCount: number, offset = 0) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      data: Array.from({ length: inputCount }, (_, i) => ({
        index: i,
        embedding: [offset + i, 0, 0],
      })),
      usage: { total_tokens: inputCount * 10 },
    }),
  } as Response;
}

describe('embeddings client', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('EMBEDDING_PROVIDER', 'voyage');
    vi.stubEnv('VOYAGE_API_KEY', 'test-key');
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('throws EmbeddingsUnavailableError when the API key is missing', async () => {
    vi.stubEnv('VOYAGE_API_KEY', '');
    await expect(embed(['hello'], 'document')).rejects.toBeInstanceOf(
      EmbeddingsUnavailableError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns [] without calling the API for empty input', async () => {
    const result = await embed([], 'document');
    expect(result).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends a single voyage request with correct body for small input', async () => {
    fetchMock.mockResolvedValueOnce(mockEmbeddingsResponse(2));

    const result = await embed(['a', 'b'], 'query');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.voyageai.com/v1/embeddings');
    expect(init.headers.Authorization).toBe('Bearer test-key');
    const body = JSON.parse(init.body);
    expect(body.model).toBe(currentEmbeddingModel());
    expect(body.input).toEqual(['a', 'b']);
    expect(body.input_type).toBe('query');
    expect(body.output_dimension).toBe(1024);
    expect(result).toEqual([[0, 0, 0], [1, 0, 0]]);
  });

  it('splits input into batches of at most 128, preserving order', async () => {
    const texts = Array.from({ length: 130 }, (_, i) => `text-${i}`);
    fetchMock
      .mockResolvedValueOnce(mockEmbeddingsResponse(128, 0))
      .mockResolvedValueOnce(mockEmbeddingsResponse(2, 128));

    const result = await embed(texts, 'document');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(firstBody.input).toHaveLength(128);
    expect(secondBody.input).toHaveLength(2);
    expect(secondBody.input[0]).toBe('text-128');

    expect(result).toHaveLength(130);
    expect(result[0][0]).toBe(0);
    expect(result[127][0]).toBe(127);
    expect(result[128][0]).toBe(128);
    expect(result[129][0]).toBe(129);
  });

  it('retries on 429 and succeeds on the next attempt', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 429 } as Response)
      .mockResolvedValueOnce(mockEmbeddingsResponse(1));

    const result = await embed(['x'], 'document');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual([[0, 0, 0]]);
  });

  it('retries on 5xx and gives up after two retries', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 } as Response);

    await expect(embed(['x'], 'document')).rejects.toThrow(/500/);
    expect(fetchMock).toHaveBeenCalledTimes(3); // initial + 2 retries
  });

  it('does not retry a non-retryable 4xx error', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => 'bad request',
    } as Response);

    await expect(embed(['x'], 'document')).rejects.toThrow(/400/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses the openai endpoint when EMBEDDING_PROVIDER=openai', async () => {
    vi.stubEnv('EMBEDDING_PROVIDER', 'openai');
    vi.stubEnv('OPENAI_API_KEY', 'oa-key');
    fetchMock.mockResolvedValueOnce(mockEmbeddingsResponse(1));

    await embed(['x'], 'document');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/embeddings');
    const body = JSON.parse(init.body);
    expect(body.model).toBe('text-embedding-3-small');
    expect(body.dimensions).toBe(1024);
    expect(body.input_type).toBeUndefined();
  });
});
