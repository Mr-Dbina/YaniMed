import { ForbiddenException } from '@nestjs/common';
import type { UserSettings } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { SubjectChatService } from '../chat/subject-chat.service.js';
import { VoiceController } from '../voice/voice.controller.js';
import { registerVoiceGate } from './voice-gate.js';

const BASE_SETTINGS: UserSettings = {
  userId: 'u1',
  language: 'auto',
  notifyResponses: true,
  notifyTasks: true,
  notifyUsage: true,
  enableMemory: true,
  customInstructions: null,
  referenceRecordHistory: true,
  yanimedVoice: true,
  librarySearch: true,
  connectorSearch: false,
  memoryNotes: null,
  voiceId: 'breeze',
  voiceLanguage: 'auto',
  enableDictation: true,
  updatedAt: new Date(),
};

function makeChat(settings = BASE_SETTINGS) {
  const tx = {
    chat: { create: vi.fn().mockResolvedValue({ id: 'chat-1', subjectId: 's1' }) },
    message: { create: vi.fn().mockResolvedValue({ id: 'msg-1' }) },
    messageCitation: { create: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    subject: { findUnique: vi.fn().mockResolvedValue({ id: 's1', status: 'ACTIVE' }) },
    chat: { findUnique: vi.fn() },
    message: {
      create: vi.fn(),
      findMany: vi.fn().mockResolvedValue([
        { role: 'USER', content: 'prior question about anatomy' },
      ]),
    },
    messageCitation: { create: vi.fn() },
    $transaction: vi.fn(async (work: (t: typeof tx) => Promise<unknown>) => work(tx)),
    $queryRaw: vi.fn().mockResolvedValue([{ exists: true }]),
    _tx: tx,
  };
  const retrieval = {
    retrieve: vi.fn().mockResolvedValue({
      hasReadyDocuments: true,
      matches: [{
        chunkId: 'chunk-1', documentId: 'doc-1', documentTitle: 'doc.pdf',
        pageNumber: 1, content: 'passage', extractionMethod: 'TEXT',
      }],
    }),
  };
  const omniroute = {
    complete: vi.fn().mockResolvedValue({ content: 'Answer [S1].', model: 'm' }),
    getRequestedModel: () => 'primary',
  };
  const settingsService = {
    find: vi.fn().mockResolvedValue(settings),
    update: vi.fn().mockResolvedValue(settings),
  };
  const service = new SubjectChatService(
    prisma as never, omniroute as never, retrieval as never,
    undefined, undefined, settingsService as never,
  );
  return { service, prisma, retrieval, omniroute, settingsService };
}

describe('Personalization gating in subject chat', () => {
  it('skips PDF retrieval entirely when library search is disabled', async () => {
    const { service, retrieval } = makeChat({ ...BASE_SETTINGS, librarySearch: false });
    const result = await service.answer({ userId: 'u1', subjectId: 's1', prompt: 'question' });
    expect(retrieval.retrieve).not.toHaveBeenCalled();
    expect(result.grounding).toBe('insufficient_evidence');
    expect(result.answer).toContain('Library search is disabled');
  });

  it('injects memory notes and custom instructions, and stores learned preferences', async () => {
    const { service, omniroute, settingsService } = makeChat({
      ...BASE_SETTINGS,
      memoryNotes: 'Prefers short bullet answers.',
      customInstructions: 'Answer in Filipino.',
    });
    await service.answer({ userId: 'u1', subjectId: 's1', prompt: 'I prefer concise answers.' });
    const systemPrompt = omniroute.complete.mock.calls[0][1] as string;
    expect(systemPrompt).toContain('Prefers short bullet answers.');
    expect(systemPrompt).toContain('Answer in Filipino.');
    expect(settingsService.update).toHaveBeenCalledWith('u1', expect.objectContaining({
      memoryNotes: expect.stringContaining('concise answers'),
    }));
  });

  it('omits prior transcript retrieval when reference history is disabled', async () => {
    const { service, prisma } = makeChat({ ...BASE_SETTINGS, referenceRecordHistory: false });
    await service.answer({ userId: 'u1', subjectId: 's1', prompt: 'question' });
    expect(prisma.message.findMany).not.toHaveBeenCalled();
  });

  it('never claims an external connector search when none are configured', async () => {
    const { service, omniroute } = makeChat({ ...BASE_SETTINGS, connectorSearch: true });
    await service.answer({ userId: 'u1', subjectId: 's1', prompt: 'question' });
    expect(omniroute.complete.mock.calls[0][1]).toContain('Never claim you searched external apps.');
  });
});

describe('Voice gating', () => {
  it('rejects synthesize and transcribe when yanimedVoice is false', async () => {
    registerVoiceGate(async () => false);
    try {
      const voice = { synthesize: vi.fn(), transcribe: vi.fn() };
      const controller = new VoiceController(voice as never);
      await expect(controller.synthesize({ id: 'u1' } as never, { text: 'hello' } as never)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(controller.transcribe({ id: 'u1' } as never, {} as never)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'VOICE_DISABLED' }),
      });
      expect(voice.synthesize).not.toHaveBeenCalled();
      expect(voice.transcribe).not.toHaveBeenCalled();
    } finally {
      registerVoiceGate(async () => true);
    }
  });
});
