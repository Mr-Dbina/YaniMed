import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from './storage.service.js';

export const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;
export const MISSING_OBJECT_ERROR = 'MISSING_OBJECT';

export interface ReconcileOptions {
  /** Defaults to true. Only `dryRun: false` may change R2 or the database. */
  dryRun?: boolean;
  /** Deleting orphan R2 objects requires an explicit opt-in on top of --apply. */
  deleteOrphans?: boolean;
  olderThanMs?: number;
  now?: Date;
}

export interface ReconcileReport {
  generatedAt: string;
  dryRun: boolean;
  scannedR2Objects: number;
  referencedKeys: number;
  orphanKeys: Array<{ key: string; size: number; lastModified: string }>;
  missingObjectDocuments: Array<{ documentId: string; subjectId: string; fileUrl: string }>;
  deletedKeys: string[];
  failedDocuments: string[];
}

/**
 * Reports R2 objects with no DB row and DB documents whose R2 object is gone.
 * Nothing is mutated unless dryRun is explicitly false; R2 deletion needs a
 * second flag so a routine reconciliation sweep can never remove data.
 */
@Injectable()
export class StorageReconciler {
  private readonly logger = new Logger(StorageReconciler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async reconcile(options: ReconcileOptions = {}): Promise<ReconcileReport> {
    const dryRun = options.dryRun !== false;
    const now = options.now ? new Date(options.now) : new Date();
    const cutoff = now.getTime() - (options.olderThanMs ?? ORPHAN_AGE_MS);

    const [objects, pdfObjects, documents, attempts] = await Promise.all([
      this.storage.listObjects(),
      this.prisma.pdfObject.findMany({ select: { r2Key: true } }),
      this.prisma.document.findMany({ select: { id: true, subjectId: true, fileUrl: true, status: true } }),
      this.prisma.uploadAttempt.findMany({ select: { objectKey: true, status: true } }),
    ]);

    const referenced = new Set<string>([
      ...pdfObjects.map(row => row.r2Key),
      ...documents.map(row => row.fileUrl),
      ...attempts.map(row => row.objectKey),
    ]);
    const present = new Set(objects.map(row => row.key));

    const orphanKeys = objects
      .filter(row => !referenced.has(row.key) && row.lastModified.getTime() <= cutoff)
      .map(row => ({ key: row.key, size: row.size, lastModified: row.lastModified.toISOString() }));

    const missingObjectDocuments = documents
      .filter(row => row.status !== 'FAILED' && !present.has(row.fileUrl))
      .map(row => ({ documentId: row.id, subjectId: row.subjectId, fileUrl: row.fileUrl }));

    const report: ReconcileReport = {
      generatedAt: now.toISOString(),
      dryRun,
      scannedR2Objects: objects.length,
      referencedKeys: referenced.size,
      orphanKeys,
      missingObjectDocuments,
      deletedKeys: [],
      failedDocuments: [],
    };
    this.logger.log(
      `storage reconciliation dryRun=${dryRun} scanned=${objects.length} ` +
      `orphans=${orphanKeys.length} missingObjects=${missingObjectDocuments.length}`,
    );

    if (!dryRun) {
      for (const doc of missingObjectDocuments) {
        await this.prisma.document.update({
          where: { id: doc.documentId },
          data: { status: 'FAILED', errorMessage: MISSING_OBJECT_ERROR },
        });
        await this.prisma.processingJob.create({ data: {
          documentId: doc.documentId,
          status: 'FAILED',
          errorCode: MISSING_OBJECT_ERROR,
          errorMessage: MISSING_OBJECT_ERROR,
        } });
        report.failedDocuments.push(doc.documentId);
      }
      if (options.deleteOrphans === true) {
        for (const orphan of orphanKeys) {
          await this.storage.deleteObject(orphan.key);
          report.deletedKeys.push(orphan.key);
        }
      }
    }

    return report;
  }
}
