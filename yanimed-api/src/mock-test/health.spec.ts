import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { MockTestController } from './mock-test.controller.js';
import { MockTestGuard } from './mock-test.guard.js';
import { MockTestHealthService, STALL_THRESHOLD_MS } from './health.service.js';

const now = Date.now();

function database() {
  return {
    generationJob: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'job-stalled', state: 'RUNNING', heartbeatAt: new Date(now - 11 * 60_000),
          startedAt: new Date(now - 12 * 60_000), createdAt: new Date(now - 13 * 60_000) },
        { id: 'job-fresh', state: 'RUNNING', heartbeatAt: new Date(now - 60_000),
          startedAt: new Date(now - 120_000), createdAt: new Date(now - 180_000) },
      ]),
      aggregate: vi.fn().mockResolvedValue({ _sum: { aiCallCount: 120, acceptedCount: 40 } }),
      count: vi.fn().mockResolvedValue(2),
    },
    processingJob: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'job-old', documentId: 'doc-1', status: 'RUNNING', updatedAt: new Date(now - 25 * 60_000) },
        { id: 'job-new', documentId: 'doc-2', status: 'QUEUED', updatedAt: new Date(now - 2 * 60_000) },
      ]),
    },
    aiCallLog: {
      groupBy: vi.fn().mockImplementation(({ by }: { by: string[] }) => Promise.resolve(
        by[0] === 'outcome'
          ? [
              { outcome: 'SUCCESS', _count: { _all: 80 } },
              { outcome: 'INVALID_RESPONSE', _count: { _all: 10 } },
              { outcome: 'HTTP_ERROR', _count: { _all: 10 } },
            ]
          : [
              { errorCode: 'RATE_LIMITED', _count: { _all: 6 } },
              { errorCode: 'HTTP_ERROR', _count: { _all: 4 } },
            ],
      )),
    },
  };
}

describe('GET /mock-test/health (M7.4)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const module = await Test.createTestingModule({
      controllers: [MockTestController],
      providers: [
        MockTestHealthService,
        { provide: PrismaService, useValue: database() },
      ],
    })
      .overrideGuard(MockTestGuard).useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  it('reports stalled jobs, rejection rates, AI calls, provider errors and lag', async () => {
    const res = await request(app.getHttpServer()).get('/mock-test/health').expect(200);
    expect(res.body).toMatchObject({ ok: true, module: 'mock-test' });
    expect(res.body.thresholds.stalledAfterMinutes).toBe(STALL_THRESHOLD_MS / 60_000);
    expect(res.body.stalledJobs.generation.map((row: { jobId: string }) => row.jobId)).toEqual(['job-stalled']);
    expect(res.body.stalledJobs.documentProcessing.map((row: { jobId: string }) => row.jobId)).toEqual(['job-old']);
    expect(res.body.validation).toMatchObject({ rejectedCalls: 10, totalCalls: 100, rejectionRate: 0.1 });
    expect(res.body.ai).toMatchObject({
      totalCalls: 120, acceptedQuestions: 40, callsPerAcceptedQuestion: 3,
      rateLimitedCalls: 6, errorCalls: 4, errorRate: 0.1,
    });
    expect(res.body.processingLag.oldestGenerationMinutes).toBe(13);
    expect(res.body.processingLag.oldestDocumentProcessingMinutes).toBe(25);
  });

  it('uses zeroed rates when no AI calls exist', async () => {
    const service = new MockTestHealthService({
      generationJob: { findMany: vi.fn().mockResolvedValue([]), aggregate: vi.fn().mockResolvedValue({ _sum: {} }), count: vi.fn().mockResolvedValue(0) },
      processingJob: { findMany: vi.fn().mockResolvedValue([]) },
      aiCallLog: { groupBy: vi.fn().mockResolvedValue([]) },
    } as never);
    const report = await service.report(now);
    expect(report.ai.callsPerAcceptedQuestion).toBe(0);
    expect(report.validation.rejectionRate).toBe(0);
    expect(report.ai.errorRate).toBe(0);
    expect(report.processingLag.oldestGenerationMinutes).toBeNull();
  });
});
