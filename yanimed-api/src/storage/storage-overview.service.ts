import { Inject, Injectable } from '@nestjs/common';
import type { DocumentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from './storage.service.js';

export interface StorageFile {
  id: string;
  name: string;
  subjectId: string;
  subjectName: string;
  sizeBytes: number;
  status: DocumentStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface StorageOverview {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  files: StorageFile[];
}

function readLimitBytes(): number {
  const raw = process.env.STORAGE_LIMIT_MB?.trim();
  const parsed = raw ? Number(raw) : 512;
  return (Number.isFinite(parsed) && parsed > 0 ? parsed : 512) * 1024 * 1024;
}

@Injectable()
export class StorageOverviewService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(StorageService) private readonly storage: StorageService,
  ) {}

  overview(userId: string): Promise<StorageOverview> {
    return this.prisma.document.findMany({
      where: { subject: { userId, status: 'ACTIVE' } },
      select: {
        id: true,
        title: true,
        subjectId: true,
        fileSize: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        subject: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    }).then(documents => {
      const limitBytes = readLimitBytes();
      const usedBytes = documents.reduce((sum, document) => sum + document.fileSize, 0);
      return {
        usedBytes,
        limitBytes,
        remainingBytes: Math.max(0, limitBytes - usedBytes),
        files: documents.map(document => ({
          id: document.id,
          name: document.title,
          subjectId: document.subjectId,
          subjectName: document.subject.name,
          sizeBytes: document.fileSize,
          status: document.status,
          createdAt: document.createdAt,
          updatedAt: document.updatedAt,
        })),
      };
    });
  }

  /** Deletes only rows the caller owns, then removes unreferenced R2 blobs. */
  async deleteDocuments(userId: string, documentIds: string[]): Promise<StorageOverview> {
    const ids = [...new Set(documentIds.filter(id => typeof id === 'string' && id.length > 0))];
    if (ids.length === 0) return this.overview(userId);

    const owned = await this.prisma.document.findMany({
      where: { id: { in: ids }, subject: { userId } },
      select: { id: true, pdfObjectId: true },
    });
    const ownedIds = owned.map(document => document.id);
    const pdfObjectIds = [...new Set(
      owned.map(document => document.pdfObjectId).filter((id): id is string => id !== null),
    )];
    if (ownedIds.length === 0) return this.overview(userId);

    await this.prisma.uploadAttempt.updateMany({
      where: { documentId: { in: ownedIds } },
      data: { documentId: null },
    });
    await this.prisma.generationJobDocument.deleteMany({
      where: { documentId: { in: ownedIds } },
    });
    await this.prisma.document.deleteMany({ where: { id: { in: ownedIds } } });

    for (const pdfObjectId of pdfObjectIds) {
      const remaining = await this.prisma.document.count({ where: { pdfObjectId } });
      if (remaining > 0) continue;
      const object = await this.prisma.pdfObject.findUnique({ where: { id: pdfObjectId } });
      if (!object) continue;
      if (this.storage.isAvailable()) {
        try {
          await this.storage.deleteObject(object.r2Key);
        } catch {
          // A stale blob is harmless; the DB row is removed below.
        }
      }
      await this.prisma.pdfObject.delete({ where: { id: pdfObjectId } }).catch(() => undefined);
    }

    return this.overview(userId);
  }
}
