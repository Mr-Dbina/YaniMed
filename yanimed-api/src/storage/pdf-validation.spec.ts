import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { PDF_SIGNATURE, R2_PDF_MAX_BYTES, validatePdfUpload } from './storage.service.js';
import { PDF_MAX_PAGES, validateInitialPdf } from './pdf-validation.js';

async function pdfBytes(pages = 1): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) pdf.addPage();
  return Buffer.from(await pdf.save());
}

function upload(buffer: Buffer, overrides: Record<string, unknown> = {}) {
  return {
    buffer,
    size: buffer.length,
    mimetype: 'application/pdf',
    originalname: 'notes.pdf',
    ...overrides,
  };
}

describe('PDF upload hygiene (M7.1)', () => {
  it('accepts a well-formed PDF upload', () => {
    const buffer = PDF_SIGNATURE;
    expect(validatePdfUpload(upload(buffer))).toEqual({ buffer, originalname: 'notes.pdf' });
  });

  it('rejects missing files, wrong MIME, inconsistent/oversized size and non-PDF filenames', () => {
    expect(() => validatePdfUpload(undefined)).toThrow(/PDF file is required/);
    expect(() => validatePdfUpload(upload(PDF_SIGNATURE, { mimetype: 'text/html' }))).toThrow(/application\/pdf/);
    expect(() => validatePdfUpload(upload(PDF_SIGNATURE, { size: 4 }))).toThrow(/size is invalid/);
    expect(() => validatePdfUpload(upload(PDF_SIGNATURE, { size: R2_PDF_MAX_BYTES + 1 }))).toThrow(/size is invalid/);
    expect(() => validatePdfUpload(upload(PDF_SIGNATURE, { originalname: 'notes.txt' }))).toThrow(/\.pdf/);
  });

  it('rejects a file whose first bytes are not the %PDF- magic signature', () => {
    expect(() => validatePdfUpload(upload(Buffer.from('<html><script>alert(1)</script></html>'))))
      .toThrow(/signature does not match a PDF/);
  });

  it('sanitizes path separators from the filename', () => {
    const result = validatePdfUpload(upload(PDF_SIGNATURE, { originalname: '..\\..\\unsafe name.pdf' }));
    expect(result.originalname).toBe('unsafe name.pdf');
  });

  it('rejects unreadable and encrypted PDFs before any object is stored', async () => {
    await expect(validateInitialPdf(upload(Buffer.from('%PDF-1.7\n%%EOF')))).rejects.toMatchObject({ status: 400 });

    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.context.trailerInfo.Encrypt = pdf.context.register(pdf.context.obj({ Filter: 'Standard' }));
    await expect(validateInitialPdf(upload(Buffer.from(await pdf.save())))).rejects.toMatchObject({ status: 400 });
  });

  it('rejects PDFs with no pages and PDFs above the page limit', async () => {
    const empty = Buffer.from(await (await PDFDocument.create()).save({ addDefaultPage: false }));
    await expect(validateInitialPdf(upload(empty))).rejects.toMatchObject({ status: 400 });

    const load = vi.spyOn(PDFDocument, 'load').mockResolvedValue({
      getPages: () => new Array(PDF_MAX_PAGES + 1),
      isEncrypted: false,
    } as never);
    try {
      await expect(validateInitialPdf(upload(await pdfBytes()))).rejects.toMatchObject({ status: 400 });
    } finally {
      load.mockRestore();
    }
  });

  it('returns the validated page count for a good PDF', async () => {
    await expect(validateInitialPdf(upload(await pdfBytes(2)))).resolves.toMatchObject({ pageCount: 2 });
  });
});
