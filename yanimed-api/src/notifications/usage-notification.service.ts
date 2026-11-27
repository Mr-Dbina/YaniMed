import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { manilaDayStart } from '../mock-test/generation/ai/ai-call-log.repository.js';
import { NotificationsService } from './notifications.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function readLimit(): number {
  const raw = process.env.AI_DAILY_USAGE_LIMIT?.trim();
  const parsed = raw ? Number(raw) : 200;
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 200;
}

/** Emits threshold notifications from the real AiCallLog window counts. */
@Injectable()
export class UsageNotificationService {
  private readonly limit = readLimit();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async check(userId: string): Promise<void> {
    try {
      const windowStart = manilaDayStart().getTime();
      const windowKey = new Date(windowStart).toISOString().slice(0, 10);
      const count = await this.prisma.aiCallLog.count({
        where: { createdAt: { gte: new Date(windowStart) } },
      });
      const ratio = count / this.limit;

      if (ratio >= 1) {
        await this.emit(userId, windowKey, 'limit', "You've reached your AI usage limit.");
        return;
      }
      if (ratio >= 0.8) {
        await this.emit(userId, windowKey, 'near-limit', "You're approaching your usage limit.");
        return;
      }
      if (count === 0) {
        const previous = await this.prisma.aiCallLog.count({
          where: {
            createdAt: { gte: new Date(windowStart - DAY_MS), lt: new Date(windowStart) },
          },
        });
        if (previous > 0) {
          await this.emit(userId, windowKey, 'reset', 'Your AI usage limit has reset.');
        }
      }
    } catch {
      // Usage notifications must never break the AI request that triggered them.
    }
  }

  private emit(userId: string, windowKey: string, threshold: string, message: string): Promise<unknown> {
    return this.notifications.emit(userId, {
      category: 'USAGE',
      eventType: `USAGE_${threshold.toUpperCase()}`,
      title: threshold === 'reset' ? 'Usage limit reset' : 'AI usage',
      message,
      dedupeKey: `usage:${userId}:${windowKey}:${threshold}`,
    });
  }
}
