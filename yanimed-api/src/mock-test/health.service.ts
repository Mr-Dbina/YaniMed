import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export const STALL_THRESHOLD_MS = 10 * 60_000;
export const HEALTH_WINDOW_MS = 24 * 60 * 60 * 1000;

const ACTIVE_GENERATION_STATES = ['QUEUED', 'RUNNING', 'STALLED', 'CANCELLING'] as const;
const ACTIVE_PROCESSING_STATES = ['QUEUED', 'RUNNING', 'RETRY_WAIT'] as const;

function minutesBetween(later: number, earlier: Date | null): number | null {
  if (!earlier) return null;
  return Math.max(0, Math.round((later - earlier.getTime()) / 60_000));
}

function countBy(outcomes: Array<{ outcome: string; _count: { _all: number } }>, key: string): number {
  return outcomes.find(row => row.outcome === key)?._count._all ?? 0;
}

function sumErrors(rows: Array<{ errorCode: string | null; _count: { _all: number } }>, rateLimits: Set<string>): {
  rateLimited: number;
  errors: number;
} {
  let rateLimited = 0;
  let errors = 0;
  for (const row of rows) {
    if (!row.errorCode) continue;
    if (rateLimits.has(row.errorCode)) rateLimited += row._count._all;
    else errors += row._count._all;
  }
  return { rateLimited, errors };
}

export interface HealthReport {
  ok: boolean;
  module: 'mock-test';
  generatedAt: string;
  windowHours: number;
  thresholds: { stalledAfterMinutes: number };
  stalledJobs: {
    generation: Array<{ jobId: string; state: string; ageMinutes: number | null }>;
    documentProcessing: Array<{ jobId: string; documentId: string; status: string; ageMinutes: number | null }>;
  };
  validation: {
    rejectedCalls: number;
    totalCalls: number;
    rejectionRate: number;
    validationExhaustedJobs: number;
  };
  ai: {
    totalCalls: number;
    acceptedQuestions: number;
    callsPerAcceptedQuestion: number;
    rateLimitedCalls: number;
    errorCalls: number;
    errorRate: number;
  };
  processingLag: {
    oldestGenerationMinutes: number | null;
    oldestDocumentProcessingMinutes: number | null;
  };
}

@Injectable()
export class MockTestHealthService {
  private readonly logger = new Logger(MockTestHealthService.name);

  constructor(private readonly prisma: PrismaService) {}

  async report(now: number = Date.now()): Promise<HealthReport> {
    const since = new Date(now - HEALTH_WINDOW_MS);
    const cutoff = new Date(now - STALL_THRESHOLD_MS);

    const [generationJobs, processingJobs, outcomes, errorCodes, totals, exhausted] = await Promise.all([
      this.prisma.generationJob.findMany({
        where: { state: { in: [...ACTIVE_GENERATION_STATES] } },
        select: { id: true, state: true, heartbeatAt: true, startedAt: true, createdAt: true },
      }),
      this.prisma.processingJob.findMany({
        where: { status: { in: [...ACTIVE_PROCESSING_STATES] } },
        select: { id: true, documentId: true, status: true, updatedAt: true },
      }),
      this.prisma.aiCallLog.groupBy({
        by: ['outcome'], where: { createdAt: { gte: since } }, _count: { _all: true },
      }),
      this.prisma.aiCallLog.groupBy({
        by: ['errorCode'], where: { createdAt: { gte: since }, errorCode: { not: null } }, _count: { _all: true },
      }),
      this.prisma.generationJob.aggregate({
        where: { createdAt: { gte: since } },
        _sum: { aiCallCount: true, acceptedCount: true },
      }),
      this.prisma.generationJob.count({
        where: { createdAt: { gte: since }, failureReason: 'VALIDATION_EXHAUSTED' },
      }),
    ]);

    const stalledGeneration = generationJobs
      .filter(job => {
        const last = job.heartbeatAt ?? job.startedAt ?? job.createdAt;
        return last.getTime() <= cutoff.getTime();
      })
      .map(job => ({
        jobId: job.id,
        state: job.state,
        ageMinutes: minutesBetween(now, job.heartbeatAt ?? job.startedAt ?? job.createdAt),
      }));

    const stalledProcessing = processingJobs
      .filter(job => job.updatedAt.getTime() <= cutoff.getTime())
      .map(job => ({
        jobId: job.id,
        documentId: job.documentId,
        status: job.status,
        ageMinutes: minutesBetween(now, job.updatedAt),
      }));

    const totalCalls = outcomes.reduce((sum, row) => sum + row._count._all, 0);
    const rejectedCalls = countBy(outcomes, 'INVALID_RESPONSE') + countBy(outcomes, 'VALIDATION_FAILED');
    const { rateLimited, errors } = sumErrors(errorCodes, new Set(['RATE_LIMITED', 'HTTP_429', '429']));
    const acceptedQuestions = totals._sum.acceptedCount ?? 0;
    const aiCalls = totals._sum.aiCallCount ?? 0;
    const errorsAndLimits = rateLimited + errors;

    const oldestGeneration = generationJobs
      .map(job => job.createdAt.getTime())
      .sort((a, b) => a - b)[0];
    const oldestProcessing = processingJobs
      .map(job => job.updatedAt.getTime())
      .sort((a, b) => a - b)[0];

    const report: HealthReport = {
      ok: true,
      module: 'mock-test',
      generatedAt: new Date(now).toISOString(),
      windowHours: HEALTH_WINDOW_MS / (60 * 60 * 1000),
      thresholds: { stalledAfterMinutes: STALL_THRESHOLD_MS / 60_000 },
      stalledJobs: { generation: stalledGeneration, documentProcessing: stalledProcessing },
      validation: {
        rejectedCalls,
        totalCalls,
        rejectionRate: totalCalls ? rejectedCalls / totalCalls : 0,
        validationExhaustedJobs: exhausted,
      },
      ai: {
        totalCalls: aiCalls,
        acceptedQuestions,
        callsPerAcceptedQuestion: acceptedQuestions ? aiCalls / acceptedQuestions : 0,
        rateLimitedCalls: rateLimited,
        errorCalls: errors,
        errorRate: totalCalls ? errorsAndLimits / totalCalls : 0,
      },
      processingLag: {
        oldestGenerationMinutes: oldestGeneration === undefined ? null : minutesBetween(now, new Date(oldestGeneration)),
        oldestDocumentProcessingMinutes: oldestProcessing === undefined ? null : minutesBetween(now, new Date(oldestProcessing)),
      },
    };

    this.logger.log('mocktest.health ' + JSON.stringify({
      generatedAt: report.generatedAt,
      stalledGeneration: stalledGeneration.length,
      stalledDocumentProcessing: stalledProcessing.length,
      rejectionRate: report.validation.rejectionRate,
      callsPerAcceptedQuestion: report.ai.callsPerAcceptedQuestion,
      errorRate: report.ai.errorRate,
    }));
    return report;
  }
}
