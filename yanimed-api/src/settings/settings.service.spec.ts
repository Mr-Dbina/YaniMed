import { describe, expect, it, vi } from 'vitest';
import { SettingsService } from './settings.service.js';

function makePrisma() {
  return {
    userSettings: {
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => ({ userId: 'u1', language: 'auto', ...create })),
      findUnique: vi.fn(),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ userId: 'u1', language: 'auto', ...data })),
    },
  };
}

describe('SettingsService', () => {
  it('auto-creates defaults on first read', async () => {
    const prisma = makePrisma();
    const service = new SettingsService(prisma as never);
    const settings = await service.getOrCreate('u1');
    expect(prisma.userSettings.upsert).toHaveBeenCalledWith({
      where: { userId: 'u1' }, create: { userId: 'u1' }, update: {},
    });
    expect(settings.userId).toBe('u1');
  });

  it('partially updates only the supplied fields', async () => {
    const prisma = makePrisma();
    const service = new SettingsService(prisma as never);
    await service.update('u1', { language: 'fil', notifyTasks: false, notifyResponses: undefined });
    expect(prisma.userSettings.update).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { language: 'fil', notifyTasks: false },
    });
  });

  it('persists voice settings independently of the dictation flag', async () => {
    const prisma = makePrisma();
    const service = new SettingsService(prisma as never);
    await service.update('u1', {
      voiceId: 'juniper',
      voiceLanguage: 'fil',
      enableDictation: false,
    });
    expect(prisma.userSettings.update).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { voiceId: 'juniper', voiceLanguage: 'fil', enableDictation: false },
    });
  });
});
