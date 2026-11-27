import { describe, expect, it, vi } from 'vitest';
import { MISSING_OBJECT_ERROR, StorageReconciler } from './storage-reconciler.service.js';

const now = new Date('2026-11-28T00:00:00Z');

function harness() {
  const storage = {
    listObjects: vi.fn().mockResolvedValue([
      { key: 'pdfs/keep.pdf', size: 10, lastModified: new Date('2026-11-20T00:00:00Z') },
      { key: 'subject/initial/orphan-old.pdf', size: 20, lastModified: new Date('2026-11-26T22:00:00Z') },
      { key: 'subject/initial/orphan-new.pdf', size: 30, lastModified: new Date('2026-11-27T23:00:00Z') },
    ]),
    deleteObject: vi.fn().mockResolvedValue(undefined),
  };
  const prisma = {
    pdfObject: { findMany: vi.fn().mockResolvedValue([{ r2Key: 'pdfs/keep.pdf' }]) },
    document: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'doc-keep', subjectId: 's1', fileUrl: 'pdfs/keep.pdf', status: 'READY' },
        { id: 'doc-missing', subjectId: 's2', fileUrl: 'pdfs/gone.pdf', status: 'READY' },
        { id: 'doc-already-failed', subjectId: 's3', fileUrl: 'pdfs/also-gone.pdf', status: 'FAILED' },
      ]),
      update: vi.fn().mockResolvedValue({}),
    },
    uploadAttempt: { findMany: vi.fn().mockResolvedValue([{ objectKey: 'subject/initial/active.pdf', status: 'PENDING' }]) },
    processingJob: { create: vi.fn().mockResolvedValue({}) },
  };
  const reconciler = new StorageReconciler(prisma as never, storage as never);
  return { reconciler, storage, prisma };
}

describe('R2/DB storage reconciler (M7.2)', () => {
  it('defaults to a report-only dry run and never mutates R2 or the database', async () => {
    const h = harness();
    const report = await h.reconciler.reconcile({ now });

    expect(report.dryRun).toBe(true);
    expect(report.scannedR2Objects).toBe(3);
    expect(report.orphanKeys.map(row => row.key)).toEqual(['subject/initial/orphan-old.pdf']);
    expect(report.missingObjectDocuments.map(row => row.documentId)).toEqual(['doc-missing']);
    expect(report.deletedKeys).toEqual([]);
    expect(report.failedDocuments).toEqual([]);
    expect(h.storage.deleteObject).not.toHaveBeenCalled();
    expect(h.prisma.document.update).not.toHaveBeenCalled();
    expect(h.prisma.processingJob.create).not.toHaveBeenCalled();
  });

  it('respects a custom orphan age threshold', async () => {
    const h = harness();
    const report = await h.reconciler.reconcile({ now, olderThanMs: 30 * 60 * 1000 });
    expect(report.orphanKeys.map(row => row.key)).toEqual([
      'subject/initial/orphan-old.pdf',
      'subject/initial/orphan-new.pdf',
    ]);
  });

  it('--apply marks missing-object documents FAILED with MISSING_OBJECT but keeps orphan objects', async () => {
    const h = harness();
    const report = await h.reconciler.reconcile({ now, dryRun: false });

    expect(report.failedDocuments).toEqual(['doc-missing']);
    expect(h.prisma.document.update).toHaveBeenCalledWith({
      where: { id: 'doc-missing' },
      data: { status: 'FAILED', errorMessage: MISSING_OBJECT_ERROR },
    });
    expect(h.prisma.processingJob.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ errorCode: MISSING_OBJECT_ERROR, status: 'FAILED' }),
    }));
    expect(h.storage.deleteObject).not.toHaveBeenCalled();
  });

  it('--delete-orphans removes only reported objects older than 24h', async () => {
    const h = harness();
    const report = await h.reconciler.reconcile({ now, dryRun: false, deleteOrphans: true });

    expect(report.deletedKeys).toEqual(['subject/initial/orphan-old.pdf']);
    expect(h.storage.deleteObject).toHaveBeenCalledTimes(1);
    expect(h.storage.deleteObject).toHaveBeenCalledWith('subject/initial/orphan-old.pdf');
  });

  it('reported keys are safe to print: no credential fields are present', async () => {
    const h = harness();
    const report = await h.reconciler.reconcile({ now });
    expect(JSON.stringify(report)).not.toMatch(/secret|accessKey|token|password/i);
  });
});
