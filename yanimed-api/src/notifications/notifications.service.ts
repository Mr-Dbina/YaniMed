import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type NotificationEvent } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { UserSettings } from '@prisma/client';

export type NotificationCategory = 'RESPONSES' | 'TASKS' | 'USAGE';

export interface NotificationInput {
  category: NotificationCategory;
  eventType: string;
  title: string;
  message: string;
  href?: string;
  dedupeKey: string;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function enabled(settings: UserSettings, category: NotificationCategory): boolean {
  if (category === 'RESPONSES') return settings.notifyResponses;
  if (category === 'TASKS') return settings.notifyTasks;
  return settings.notifyUsage;
}

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  /**
   * Preference-gated, idempotent insert. A disabled category or a repeated
   * dedupeKey produces no row and no delivery.
   */
  async emit(userId: string, input: NotificationInput): Promise<NotificationEvent | null> {
    const preferences = await this.settings.getOrCreate(userId);
    if (!enabled(preferences, input.category)) return null;

    try {
      return await this.prisma.notificationEvent.upsert({
        where: { dedupeKey: input.dedupeKey },
        create: {
          userId,
          category: input.category,
          eventType: input.eventType,
          title: input.title,
          message: input.message,
          ...(input.href === undefined ? {} : { href: input.href }),
          dedupeKey: input.dedupeKey,
        },
        update: {},
      });
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  async emitForDocument(documentId: string, input: NotificationInput): Promise<NotificationEvent | null> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: { subject: { select: { userId: true } } },
    });
    if (!document) return null;
    return this.emit(document.subject.userId, input);
  }

  async emitForGenerationJob(jobId: string, input: NotificationInput): Promise<NotificationEvent | null> {
    const job = await this.prisma.generationJob.findUnique({
      where: { id: jobId },
      select: { subject: { select: { userId: true } } },
    });
    if (!job) return null;
    return this.emit(job.subject.userId, input);
  }

  async list(userId: string, limit = 50): Promise<{ notifications: NotificationEvent[]; unreadCount: number }> {
    const [notifications, unreadCount] = await Promise.all([
      this.prisma.notificationEvent.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: Math.min(Math.max(limit, 1), 100),
      }),
      this.prisma.notificationEvent.count({ where: { userId, readAt: null } }),
    ]);
    return { notifications, unreadCount };
  }

  async markRead(userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.notificationEvent.updateMany({
      where: { id, userId },
      data: { readAt: new Date() },
    });
    return result.count > 0;
  }

  async markAllRead(userId: string): Promise<number> {
    const result = await this.prisma.notificationEvent.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return result.count;
  }
}
