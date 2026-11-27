import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { PdfObjectService } from '../pdf-objects/pdf-object.service.js';
import { StorageService } from '../storage/storage.service.js';
import { DocumentController } from './documents.controller.js';
import request from 'supertest';

function file(name = 'new.pdf') {
  return {
    originalname: name,
    mimetype: 'application/pdf',
    size: Buffer.from('%PDF-1.4').length,
    buffer: Buffer.from('%PDF-1.4'),
  };
}

function response() {
  return { status: vi.fn() };
}

function uniqueError(target: string | string[]) {
  return new Prisma.PrismaClientKnownRequestError('duplicate', {
    code: 'P2002',
    clientVersion: Prisma.prismaVersion.client,
    meta: { target },
  });
}

function prismaMock() {
  return {
    subject: { findUnique: vi.fn().mockResolvedValue({ id: 'subject-1', status: 'ACTIVE', userId: 'user-1' }) },
    document: {
      findUnique: vi.fn(),
      create: vi.fn().mockImplementation(async ({ data }: any) => ({ id: 'doc-new', ...data })),
      findUniqueOrThrow: vi.fn().mockResolvedValue({
        id: 'doc-existing',
        subjectId: 'subject-1',
        title: 'existing.pdf',
        fileUrl: 'pdfs/existing.pdf',
        status: 'READY',
      }),
      findFirst: vi.fn().mockResolvedValue({ id: 'doc-existing', subjectId: 'subject-1', title: 'existing.pdf' }),
      update: vi.fn().mockImplementation(async ({ data }: any) => ({ id: 'doc-new', ...data })),
    },
  };
}

function pdfObjectsMock(duplicate: unknown) {
  return {
    findDuplicate: vi.fn().mockResolvedValue(duplicate),
    ensureFromBuffer: vi.fn().mockResolvedValue({ id: 'po-1', r2Key: 'pdfs/hash.pdf' }),
  };
}

function storageMock() {
  return {
    getObject: vi.fn().mockResolvedValue(Buffer.from('%PDF-1.4')),
  };
}

async function makeController(
  prisma: ReturnType<typeof prismaMock>,
  pdfObjects: ReturnType<typeof pdfObjectsMock>,
  storage: ReturnType<typeof storageMock> = storageMock(),
) {
  const module = await Test.createTestingModule({
    controllers: [DocumentController],
    providers: [
      { provide: PrismaService, useValue: prisma },
      { provide: PdfObjectService, useValue: pdfObjects },
      { provide: StorageService, useValue: storage },
    ],
  }).compile();
  return module.get(DocumentController);
}

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as any;
  }
  throw new Error('Expected promise to reject');
}

const sameSubjectDuplicate = {
  scope: 'same_subject',
  existingDocumentId: 'doc-existing',
  existingSubjectId: 'subject-1',
  existingFilename: 'existing.pdf',
  pdfObject: { id: 'po-1', r2Key: 'pdfs/hash.pdf' },
};

const otherSubjectDuplicate = {
  scope: 'other_subject',
  existingDocumentId: 'doc-existing',
  existingSubjectId: 'subject-2',
  existingFilename: 'existing.pdf',
  pdfObject: { id: 'po-1', r2Key: 'pdfs/hash.pdf' },
};

const removedSameSubjectAction = ['upload', 'anyway'].join('_');

describe('document upload contract', () => {
  it('requires a subject and validates the PDF before storage', async () => {
    const prisma = prismaMock();
    prisma.subject.findUnique.mockResolvedValue(null);
    const pdfObjects = pdfObjectsMock(null);
    const controller = await makeController(prisma, pdfObjects);
    await expect(controller.upload({ id: 'user-1' }, 'missing', undefined, undefined as never, response() as never)).rejects.toThrow('Subject does not exist.');
    expect(pdfObjects.ensureFromBuffer).not.toHaveBeenCalled();
    expect(prisma.document.create).not.toHaveBeenCalled();
  });

  it('rejects invalid PDF content before R2 upload', async () => {
    const prisma = prismaMock();
    const pdfObjects = pdfObjectsMock(null);
    const controller = await makeController(prisma, pdfObjects);
    const invalid = { originalname: 'bad.pdf', mimetype: 'application/pdf', size: Buffer.from('not pdf').length, buffer: Buffer.from('not pdf') };
    await expect(controller.upload({ id: 'user-1' }, 'subject-1', undefined, invalid as never, response() as never)).rejects.toThrow('File signature does not match a PDF.');
    expect(pdfObjects.ensureFromBuffer).not.toHaveBeenCalled();
    expect(prisma.document.create).not.toHaveBeenCalled();
  });

  it('always uses ensureFromBuffer and persists its r2Key', async () => {
    const prisma = prismaMock();
    prisma.document.findUniqueOrThrow.mockResolvedValue({
      id: 'doc-new',
      subjectId: 'subject-1',
      title: 'new.pdf',
      fileUrl: 'pdfs/hash.pdf',
      status: 'QUEUED',
    });
    const pdfObjects = pdfObjectsMock(null);
    const controller = await makeController(prisma, pdfObjects);
    const result = await controller.upload({ id: 'user-1' }, 'subject-1', undefined, file() as never, response() as never);
    expect(pdfObjects.findDuplicate).toHaveBeenCalledWith(expect.any(String), 'subject-1', 'user-1');
    expect(pdfObjects.ensureFromBuffer).toHaveBeenCalledTimes(1);
    expect(prisma.document.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        fileUrl: 'pdfs/hash.pdf',
        pdfObjectId: 'po-1',
      }),
    });
    expect(prisma.document.update).not.toHaveBeenCalled();
    expect(result.storageKey).toBe('pdfs/hash.pdf');
  });

  it('does not create a fallback Document when ensureFromBuffer returns undefined', async () => {
    const prisma = prismaMock();
    const pdfObjects = pdfObjectsMock(null);
    pdfObjects.ensureFromBuffer.mockResolvedValue(undefined);
    const controller = await makeController(prisma, pdfObjects);
    await expect(controller.upload({ id: 'user-1' }, 'subject-1', undefined, file() as never, response() as never)).rejects.toThrow();
    expect(prisma.document.create).not.toHaveBeenCalled();
    expect(prisma.document.update).not.toHaveBeenCalled();
  });

  it('requires PdfObjectService to construct the controller', async () => {
    await expect(Test.createTestingModule({
      controllers: [DocumentController],
      providers: [{ provide: PrismaService, useValue: prismaMock() }],
    }).compile()).rejects.toThrow();
  });

  describe('duplicate PDF actions', () => {
    it('returns 409 with only keep_existing for a same-Subject duplicate when duplicateAction is missing', async () => {
      const prisma = prismaMock();
      const pdfObjects = pdfObjectsMock(sameSubjectDuplicate);
      const controller = await makeController(prisma, pdfObjects);
      const error = await rejection(controller.upload({ id: 'user-1' }, 'subject-1', undefined, file() as never, response() as never));
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toEqual({
        code: 'DUPLICATE_PDF',
        scope: 'same_subject',
        existingDocumentId: 'doc-existing',
        existingSubjectId: 'subject-1',
        existingFilename: 'existing.pdf',
        allowedActions: ['keep_existing'],
      });
      expect(pdfObjects.ensureFromBuffer).not.toHaveBeenCalled();
      expect(prisma.document.create).not.toHaveBeenCalled();
    });

    it('returns 409 with both actions for an other-Subject duplicate when duplicateAction is missing', async () => {
      const prisma = prismaMock();
      const pdfObjects = pdfObjectsMock(otherSubjectDuplicate);
      const controller = await makeController(prisma, pdfObjects);
      const error = await rejection(controller.upload({ id: 'user-1' }, 'subject-1', undefined, file() as never, response() as never));
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toEqual({
        code: 'DUPLICATE_PDF',
        scope: 'other_subject',
        existingDocumentId: 'doc-existing',
        existingSubjectId: 'subject-2',
        existingFilename: 'existing.pdf',
        allowedActions: ['keep_existing', 'replace_existing'],
      });
      expect(pdfObjects.ensureFromBuffer).not.toHaveBeenCalled();
      expect(prisma.document.create).not.toHaveBeenCalled();
    });

    it('returns 200 from the existing same-Subject Document for keep_existing without creating anything', async () => {
      vi.stubEnv('NODE_ENV', 'test');
      const prisma = prismaMock();
      const pdfObjects = pdfObjectsMock(sameSubjectDuplicate);
      const module = await Test.createTestingModule({
        controllers: [DocumentController],
        providers: [
          { provide: PrismaService, useValue: prisma },
          { provide: PdfObjectService, useValue: pdfObjects },
          { provide: StorageService, useValue: storageMock() },
        ],
      }).compile();
      const app = module.createNestApplication();
      app.use((req: { user?: { id: string } }, _res: unknown, next: () => void) => {
        req.user = { id: 'user-1' };
        next();
      });
      await app.init();
      try {
        const result = await request(app.getHttpServer())
          .post('/documents/upload')
          .set('Host', 'localhost:3000')
          .field('subjectId', 'subject-1')
          .field('duplicateAction', 'keep_existing')
          .attach('file', Buffer.from('%PDF-1.4'), { filename: 'test.pdf', contentType: 'application/pdf' })
          .expect(200);
        expect(result.body).toEqual({
          documentId: 'doc-existing',
          filename: 'existing.pdf',
          subjectId: 'subject-1',
          status: 'READY',
          storageKey: 'pdfs/existing.pdf',
        });
        expect(pdfObjects.ensureFromBuffer).not.toHaveBeenCalled();
        expect(prisma.document.create).not.toHaveBeenCalled();
      } finally {
        await app.close();
        vi.unstubAllEnvs();
      }
    });

    it.each([removedSameSubjectAction, 'replace_existing'])(
      'rejects same-Subject duplicateAction %s with 400',
      async action => {
        const prisma = prismaMock();
        const pdfObjects = pdfObjectsMock(sameSubjectDuplicate);
        const controller = await makeController(prisma, pdfObjects);
        const error = await rejection(controller.upload({ id: 'user-1' }, 'subject-1', action, file() as never, response() as never));
        expect(error).toBeInstanceOf(BadRequestException);
        expect(error.message).toBe('duplicateAction is not valid for this upload.');
        expect(pdfObjects.ensureFromBuffer).not.toHaveBeenCalled();
        expect(prisma.document.create).not.toHaveBeenCalled();
      },
    );

    it('keeps the other-Subject keep_existing behavior unchanged', async () => {
      const prisma = prismaMock();
      prisma.document.findUniqueOrThrow.mockResolvedValue({
        id: 'doc-new',
        subjectId: 'subject-1',
        title: 'existing.pdf',
        fileUrl: 'pdfs/hash.pdf',
        status: 'QUEUED',
      });
      const pdfObjects = pdfObjectsMock(otherSubjectDuplicate);
      const controller = await makeController(prisma, pdfObjects);
      const result = await controller.upload({ id: 'user-1' }, 'subject-1', 'keep_existing', file() as never, response() as never);
      expect(result).toEqual({
        documentId: 'doc-new',
        filename: 'existing.pdf',
        subjectId: 'subject-1',
        status: 'QUEUED',
        storageKey: 'pdfs/hash.pdf',
      });
      expect(pdfObjects.ensureFromBuffer).toHaveBeenCalled();
      expect(prisma.document.create).toHaveBeenCalledTimes(1);
    });

    it('maps a Document(subjectId,pdfObjectId) P2002 race to the same 409 body', async () => {
      const prisma = prismaMock();
      prisma.document.create.mockRejectedValue(uniqueError(['subjectId', 'pdfObjectId']));
      prisma.document.findFirst.mockResolvedValue({ id: 'doc-existing', subjectId: 'subject-1', title: 'existing.pdf' });
      const pdfObjects = pdfObjectsMock(null);
      const controller = await makeController(prisma, pdfObjects);
      const error = await rejection(controller.upload({ id: 'user-1' }, 'subject-1', undefined, file() as never, response() as never));
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toEqual({
        code: 'DUPLICATE_PDF',
        scope: 'same_subject',
        existingDocumentId: 'doc-existing',
        existingSubjectId: 'subject-1',
        existingFilename: 'existing.pdf',
        allowedActions: ['keep_existing'],
      });
    });

    it('rethrows an unrelated P2002 unchanged', async () => {
      const prisma = prismaMock();
      const unrelated = uniqueError(['id']);
      prisma.document.create.mockRejectedValue(unrelated);
      const pdfObjects = pdfObjectsMock(null);
      const controller = await makeController(prisma, pdfObjects);
      const error = await rejection(controller.upload({ id: 'user-1' }, 'subject-1', undefined, file() as never, response() as never));
      expect(error).toBe(unrelated);
      expect(prisma.document.findFirst).not.toHaveBeenCalled();
    });
  });

  it('upload to a DELETING Subject is rejected', async () => {
    const prisma = prismaMock();
    prisma.subject.findUnique.mockResolvedValue({ id: 'subject-1', status: 'DELETING' });
    const pdfObjects = pdfObjectsMock(null);
    const controller = await makeController(prisma, pdfObjects);
    await expect(controller.upload({ id: 'user-1' }, 'subject-1', undefined, file() as never, response() as never)).rejects.toMatchObject({ status: 400 });
    expect(pdfObjects.ensureFromBuffer).not.toHaveBeenCalled();
  });

  describe('upload multipart parser', () => {
    it('accepts the full field set including duplicateAction', async () => {
      vi.stubEnv('NODE_ENV', 'test');
      const prisma = prismaMock();
      prisma.document.findUniqueOrThrow.mockResolvedValue({
        id: 'doc-1', subjectId: 'subject-1', title: 'kept.pdf', fileUrl: 'key', status: 'QUEUED',
      });
      const pdfObjects = pdfObjectsMock(otherSubjectDuplicate);
      const module = await Test.createTestingModule({
        controllers: [DocumentController],
        providers: [
          { provide: PrismaService, useValue: prisma },
          { provide: PdfObjectService, useValue: pdfObjects },
          { provide: StorageService, useValue: storageMock() },
        ],
      }).compile();
      const app = module.createNestApplication();
      app.use((req: { user?: { id: string } }, _res: unknown, next: () => void) => {
        req.user = { id: 'user-1' };
        next();
      });
      await app.init();
      try {
        const post = () => request(app.getHttpServer()).post('/documents/upload').set('Host', 'localhost:3000');
        await post().field('subjectId', 'subject-1').field('duplicateAction', 'keep_existing')
          .attach('file', Buffer.from('%PDF-1.4'), { filename: 'test.pdf', contentType: 'application/pdf' }).expect(201);
        expect(pdfObjects.ensureFromBuffer).toHaveBeenCalledTimes(1);
      } finally {
        await app.close();
        vi.unstubAllEnvs();
      }
    });
  });
});

describe('document file download', () => {
  it('returns 200 with PDF content for existing document', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const prisma = prismaMock();
    prisma.document.findUnique.mockResolvedValue({
      fileUrl: 'pdfs/test.pdf',
      subject: { status: 'ACTIVE', userId: 'user-1' },
    });
    const pdfObjects = pdfObjectsMock(null);
    const storage = storageMock();
    const module = await Test.createTestingModule({
      controllers: [DocumentController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: PdfObjectService, useValue: pdfObjects },
        { provide: StorageService, useValue: storage },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.use((req: { user?: { id: string } }, _res: unknown, next: () => void) => {
      req.user = { id: 'user-1' };
      next();
    });
    await app.init();
    try {
      const res = await request(app.getHttpServer())
        .get('/documents/123e4567-e89b-12d3-a456-426614174000/file')
        .set('Host', 'localhost:3000')
        .expect(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(Buffer.isBuffer(res.body)).toBe(true);
      expect(storage.getObject).toHaveBeenCalledWith('pdfs/test.pdf');
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });

  it('returns 400 for invalid UUID', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const prisma = prismaMock();
    const pdfObjects = pdfObjectsMock(null);
    const storage = storageMock();
    const module = await Test.createTestingModule({
      controllers: [DocumentController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: PdfObjectService, useValue: pdfObjects },
        { provide: StorageService, useValue: storage },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.use((req: { user?: { id: string } }, _res: unknown, next: () => void) => {
      req.user = { id: 'user-1' };
      next();
    });
    await app.init();
    try {
      await request(app.getHttpServer())
        .get('/documents/not-a-uuid/file')
        .set('Host', 'localhost:3000')
        .expect(400);
      expect(prisma.document.findUnique).not.toHaveBeenCalled();
      expect(storage.getObject).not.toHaveBeenCalled();
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });

  it('returns 404 for missing document', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const prisma = prismaMock();
    prisma.document.findUnique.mockResolvedValue(null);
    const pdfObjects = pdfObjectsMock(null);
    const storage = storageMock();
    const module = await Test.createTestingModule({
      controllers: [DocumentController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: PdfObjectService, useValue: pdfObjects },
        { provide: StorageService, useValue: storage },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.use((req: { user?: { id: string } }, _res: unknown, next: () => void) => {
      req.user = { id: 'user-1' };
      next();
    });
    await app.init();
    try {
      await request(app.getHttpServer())
        .get('/documents/123e4567-e89b-12d3-a456-426614174000/file')
        .set('Host', 'localhost:3000')
        .expect(404);
      expect(storage.getObject).not.toHaveBeenCalled();
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });

  it('returns 404 for document with DELETING subject', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const prisma = prismaMock();
    prisma.document.findUnique.mockResolvedValue({
      fileUrl: 'pdfs/test.pdf',
      subject: { status: 'DELETING' },
    });
    const pdfObjects = pdfObjectsMock(null);
    const storage = storageMock();
    const module = await Test.createTestingModule({
      controllers: [DocumentController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: PdfObjectService, useValue: pdfObjects },
        { provide: StorageService, useValue: storage },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.use((req: { user?: { id: string } }, _res: unknown, next: () => void) => {
      req.user = { id: 'user-1' };
      next();
    });
    await app.init();
    try {
      await request(app.getHttpServer())
        .get('/documents/123e4567-e89b-12d3-a456-426614174000/file')
        .set('Host', 'localhost:3000')
        .expect(404);
      expect(storage.getObject).not.toHaveBeenCalled();
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });

  it('returns 404 when R2 object does not exist', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const prisma = prismaMock();
    prisma.document.findUnique.mockResolvedValue({
      fileUrl: 'pdfs/missing.pdf',
      subject: { status: 'ACTIVE' },
    });
    const pdfObjects = pdfObjectsMock(null);
    const storage = storageMock();
    const error = new Error('Not Found');
    error.name = 'NoSuchKey';
    storage.getObject.mockRejectedValueOnce(error);
    const module = await Test.createTestingModule({
      controllers: [DocumentController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: PdfObjectService, useValue: pdfObjects },
        { provide: StorageService, useValue: storage },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.use((req: { user?: { id: string } }, _res: unknown, next: () => void) => {
      req.user = { id: 'user-1' };
      next();
    });
    await app.init();
    try {
      await request(app.getHttpServer())
        .get('/documents/123e4567-e89b-12d3-a456-426614174000/file')
        .set('Host', 'localhost:3000')
        .expect(404);
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });

  it('returns 503 on storage failure', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const prisma = prismaMock();
    prisma.document.findUnique.mockResolvedValue({
      fileUrl: 'pdfs/test.pdf',
      subject: { status: 'ACTIVE', userId: 'user-1' },
    });
    const pdfObjects = pdfObjectsMock(null);
    const storage = storageMock();
    storage.getObject.mockRejectedValueOnce(new Error('Network down'));
    const module = await Test.createTestingModule({
      controllers: [DocumentController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: PdfObjectService, useValue: pdfObjects },
        { provide: StorageService, useValue: storage },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.use((req: { user?: { id: string } }, _res: unknown, next: () => void) => {
      req.user = { id: 'user-1' };
      next();
    });
    await app.init();
    try {
      await request(app.getHttpServer())
        .get('/documents/123e4567-e89b-12d3-a456-426614174000/file')
        .set('Host', 'localhost:3000')
        .expect(503);
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });
});
