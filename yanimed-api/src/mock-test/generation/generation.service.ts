import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { MockTestError } from '../exam.errors.js';
import {
  type ActiveGenerationJobResponse,
  type CancelGenerationJobResponse,
  type CreateGenerationJobResponse,
  type GenerationJobSummary,
  type GenerationProgressDto,
  toGenerationProgressDto,
} from './generation.dto.js';
import { GenerationError } from './generation.errors.js';
import { GenerationJobRepository } from './generation-job.repository.js';
import {
  TERMINAL_GENERATION_JOB_STATES,
  type GenerationJobState,
} from './generation-job.types.js';
import { resolveDefaultUserId } from '../../auth/legacy-user.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { UsageNotificationService } from '../../notifications/usage-notification.service.js';

const ACTIVE_STATES = { notIn: [...TERMINAL_GENERATION_JOB_STATES] };

function toSummary(job: {
  id: string;
  state: GenerationJobState;
  acceptedCount: number;
  requestedCount: number;
}): GenerationJobSummary {
  return {
    jobId: job.id,
    state: job.state,
    acceptedCount: job.acceptedCount,
    requestedCount: job.requestedCount,
  };
}

/** Job commands for the Mock Test screen. Every read is scoped by id. */
@Injectable()
export class GenerationService {
  private readonly logger = new Logger(GenerationService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(GenerationJobRepository)
    private readonly repository: GenerationJobRepository,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly usage?: UsageNotificationService,
  ) {}

  /** Real state transitions only; dedupe keys stop progress polls from repeating. */
  private async syncNotifications(
    jobId: string,
    state: GenerationJobState,
    userId: string,
  ): Promise<void> {
    if (!this.notifications) return;
    const taskMessages: Partial<Record<GenerationJobState, string>> = {
      QUEUED: 'Your task has been created.',
      RUNNING: 'Your task is now processing.',
      COMPLETED: 'Your task has been completed.',
      FAILED: 'Your task failed.',
      CANCELLED: 'Your task was cancelled.',
    };
    const taskMessage = taskMessages[state];
    if (taskMessage) {
      await this.notifications.emitForGenerationJob(jobId, {
        category: 'TASKS',
        eventType: `GENERATION_${state}`,
        title: 'Task update',
        message: taskMessage,
        href: '/mock-test',
        dedupeKey: `task:generation:${jobId}:${state.toLowerCase()}`,
      }).catch(() => undefined);
    }
    const responseMessages: Partial<Record<GenerationJobState, string>> = {
      COMPLETED: 'Your AI response is ready.',
      FAILED: 'Your request could not be completed.',
      CANCELLED: 'Your request was cancelled.',
    };
    const responseMessage = responseMessages[state];
    if (responseMessage) {
      await this.notifications.emit(userId, {
        category: 'RESPONSES',
        eventType: `GENERATION_${state}`,
        title: responseMessage,
        message: responseMessage,
        href: '/mock-test',
        dedupeKey: `response:generation:${jobId}:${state.toLowerCase()}`,
      }).catch(() => undefined);
    }
  }

  /**
   * Snapshots the subject's READY documents. The one-active-job unique rule
   * makes a second create GENERATION_IN_PROGRESS; a repeated idempotencyKey
   * returns the first job instead. When the latest job failed for a resumable
   * reason it is requeued instead, so written questions and the plan survive.
   */
  async createJob(
    subjectId: string,
    idempotencyKey?: string,
    userId: string = resolveDefaultUserId(),
  ): Promise<CreateGenerationJobResponse> {
    const subject = await this.prisma.subject.findUnique({
      where: { id: subjectId, userId },
      select: { id: true, status: true },
    });
    if (!subject || subject.status === 'DELETING') throw new MockTestError('SUBJECT_NOT_FOUND');

    const documents = await this.prisma.document.findMany({
      where: { subjectId, status: 'READY' },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    if (documents.length === 0) {
      throw new GenerationError('NO_READY_DOCUMENTS');
    }

    const resumed = await this.repository.resumeLatestFailedJob(subjectId);
    if (resumed !== null) {
      if (resumed.resumed) {
        this.logger.log(
          `generation.job.resumed ${JSON.stringify({
            jobId: resumed.job.id,
            acceptedCount: resumed.job.acceptedCount,
            previousReason: resumed.previousFailureReason,
            recoveryCount: resumed.job.recoveryCount,
          })}`,
        );
      }
      void this.syncNotifications(resumed.job.id, resumed.job.state, userId);
      await this.usage?.check(userId);
      return {
        jobId: resumed.job.id,
        state: resumed.job.state,
        requestedCount: resumed.job.requestedCount,
        acceptedCount: resumed.job.acceptedCount,
      };
    }

    const { job } = await this.repository.createJob({
      subjectId,
      documentIds: documents.map((document) => document.id),
      ...(idempotencyKey === undefined || idempotencyKey === ''
        ? {}
        : { idempotencyKey }),
    });

    void this.syncNotifications(job.id, 'QUEUED', userId);
    await this.usage?.check(userId);

    return {
      jobId: job.id,
      state: job.state,
      requestedCount: job.requestedCount,
      acceptedCount: job.acceptedCount,
    };
  }

  /** The newest unfinished job of the subject, or null. */
  async getActiveJob(subjectId: string, userId: string = resolveDefaultUserId()): Promise<ActiveGenerationJobResponse> {
    const subject = await this.prisma.subject.findUnique({
      where: { id: subjectId, userId },
      select: { id: true },
    });
    if (!subject) throw new MockTestError('SUBJECT_NOT_FOUND');

    const job = await this.prisma.generationJob.findFirst({
      where: { subjectId, state: ACTIVE_STATES },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        state: true,
        acceptedCount: true,
        requestedCount: true,
      },
    });
    return { job: job ? toSummary(job) : null };
  }

  async getProgress(jobId: string, userId: string = resolveDefaultUserId()): Promise<GenerationProgressDto> {
    const job = await this.prisma.generationJob.findUnique({
      where: { id: jobId },
      select: {
        id: true,
        subjectId: true,
        state: true,
        requestedCount: true,
        acceptedCount: true,
        aiCallCount: true,
        recoveryCount: true,
        failureReason: true,
        planJson: true,
        startedAt: true,
        heartbeatAt: true,
        finishedAt: true,
        subject: { select: { userId: true } },
        documents: {
          orderBy: { documentId: 'asc' },
          select: { document: { select: { id: true, title: true } } },
        },
      },
    });
    if (!job || job.subject.userId !== userId) throw new GenerationError('GENERATION_NOT_FOUND', { jobId });

    const state = job.state as GenerationJobState;
    void this.syncNotifications(jobId, state, userId);
    return toGenerationProgressDto({ ...job, state });
  }

  /**
   * Only QUEUED, RUNNING and STALLED jobs may start cancelling. A QUEUED job
   * finishes at once; a running job returns CANCELLING until its worker stops.
   */
  async cancelJob(jobId: string, userId: string = resolveDefaultUserId()): Promise<CancelGenerationJobResponse> {
    const job = await this.prisma.generationJob.findUnique({
      where: { id: jobId },
      select: { subject: { select: { userId: true } } },
    });
    if (!job || job.subject.userId !== userId) throw new GenerationError('GENERATION_NOT_FOUND', { jobId });
    
    const cancelledJob = await this.repository.requestCancel(jobId);
    if (cancelledJob.state !== 'CANCELLING' && cancelledJob.state !== 'CANCELLED') {
      throw new GenerationError('GENERATION_NOT_CANCELLABLE', { jobId });
    }
    void this.syncNotifications(jobId, cancelledJob.state as GenerationJobState, userId);
    return { jobId, state: cancelledJob.state };
  }
}
