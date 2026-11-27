import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { NotificationsService } from './notifications.service.js';

const DEFAULTS = {
  userId: 'u1',
  language: 'auto',
  notifyResponses: true,
  notifyTasks: true,
  notifyUsage: true,
  enableMemory: true,
  referenceRecordHistory: true,
  yanimedVoice: true,
  librarySearch: true,
  connectorSearch: false,
  customInstructions: null,
  memoryNotes: null,
  updatedAt: new Date(),
};

function makeDeps(settings = DEFAULTS) {
  const prisma = {
    notificationEvent: {
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => create),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    document: { findUnique: vi.fn().mockResolvedValue({ subject: { userId: 'u1' } }) },
    generationJob: { findUnique: vi.fn().mockResolvedValue({ subject: { userId: 'u1' } }) },
  };
  const settingsService = { getOrCreate: vi.fn().mockResolvedValue(settings) };
  return { prisma, settingsService, service: new NotificationsService(prisma as never, settingsService as never) };
}

const INPUT = {
  category: 'RESPONSES' as const,
  eventType: 'CHAT_COMPLETED',
  title: 'Your research is ready.',
  message: 'Your research is ready.',
  href: '/subjects/s1',
  dedupeKey: 'response:chat:s1:1:completed',
};

describe('NotificationsService', () => {
  it('skips inserts when the category toggle is disabled', async () => {
    const { prisma, service } = makeDeps({ ...DEFAULTS, notifyResponses: false });
    await expect(service.emit('u1', INPUT)).resolves.toBeNull();
    expect(prisma.notificationEvent.upsert).not.toHaveBeenCalled();
  });

  it('inserts enabled events and deduplicates on dedupeKey', async () => {
    const { prisma, service } = makeDeps();
    await service.emit('u1', INPUT);
    expect(prisma.notificationEvent.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.notificationEvent.upsert.mock.calls[0][0]).toMatchObject({
      where: { dedupeKey: INPUT.dedupeKey },
      create: { userId: 'u1', category: 'RESPONSES', dedupeKey: INPUT.dedupeKey },
      update: {},
    });
  });

  it('treats a concurrent unique violation as a no-op', async () => {
    const { prisma, service } = makeDeps();
    prisma.notificationEvent.upsert.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' }),
    );
    await expect(service.emit('u1', INPUT)).resolves.toBeNull();
  });

  it('returns an unread count and marks notifications read', async () => {
    const { prisma, service } = makeDeps();
    prisma.notificationEvent.count.mockResolvedValueOnce(3);
    const result = await service.list('u1');
    expect(result.unreadCount).toBe(3);
    await service.markRead('u1', 'event-1');
    expect(prisma.notificationEvent.updateMany).toHaveBeenCalledWith({
      where: { id: 'event-1', userId: 'u1' },
      data: { readAt: expect.any(Date) },
    });
  });

  it('resolves the owner of a document or generation job before emitting', async () => {
    const { service, prisma } = makeDeps();
    await service.emitForDocument('doc-1', INPUT);
    await service.emitForGenerationJob('job-1', INPUT);
    expect(prisma.document.findUnique).toHaveBeenCalledWith({
      where: { id: 'doc-1' }, select: { subject: { select: { userId: true } } },
    });
    expect(prisma.generationJob.findUnique).toHaveBeenCalledWith({
      where: { id: 'job-1' }, select: { subject: { select: { userId: true } } },
    });
  });
});
