import { PDFDocument } from 'pdf-lib';
import { expect, it } from 'vitest';
import { draftQuestion } from '../../src/mock-test/generation/draft/draft.service.js';
import { checkDuplicates } from '../../src/mock-test/generation/validate/check-c.js';
import { validateDraft } from '../../src/mock-test/generation/validate/check-a.js';
import { verifyCitation } from '../../src/mock-test/generation/validate/citation.js';
import { verifyDraft } from '../../src/mock-test/generation/validate/check-b.js';
import { PdfExtractionService } from '../../src/pdf-extraction/pdf-extraction.service.js';
import { createFakeAi } from '../m5/e2e/fake-ai.js';

const GOLDEN_DOCUMENT_ID = 'golden-scanned-document';
const TOPIC = { topicKey: 'golden-scanned-topic', name: 'Scanned Review' };

async function scannedPdf(): Promise<Buffer> {
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(1600, 400);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'black';
  ctx.font = '40px sans-serif';
  ctx.fillText('Reviewers confirm that marker seven remains stable during routine review.', 40, 160);
  ctx.fillText('The follow-up check records no change in the marker reading.', 40, 280);

  const pdf = await PDFDocument.create();
  const image = await pdf.embedPng(canvas.toBuffer('image/png'));
  const page = pdf.addPage([1600, 400]);
  page.drawImage(image, { x: 0, y: 0, width: 1600, height: 400 });
  return Buffer.from(await pdf.save());
}

it(
  'golden set: a scanned PDF yields OCR text, a generated question and a valid OCR citation',
  async () => {
    const extraction = await new PdfExtractionService().extractWithOcr(
      await scannedPdf(),
    );

    expect(extraction.pageCount).toBe(1);
    const page = extraction.pages[0]!;
    expect(page.needsOcr).toBe(true);
    expect(page.ocrUsed).toBe(true);
    expect(page.text.toLowerCase()).toContain('marker');
    expect(page.text.length).toBeGreaterThan(60);

    const fake = createFakeAi();
    const drafted = await draftQuestion(
      {
        jobId: 'golden-scanned-job',
        subjectId: 'golden-scanned-subject',
        subjectName: 'Golden scanned subject',
        topic: TOPIC,
        seedChunks: [
          {
            chunkId: 'golden-scanned-chunk',
            documentId: GOLDEN_DOCUMENT_ID,
            documentTitle: 'scanned.pdf',
            pageStart: 1,
            pageEnd: 1,
            text: page.text,
          },
        ],
        acceptedObjectives: [],
        styleHint: 'CLINICAL_STEM',
      },
      fake,
    );
    expect(drafted.ok).toBe(true);
    if (!drafted.ok) return;

    const draft = drafted.draft;
    expect(draft.citation.documentId).toBe(GOLDEN_DOCUMENT_ID);
    expect(draft.citation.page).toBe(1);

    const context = {
      topicKeys: new Set([TOPIC.topicKey]),
      documents: new Map([
        [GOLDEN_DOCUMENT_ID, { title: 'scanned.pdf', pageCount: 1 }],
      ]),
      getPage: () => ({ text: page.text, needsOcr: true }),
    };
    const citation = verifyCitation(draft.citation, context);
    expect(citation.ok).toBe(true);
    expect(citation.thresholdUsed).toBe(0.8);

    const checkA = validateDraft(draft, context);
    expect(checkA.ok).toBe(true);

    const checkB = await verifyDraft(draft, page.text, fake, {
      jobId: 'golden-scanned-job',
      subjectId: 'golden-scanned-subject',
    });
    expect(checkB.ok).toBe(true);

    const checkC = await checkDuplicates(draft, {
      jobId: 'golden-scanned-job',
      subjectId: 'golden-scanned-subject',
      accepted: [],
      bank: { loadRefs: async () => [] },
      embed: (input) => fake.embed(input),
    });
    expect(checkC.ok).toBe(true);
  },
  120_000,
);
