import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  ServiceUnavailableException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
type MulterFile = { originalname: string; mimetype: string; size: number; buffer: Buffer };
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { StorageService } from '../storage/storage.service.js';
import { validatePdfUpload } from '../storage/storage.service.js';
import { Optional } from '@nestjs/common';
import { PdfObjectService } from '../pdf-objects/pdf-object.service.js';
import { createHash } from 'node:crypto';
import { DocumentProcessingService } from '../document-processing/document-processing.service.js';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

const MAX_UPLOAD_BYTES = 256 * 1024 * 1024;

function isDocumentSubjectPdfUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return false;
  const target = error.meta?.target;
  const text = Array.isArray(target) ? target.join(',') : typeof target === 'string' ? target : '';
  return text.includes('Document_subjectId_pdfObjectId_key')
    || (text.includes('subjectId') && text.includes('pdfObjectId'));
}

@ApiTags('Documents')
@Controller('documents')
export class DocumentController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    private readonly pdfObjects: PdfObjectService,
    private readonly storage: StorageService,
    @Optional() private readonly processing?: DocumentProcessingService,
  ) {}

  @Post('upload')
  @HttpCode(201)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 2, parts: 3 },
    fileFilter: (_req, file, cb) => cb(null, file.mimetype === 'application/pdf'),
  }))
  async upload(
    @CurrentUser() user: { id: string },
    @Body('subjectId') subjectId: string,
    @Body('duplicateAction') duplicateAction: string | undefined,
    @UploadedFile() file: MulterFile | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const subject = await this.prisma.subject.findUnique({ where: { id: subjectId, userId: user.id } });
    if (!subject || subject.status !== 'ACTIVE') throw new BadRequestException('Subject does not exist.');
    const { buffer, originalname } = validatePdfUpload(file as never);
    const sha256 = createHash('sha256').update(buffer).digest('hex');

    const duplicate = await this.pdfObjects.findDuplicate(sha256, subject.id, user.id);
    if (duplicate?.scope === 'same_subject') {
      if (!duplicateAction) {
        throw new ConflictException({
          code: 'DUPLICATE_PDF', scope: duplicate.scope,
          existingDocumentId: duplicate.existingDocumentId,
          existingSubjectId: duplicate.existingSubjectId,
          existingFilename: duplicate.existingFilename,
          allowedActions: ['keep_existing'],
        });
      }
      if (duplicateAction !== 'keep_existing') {
        throw new BadRequestException('duplicateAction is not valid for this upload.');
      }
      const existing = await this.prisma.document.findUniqueOrThrow({
        where: { id: duplicate.existingDocumentId },
        select: { id: true, title: true, subjectId: true, status: true, fileUrl: true },
      });
      res.status(200);
      return {
        documentId: existing.id,
        filename: existing.title,
        subjectId: existing.subjectId,
        status: existing.status,
        storageKey: existing.fileUrl,
      };
    }
    if (duplicate) {
      if (!duplicateAction) {
        throw new ConflictException({
          code: 'DUPLICATE_PDF', scope: duplicate.scope,
          existingDocumentId: duplicate.existingDocumentId,
          existingSubjectId: duplicate.existingSubjectId,
          existingFilename: duplicate.existingFilename,
          allowedActions: ['keep_existing', 'replace_existing'],
        });
      }
      if (!['keep_existing', 'replace_existing'].includes(duplicateAction)) {
        throw new BadRequestException('duplicateAction is not valid for this upload.');
      }
    }

    const pdfObject = await this.pdfObjects.ensureFromBuffer(buffer, sha256, buffer.length);

    const title = duplicate && duplicateAction === 'keep_existing'
      ? duplicate.existingFilename
      : originalname;

    let document: { id: string };
    try {
      document = await this.prisma.document.create({
        data: {
          subjectId: subject.id,
          title,
          fileUrl: pdfObject.r2Key,
          fileSize: buffer.length,
          status: 'QUEUED',
          processedPages: 0,
          embeddedChunks: 0,
          ocrPages: 0,
          pdfObjectId: pdfObject.id,
        },
      });
    } catch (error) {
      if (isDocumentSubjectPdfUniqueViolation(error)) {
        const existing = await this.prisma.document.findFirst({
          where: { subjectId: subject.id, pdfObjectId: pdfObject.id },
          orderBy: { createdAt: 'asc' },
          select: { id: true, subjectId: true, title: true },
        });
        if (existing) {
          throw new ConflictException({
            code: 'DUPLICATE_PDF', scope: 'same_subject',
            existingDocumentId: existing.id,
            existingSubjectId: existing.subjectId,
            existingFilename: existing.title,
            allowedActions: ['keep_existing'],
          });
        }
      }
      throw error;
    }

    this.processing?.schedule(document.id);
    const finalDocument = await this.prisma.document.findUniqueOrThrow({ where: { id: document.id } });
    return {
      documentId: finalDocument.id,
      filename: finalDocument.title,
      subjectId: subject.id,
      status: finalDocument.status,
      storageKey: finalDocument.fileUrl,
    };
  }

  @Get(':documentId/file')
  @ApiOperation({ summary: 'Download the original PDF file for a document' })
  async file(
    @CurrentUser() user: { id: string },
    @Param('documentId', new ParseUUIDPipe()) id: string,
    @Res() res: Response,
  ) {
    const document = await this.prisma.document.findUnique({
      where: { id },
      select: { fileUrl: true, subject: { select: { status: true, userId: true } } },
    });
    if (!document || document.subject.status === 'DELETING' || document.subject.userId !== user.id) {
      throw new NotFoundException('Document not found.');
    }
    let body: Buffer;
    try {
      body = await this.storage.getObject(document.fileUrl);
    } catch (error) {
      if (isStorageNotFoundError(error)) {
        throw new NotFoundException('Document file not found.');
      }
      throw new ServiceUnavailableException('Document storage unavailable.');
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(body);
  }
}

function isStorageNotFoundError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'NoSuchKey') return true;
  const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
  return status === 404;
}
