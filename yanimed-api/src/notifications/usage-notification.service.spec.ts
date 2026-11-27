import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UsageNotificationService } from './usage-notification.service.js';

function makeDeps(count: number, previousCount: number) {
  const prisma = {
    aiCallLog: {
      count: vi.fn()
        .mockResolvedValueOnce(count)
        .mockResolvedValueOnce(previousCount),
    },
  };
  const notifications = { emit: vi.fn().mockResolvedValue({}) };
  return {
    prisma,
    notifications,
    service: new UsageNotificationService(prisma as never, notifications as never),
  };
}

describe('UsageNotificationService', () => {
  beforeEach(() => {
    vi.stubEnv('AI_DAILY_USAGE_LIMIT', '200');
  });

  it('emits the 80% warning once per window', async () => {
    const { service, notifications } = makeDeps(160, 0);
    await service.check('u1');
    expect(notifications.emit).toHaveBeenCalledTimes(1);
    expect(notifications.emit.mock.calls[0][1]).toMatchObject({
      category: 'USAGE',
      message: "You're approaching your usage limit.",
    });
    expect(notifications.emit.mock.calls[0][1].dedupeKey).toContain('near-limit');
  });

  it('emits the 100% limit message', async () => {
    const { service, notifications } = makeDeps(210, 0);
    await service.check('u1');
    expect(notifications.emit).toHaveBeenCalledTimes(1);
    expect(notifications.emit.mock.calls[0][1].message).toBe("You've reached your AI usage limit.");
  });

  it('emits a reset only when the previous window had usage', async () => {
    const reset = makeDeps(0, 120);
    await reset.service.check('u1');
    expect(reset.notifications.emit.mock.calls[0][1].message).toBe('Your AI usage limit has reset.');

    const fresh = makeDeps(0, 0);
    await fresh.service.check('u1');
    expect(fresh.notifications.emit).not.toHaveBeenCalled();
  });
});
