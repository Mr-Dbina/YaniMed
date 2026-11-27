import { BadRequestException } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import { validatePdfUpload } from './storage.service.js';

export type PdfUpload = Parameters<typeof validatePdfUpload>[0];

export const PDF_MAX_PAGES = 1000;

// Structural validation only: no extraction, OCR, rendering, or embeddings.
export async function validateInitialPdf(file: PdfUpload) {
  const validated = validatePdfUpload(file);
  let pageCount = -1;
  let encrypted = false;
  try {
    const pdf = await PDFDocument.load(validated.buffer, {
      ignoreEncryption: false, throwOnInvalidObject: true, updateMetadata: false,
    });
    encrypted = pdf.isEncrypted;
    pageCount = pdf.getPages().length;
  } catch {
    throw new BadRequestException('PDF must be readable, unencrypted, and contain at least one page.');
  }
  if (encrypted || pageCount < 1 || pageCount > PDF_MAX_PAGES) {
    throw new BadRequestException(
      `PDF must be readable, unencrypted, and contain between 1 and ${PDF_MAX_PAGES} pages.`,
    );
  }
  return { ...validated, pageCount };
}
