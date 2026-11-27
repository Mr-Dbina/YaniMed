import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { ExamService } from './exam.service.js';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SUBJECT_ID = '11111111-1111-4111-8111-111111111111';
const ATTEMPT_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ATTEMPT_2 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

interface SqlArg {
  strings: readonly string[];
  values: unknown[];
}

function sqlText(call: unknown[]): string {
  const arg = call[0] as SqlArg;
  return Array.from(arg.strings ?? (call[0] as string[])).join('?');
}

function sqlValues(call: unknown[]): unknown[] {
  const arg = call[0] as SqlArg;
  return arg.values ?? call.slice(1);
}

describe('ExamService.getRecentAttempts', () => {
  const prisma = { $queryRaw: vi.fn() };
  let service: ExamService;

  beforeEach(async () => {
    vi.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [ExamService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(ExamService);
  });

  const rows = [
    {
      attemptId: ATTEMPT_1,
      subjectId: SUBJECT_ID,
      subjectName: 'Pediatrics',
      score: 38,
      total: 50,
      percentage: '76',
      completedAt: new Date('2026-11-28T08:30:00.000Z'),
    },
    {
      attemptId: ATTEMPT_2,
      subjectId: SUBJECT_ID,
      subjectName: 'Pediatrics',
      score: 40,
      total: 50,
      percentage: '80',
      completedAt: new Date('2026-11-27T08:30:00.000Z'),
    },
  ];

  it('maps raw rows to the response DTO shape', async () => {
    prisma.$queryRaw.mockResolvedValueOnce(rows);

    const result = await service.getRecentAttempts(USER_ID);

    expect(result).toEqual([
      {
        attemptId: ATTEMPT_1,
        subjectId: SUBJECT_ID,
        subjectName: 'Pediatrics',
        score: 38,
        total: 50,
        percentage: 76,
        completedAt: new Date('2026-11-28T08:30:00.000Z'),
      },
      {
        attemptId: ATTEMPT_2,
        subjectId: SUBJECT_ID,
        subjectName: 'Pediatrics',
        score: 40,
        total: 50,
        percentage: 80,
        completedAt: new Date('2026-11-27T08:30:00.000Z'),
      },
    ]);
    expect(typeof result[0].percentage).toBe('number');
    expect(result[0].completedAt).toBeInstanceOf(Date);
  });

  it('returns [] when the user has no completed attempts', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([]);

    await expect(service.getRecentAttempts(USER_ID)).resolves.toEqual([]);
  });

  it('casts the userId parameter to uuid so it matches Subject.userId', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([]);

    await service.getRecentAttempts(USER_ID);

    const call = prisma.$queryRaw.mock.calls[0];
    expect(sqlText(call)).toContain('s."userId" = ?::uuid');
    expect(sqlValues(call)).toContain(USER_ID);
  });

  it('keeps the raw-query order (newest first) and defaults the limit to 10', async () => {
    prisma.$queryRaw.mockResolvedValueOnce(rows);

    const result = await service.getRecentAttempts(USER_ID);

    expect(result.map((row) => row.attemptId)).toEqual([ATTEMPT_1, ATTEMPT_2]);
    expect(sqlValues(prisma.$queryRaw.mock.calls[0])).toContain(10);
  });

  it.each([50, 0, -1, Number.NaN])(
    'clamps limit %s to at most 10',
    async (limit) => {
      prisma.$queryRaw.mockResolvedValueOnce([]);

      await service.getRecentAttempts(USER_ID, limit);

      const values = sqlValues(prisma.$queryRaw.mock.calls[0]);
      expect(values[values.length - 1]).toBe(10);
    },
  );

  it('propagates database errors instead of hiding them as []', async () => {
    prisma.$queryRaw.mockRejectedValueOnce(new Error('db down'));

    await expect(service.getRecentAttempts(USER_ID)).rejects.toThrow('db down');
  });
});
