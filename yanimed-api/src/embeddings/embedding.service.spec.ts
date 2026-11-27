import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmbeddingService, EMBEDDING_DIMENSIONS } from './embedding.service.js';
import { LeaseLostError } from '../document-processing/processing-job.types.js';

const originalFetch = global.fetch;

function makePrisma(chunks: Array<{ id: string; content: string; chunkIndex: number }>) {
  return {
    document: {
      findUnique: vi.fn().mockResolvedValue({ id: 'doc-1', chunks }),
      update: vi.fn().mockResolvedValue({}),
    },
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
}

describe('EmbeddingService', () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'test-key';
    global.fetch = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    global.fetch = originalFetch;
    delete process.env.GEMINI_API_KEY;
    vi.restoreAllMocks();
  });

  it('generates and persists a valid embedding', async () => {
    const prisma = makePrisma([{ id: 'chunk-1', content: 'medical text', chunkIndex: 0 }]);
    prisma.$queryRaw.mockResolvedValue([{ has_embedding: false, model: null }]);
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.25) } }),
    });
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    const result = await service.embedDocument('doc-1');
    expect(result.embeddedChunks).toBe(1);
    expect(prisma.$executeRaw).toHaveBeenCalled();
    const statuses = (prisma.document.update as ReturnType<typeof vi.fn>).mock.calls.map((c: any) => c[0]?.data?.status);
    expect(statuses).not.toContain('READY');
  });

  it('rejects invalid embedding dimensions', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ embedding: { values: [1, 2, 3] } }),
    });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    await expect(service.embedText('text')).rejects.toThrow(/dimensions/);
  });

  it('rejects non-finite embedding values', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(NaN) } }),
    });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    await expect(service.embedText('text')).rejects.toThrow(/non-finite/);
  });

  it('retries rate-limited requests', async () => {
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => 'rate limited',
        headers: { get: () => '0' },
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.5) } }),
      });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 2 });
    const vector = await service.embedText('text');
    expect(vector).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('stops on a per-day quota 429 without retrying', async () => {
    const perDayBody = JSON.stringify({
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'EmbedContentRequestsPerDayPerUserPerProjectPerModel-FreeTier' }],
          },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '58234s' },
        ],
      },
    });
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 429,
      text: async () => perDayBody,
      headers: { get: () => null },
    });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 5 });
    const warn = vi.spyOn((service as any).logger, 'warn').mockImplementation(() => {});

    await expect(service.embedText('text')).rejects.toMatchObject({
      code: 'EMBEDDING_QUOTA_EXHAUSTED',
      message: 'Gemini embedding daily quota exhausted.',
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('embedding.quota_exhausted');
    expect(String(warn.mock.calls[0][0])).toContain('"retryAfterSec":58234');
  });

  it('still retries a per-minute quota 429', async () => {
    const perMinuteBody = JSON.stringify({
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'EmbedContentRequestsPerMinutePerUserPerProjectPerModel-FreeTier' }],
          },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '45s' },
        ],
      },
    });
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => perMinuteBody,
        headers: { get: (name: string) => (name === 'Retry-After' ? '0' : null) },
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.5) } }),
      });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 2 });

    await expect(service.embedText('text')).resolves.toHaveLength(EMBEDDING_DIMENSIONS);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('still retries a 429 whose body is not JSON', async () => {
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => '{not json',
        headers: { get: (name: string) => (name === 'Retry-After' ? '0' : null) },
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.5) } }),
      });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 2 });

    await expect(service.embedText('text')).resolves.toHaveLength(EMBEDDING_DIMENSIONS);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('honours an HTTP-date Retry-After on 429', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    const retryAt = new Date(Date.now() + 2000).toUTCString();
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => 'rate limited',
        headers: { get: (name: string) => (name === 'Retry-After' ? retryAt : null) },
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.5) } }),
      });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 2 });
    const result = service.embedText('text');

    await vi.advanceTimersByTimeAsync(1999);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toHaveLength(EMBEDDING_DIMENSIONS);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('caps a numeric Retry-After at 60 seconds and still retries', async () => {
    vi.useFakeTimers();
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => 'rate limited',
        headers: { get: (name: string) => (name === 'Retry-After' ? '120' : null) },
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.5) } }),
      });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 2 });
    const result = service.embedText('text');

    await vi.advanceTimersByTimeAsync(59_999);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toHaveLength(EMBEDDING_DIMENSIONS);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('tags rate-limited failures after retries as EMBEDDING_TRANSIENT', async () => {
    vi.useFakeTimers();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 429,
      text: async () => 'rate limited',
    });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 2 });
    const result = expect(service.embedText('text')).rejects.toMatchObject({
      code: 'EMBEDDING_TRANSIENT',
      message: 'Gemini embedding request failed (429): rate limited',
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('tags request timeouts as EMBEDDING_TRANSIENT', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(
      Object.assign(new Error('The operation was aborted due to timeout'), {
        name: 'TimeoutError',
        code: 23,
      }),
    );
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    await expect(service.embedText('text')).rejects.toMatchObject({
      code: 'EMBEDDING_TRANSIENT',
    });
  });

  it('honours Retry-After on 429', async () => {
    vi.useFakeTimers();
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => 'rate limited',
        headers: { get: (name: string) => (name === 'Retry-After' ? '2' : null) },
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.5) } }),
      });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 2 });
    const result = service.embedText('text');

    await vi.advanceTimersByTimeAsync(1999);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toHaveLength(EMBEDDING_DIMENSIONS);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('writes embeddedChunks every 25 chunks', async () => {
    const chunks = Array.from({ length: 50 }, (_, index) => ({
      id: `chunk-${index}`,
      content: 'text',
      chunkIndex: index,
    }));
    const prisma = makePrisma(chunks);
    prisma.$queryRaw.mockResolvedValue([{ has_embedding: false, model: null }]);
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.1) } }),
    });
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });

    const result = await service.embedDocument('doc-1');

    expect(result.embeddedChunks).toBe(50);
    const progressWrites = (prisma.document.update as ReturnType<typeof vi.fn>).mock.calls
      .map((call: any) => call[0]?.data)
      .filter((data: any) => data?.embeddedChunks !== undefined && data?.status === undefined)
      .map((data: any) => data.embeddedChunks);
    expect(progressWrites).toEqual([25, 50]);
  });

  it('tags non-retryable HTTP failures as EMBEDDING_PERMANENT', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => 'bad request',
    });
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 2 });
    await expect(service.embedText('text')).rejects.toMatchObject({
      code: 'EMBEDDING_PERMANENT',
      message: 'Gemini embedding request failed (400): bad request',
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('tags fetch failures as EMBEDDING_TRANSIENT', async () => {
    vi.useFakeTimers();
    (global.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(new TypeError('fetch failed'));
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 2 });
    const result = expect(service.embedText('text')).rejects.toMatchObject({
      code: 'EMBEDDING_TRANSIENT',
      message: 'fetch failed',
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('tags a missing API key as EMBEDDING_PERMANENT', async () => {
    delete process.env.GEMINI_API_KEY;
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    await expect(service.embedText('text')).rejects.toMatchObject({
      code: 'EMBEDDING_PERMANENT',
      message: 'GEMINI_API_KEY is not configured.',
    });
  });

  it('rethrows the original coded chunk error from embedDocument', async () => {
    const prisma = makePrisma([{ id: 'chunk-1', content: 'text', chunkIndex: 0 }]);
    prisma.$queryRaw.mockResolvedValue([{ has_embedding: false, model: null }]);
    const original = Object.assign(new Error('Gemini embedding request failed (429): rate limited'), {
      code: 'EMBEDDING_TRANSIENT',
    });
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    vi.spyOn(service, 'embedText').mockRejectedValue(original);

    await expect(service.embedDocument('doc-1')).rejects.toBe(original);
    const updates = (prisma.document.update as ReturnType<typeof vi.fn>).mock.calls.map((call: any) => call[0]?.data);
    expect(updates).toContainEqual(expect.objectContaining({
      status: 'FAILED',
      errorMessage: 'Gemini embedding request failed (429): rate limited',
    }));
  });

  it('skips already valid embeddings', async () => {
    const prisma = makePrisma([
      { id: 'chunk-1', content: 'already', chunkIndex: 0 },
      { id: 'chunk-2', content: 'new', chunkIndex: 1 },
    ]);
    prisma.$queryRaw
      .mockResolvedValueOnce([{ has_embedding: true, model: 'gemini-embedding-001' }])
      .mockResolvedValueOnce([{ has_embedding: false, model: null }]);
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.1) } }),
    });
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    const result = await service.embedDocument('doc-1');
    expect(result.skippedChunks).toBe(1);
    expect(result.embeddedChunks).toBe(2);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('marks document FAILED and throws on persistence failure', async () => {
    const prisma = makePrisma([{ id: 'chunk-1', content: 'text', chunkIndex: 0 }]);
    prisma.$queryRaw.mockResolvedValue([{ has_embedding: false, model: null }]);
    prisma.$executeRaw.mockRejectedValue(new Error('db write failed'));
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.1) } }),
    });
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    await expect(service.embedDocument('doc-1')).rejects.toThrow(/db write failed/);
    const statuses = (prisma.document.update as ReturnType<typeof vi.fn>).mock.calls.map((c: any) => c[0]?.data?.status);
    expect(statuses).toContain('FAILED');
  });

  it('uses the job context to fence document writes', async () => {
    const prisma = makePrisma([{ id: 'chunk-1', content: 'text', chunkIndex: 0 }]);
    prisma.$queryRaw.mockResolvedValue([{ has_embedding: false, model: null }]);
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.1) } }),
    });
    const ctx = {
      jobId: 'job-1',
      documentId: 'doc-1',
      owner: 'owner-1',
      token: 1,
      lost: false,
      updateDocument: vi.fn().mockResolvedValue(undefined),
    };
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });

    await service.embedDocument('doc-1', ctx);

    expect(ctx.updateDocument).toHaveBeenCalledWith({ status: 'PROCESSING', errorMessage: null });
    expect(ctx.updateDocument).toHaveBeenCalledWith(expect.objectContaining({ embeddedChunks: 1 }));
    expect(prisma.document.update).not.toHaveBeenCalled();
  });

  it('stops embedding without writing FAILED when the lease is lost', async () => {
    const prisma = makePrisma([{ id: 'chunk-1', content: 'text', chunkIndex: 0 }]);
    prisma.$queryRaw.mockResolvedValue([{ has_embedding: false, model: null }]);
    const ctx = {
      jobId: 'job-1',
      documentId: 'doc-1',
      owner: 'owner-1',
      token: 1,
      lost: false,
      updateDocument: vi.fn().mockImplementation(async () => { ctx.lost = true; }),
    };
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });

    await expect(service.embedDocument('doc-1', ctx)).rejects.toBeInstanceOf(LeaseLostError);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(prisma.document.update).not.toHaveBeenCalled();
  });

  it('verifies embedding integrity', async () => {
    const prisma = makePrisma([]);
    prisma.$queryRaw.mockResolvedValue([
      { id: 'chunk-1', has_embedding: true, dims: EMBEDDING_DIMENSIONS, model: 'gemini-embedding-001' },
    ]);
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    const result = await service.verifyDocumentEmbeddings('doc-1');
    expect(result.isComplete).toBe(true);
    expect(result.missingChunks).toEqual([]);
  });

  it('withDocumentLock releases its in-process lock after overlapping calls', async () => {
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    const firstCall = (service as any).withDocumentLock('doc-1', async () => { await firstGate; return 'first'; });
    await Promise.resolve();
    const secondCall = (service as any).withDocumentLock('doc-1', async () => 'second');
    expect((service as any).locks.size).toBe(1);
    releaseFirst();
    await expect(firstCall).resolves.toBe('first');
    await expect(secondCall).resolves.toBe('second');
    expect((service as any).locks.size).toBe(0);
    await (service as any).withDocumentLock('doc-1', async () => 'third');
    expect((service as any).locks.size).toBe(0);
  });

  it('withDocumentLock releases its lock when work throws', async () => {
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    await expect((service as any).withDocumentLock('doc-1', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect((service as any).locks.size).toBe(0);
  });

  it('withDocumentLock serializes queued third call and cleans up lock', async () => {
    const service = new EmbeddingService(undefined as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    const order: string[] = [];
    const gates: Array<() => void> = [];
    const firstCall = (service as any).withDocumentLock('doc-1', async () => {
      const index = gates.length + 1;
      order.push(`start-${index}`);
      await new Promise<void>(resolve => { gates.push(resolve); });
      order.push(`end-${index}`);
      return `result-${index}`;
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    const secondCall = (service as any).withDocumentLock('doc-1', async () => {
      const index = gates.length + 1;
      order.push(`start-${index}`);
      await new Promise<void>(resolve => { gates.push(resolve); });
      order.push(`end-${index}`);
      return `result-${index}`;
    });
    const thirdCall = (service as any).withDocumentLock('doc-1', async () => {
      const index = gates.length + 1;
      order.push(`start-${index}`);
      await new Promise<void>(resolve => { gates.push(resolve); });
      order.push(`end-${index}`);
      return `result-${index}`;
    });
    expect(gates.length).toBe(1);
    gates[0]();
    await firstCall;
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(gates.length).toBe(2);
    expect(order.indexOf('start-2')).toBeGreaterThan(order.indexOf('end-1'));
    gates[1]();
    await secondCall;
    expect((service as any).locks.has('doc-1')).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    if (gates.length < 3) await new Promise(resolve => setTimeout(resolve, 0));
    gates[2]();
    await thirdCall;
    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2', 'start-3', 'end-3']);
    expect((service as any).locks.size).toBe(0);
  });

  it('logs first chunk failure with code and message', async () => {
    const chunks = Array.from({ length: 2 }, (_, index) => ({
      id: `chunk-${index}`,
      content: 'text',
      chunkIndex: index,
    }));
    const prisma = makePrisma(chunks);
    prisma.$queryRaw.mockResolvedValue([{ has_embedding: false, model: null }]);
    const error = Object.assign(new Error('Gemini embedding request failed (429): rate limited'), {
      code: 'EMBEDDING_TRANSIENT',
    });
    (global.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(error);
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    const errorSpy = vi.spyOn((service as any).logger, 'error').mockImplementation(() => {});

    await expect(service.embedDocument('doc-1')).rejects.toThrow('rate limited');

    expect(errorSpy).toHaveBeenCalled();
    const logCall = errorSpy.mock.calls.find((call: any) =>
      String(call[0]).includes('embedding.chunk_failed'),
    );
    expect(logCall).toBeDefined();
    expect(String(logCall![0])).toContain('chunkId');
    expect(String(logCall![0])).toContain('code');
    expect(String(logCall![0])).toContain('EMBEDDING_TRANSIENT');
    expect(String(logCall![0])).toContain('rate limited');
  });

  it('aborts immediately when first batch of 25 chunks all fail', async () => {
    const chunks = Array.from({ length: 30 }, (_, index) => ({
      id: `chunk-${index}`,
      content: 'text',
      chunkIndex: index,
    }));
    const prisma = makePrisma(chunks);
    prisma.$queryRaw.mockResolvedValue([{ has_embedding: false, model: null }]);
    const error = Object.assign(new Error('Gemini embedding request failed (429): rate limited'), {
      code: 'EMBEDDING_TRANSIENT',
    });
    (global.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(error);
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    const errorSpy = vi.spyOn((service as any).logger, 'error').mockImplementation(() => {});
    const logSpy = vi.spyOn((service as any).logger, 'log').mockImplementation(() => {});

    await expect(service.embedDocument('doc-1')).rejects.toThrow('rate limited');

    const abortLog = errorSpy.mock.calls.find((call: any) =>
      String(call[0]).includes('embedding.abort'),
    );
    expect(abortLog).toBeDefined();
    expect(String(abortLog![0])).toContain('first_batch_all_failed');
    expect(String(abortLog![0])).toContain('batchSize":25');

    const progressLogs = logSpy.mock.calls
      .filter((call: any) => String(call[0]).includes('embedding.progress'))
      .map((call: any) => JSON.parse(String(call[0]).replace('embedding.progress ', '')));
    expect(progressLogs.length).toBe(1);
    expect(progressLogs[0].done).toBe(25);
    expect(progressLogs[0].failures).toBe(25);

    expect(global.fetch).toHaveBeenCalledTimes(25);
  });

  it('does not abort when first batch has some successes', async () => {
    const chunks = Array.from({ length: 30 }, (_, index) => ({
      id: `chunk-${index}`,
      content: 'text',
      chunkIndex: index,
    }));
    const prisma = makePrisma(chunks);
    prisma.$queryRaw
      .mockResolvedValueOnce([{ has_embedding: false, model: null }])
      .mockResolvedValue([{ has_embedding: true, model: 'gemini-embedding-001' }]);
    let callCount = 0;
    (global.fetch as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      callCount++;
      if (callCount <= 25) {
        throw Object.assign(new Error('Gemini embedding request failed (429): rate limited'), {
          code: 'EMBEDDING_TRANSIENT',
        });
      }
      return {
        ok: true,
        json: async () => ({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.1) } }),
      };
    });
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });
    const errorSpy = vi.spyOn((service as any).logger, 'error').mockImplementation(() => {});

    await expect(service.embedDocument('doc-1')).rejects.toThrow('rate limited');

    const abortLog = errorSpy.mock.calls.find((call: any) =>
      String(call[0]).includes('embedding.abort'),
    );
    expect(abortLog).toBeUndefined();
  });

  it('verifyDocumentEmbeddings queries without uuid cast', async () => {
    const prisma = makePrisma([]);
    prisma.$queryRaw.mockResolvedValue([
      { id: 'chunk-1', has_embedding: true, dims: EMBEDDING_DIMENSIONS, model: 'gemini-embedding-001' },
    ]);
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });

    await service.verifyDocumentEmbeddings('doc-1');

    const queryCall = (prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0][0];
    const querySql = String(queryCall);
    expect(querySql).not.toContain('::uuid');
    expect(querySql).toContain('WHERE "documentId" = ');
  });

  it('hasValidEmbedding queries without uuid cast', async () => {
    const prisma = makePrisma([{ id: 'chunk-1', content: 'text', chunkIndex: 0 }]);
    prisma.$queryRaw.mockResolvedValue([{ has_embedding: true, model: 'gemini-embedding-001' }]);
    const service = new EmbeddingService(prisma as never, { requestsPerMinute: 100000, maxAttempts: 1 });

    await (service as any).hasValidEmbedding('chunk-1');

    const queryCall = (prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0][0];
    const querySql = String(queryCall);
    expect(querySql).not.toContain('::uuid');
    expect(querySql).toContain('WHERE "id" = ');
  });
});
