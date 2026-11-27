import { describe, expect, it, vi } from 'vitest';
import { StorageOverviewService } from './storage-overview.service.js';

function makeDeps(documents: unknown[] = []) {
  const prisma = {
    document: {
      findMany: vi.fn().mockResolvedValue(documents),
      findUnique: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      count: vi.fn().mockResolvedValue(0),
    },
    uploadAttempt: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    generationJobDocument: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    pdfObject: {
      findUnique: vi.fn().mockResolvedValue({ id: 'pdf-1', r2Key: 'pdfs/one.pdf' }),
      delete: vi.fn().mockResolvedValue({}),
    },
  };
  const storage = { isAvailable: vi.fn().mockReturnValue(true), deleteObject: vi.fn().mockResolvedValue(undefined) };
  return { prisma, storage, service: new StorageOverviewService(prisma as never, storage as never) };
}

const DOCUMENTS = [
  {
    id: 'doc-1', title: 'Anatomy.pdf', subjectId: 's1', fileSize: 1024,
    status: 'READY', createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-02'),
    subject: { name: 'Anatomy' },
  },
  {
    id: 'doc-2', title: 'Pediatrics.pdf', subjectId: 's2', fileSize: 2048,
    status: 'FAILED', createdAt: new Date('2026-01-03'), updatedAt: new Date('2026-01-04'),
    subject: { name: 'Pediatrics' },
  },
];

describe('StorageOverviewService', () => {
  it('reports bytes, limit and mapped file metadata for the authenticated user', async () => {
    const { service, prisma } = makeDeps(DOCUMENTS);
    const result = await service.overview('u1');
    expect(prisma.document.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { subject: { userId: 'u1', status: 'ACTIVE' } },
    }));
    expect(result).toMatchObject({ usedBytes: 3072, limitBytes: 512 * 1024 * 1024, remainingBytes: 512 * 1024 * 1024 - 3072 });
    expect(result.files[0]).toMatchObject({ name: 'Anatomy.pdf', subjectName: 'Anatomy', sizeBytes: 1024 });
  });

  it('deletes only owned documents and removes an unreferenced R2 blob', async () => {
    const { service, prisma, storage } = makeDeps([]);
    prisma.document.findMany.mockImplementation(({ where }: { where: { id?: { in: string[] } } }) =>
      Promise.resolve(where.id ? [{ id: 'doc-1', pdfObjectId: 'pdf-1' }] : []),
    );
    const result = await service.deleteDocuments('u1', ['doc-1', 'not-owned']);
    expect(prisma.document.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['doc-1', 'not-owned'] }, subject: { userId: 'u1' } },
      select: { id: true, pdfObjectId: true },
    });
    expect(prisma.document.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['doc-1'] } } });
    expect(storage.deleteObject).toHaveBeenCalledWith('pdfs/one.pdf');
    expect(result.files).toEqual([]);
  });

  it('keeps a blob that is still referenced by another document', async () => {
    const { service, prisma, storage } = makeDeps([]);
    prisma.document.findMany.mockImplementation(({ where }: { where: { id?: { in: string[] } } }) =>
      Promise.resolve(where.id ? [{ id: 'doc-1', pdfObjectId: 'pdf-1' }] : []),
    );
    prisma.document.count.mockResolvedValue(2);
    await service.deleteDocuments('u1', ['doc-1']);
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });
});
