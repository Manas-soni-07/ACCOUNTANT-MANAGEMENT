import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { LocalPrivateStorageAdapter } from '../../src/storage/storageAdapter';
import { validateUploadedDocumentFile } from '../../src/utils/fileValidation';
import {
  createDocumentRequestSchema,
  uploadDocumentMetadataSchema,
} from '../../src/validators/document.validator';
import {
  createReminderSchema,
  parseReminderDueAt,
} from '../../src/validators/reminder.validator';

const VALID_PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

describe('Phase 7 File Validation, Storage Security & Validators', () => {
  it('accepts valid PDF, PNG, and JPG files and generates randomized storage keys', () => {
    const pdf = validateUploadedDocumentFile({
      officeId: 'ofc_1',
      clientId: 'cli_1',
      originalName: 'PAN Card Copy.pdf',
      declaredMimeType: 'application/pdf',
      buffer: VALID_PDF_BYTES,
    });
    expect(pdf.mimeType).toBe('application/pdf');
    expect(pdf.storageKey).toMatch(/^offices\/ofc_1\/clients\/cli_1\/\d{4}\/[0-9a-f-]+\.pdf$/);

    const png = validateUploadedDocumentFile({
      officeId: 'ofc_1',
      clientId: 'cli_1',
      originalName: 'photo.png',
      declaredMimeType: 'image/png',
      buffer: VALID_PNG_BYTES,
    });
    expect(png.mimeType).toBe('image/png');

    const jpg = validateUploadedDocumentFile({
      officeId: 'ofc_1',
      clientId: 'cli_1',
      originalName: 'scan.jpeg',
      declaredMimeType: 'image/jpeg',
      buffer: VALID_JPG_BYTES,
    });
    expect(jpg.mimeType).toBe('image/jpeg');
  });

  it('rejects unsupported extensions, executables, MIME/content mismatches, and path traversal', () => {
    expect(() =>
      validateUploadedDocumentFile({
        officeId: 'ofc_1',
        clientId: 'cli_1',
        originalName: 'payload.exe',
        declaredMimeType: 'application/octet-stream',
        buffer: Buffer.from('MZ\x90\x00\x03\x00'),
      })
    ).toThrow();

    // Executable disguised as .pdf
    expect(() =>
      validateUploadedDocumentFile({
        officeId: 'ofc_1',
        clientId: 'cli_1',
        originalName: 'invoice.pdf',
        declaredMimeType: 'application/pdf',
        buffer: Buffer.from('MZ\x90\x00\x03\x00'),
      })
    ).toThrow();

    // SVG/HTML disguised as .png
    expect(() =>
      validateUploadedDocumentFile({
        officeId: 'ofc_1',
        clientId: 'cli_1',
        originalName: 'badge.png',
        declaredMimeType: 'image/png',
        buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      })
    ).toThrow();

    // Valid PDF content with wrong declared MIME
    expect(() =>
      validateUploadedDocumentFile({
        officeId: 'ofc_1',
        clientId: 'cli_1',
        originalName: 'doc.pdf',
        declaredMimeType: 'image/png',
        buffer: VALID_PDF_BYTES,
      })
    ).toThrow();

    // Traversal in filename
    expect(() =>
      validateUploadedDocumentFile({
        officeId: 'ofc_1',
        clientId: 'cli_1',
        originalName: '../../secret.pdf',
        declaredMimeType: 'application/pdf',
        buffer: VALID_PDF_BYTES,
      })
    ).toThrow();
  });

  it('enforces path traversal protection in LocalPrivateStorageAdapter', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'accountpro-storage-'));
    try {
      const adapter = new LocalPrivateStorageAdapter(tmpDir);
      await adapter.putObject({
        storageKey: 'offices/o1/clients/c1/2026/sample.pdf',
        buffer: VALID_PDF_BYTES,
        mimeType: 'application/pdf',
      });
      const readBack = await adapter.getObjectBuffer('offices/o1/clients/c1/2026/sample.pdf');
      expect(readBack.equals(VALID_PDF_BYTES)).toBe(true);

      await expect(adapter.getObjectBuffer('../etc/passwd')).rejects.toThrow();
      await expect(adapter.putObject({
        storageKey: '../../evil.pdf',
        buffer: VALID_PDF_BYTES,
        mimeType: 'application/pdf',
      })).rejects.toThrow();

      await adapter.deleteObject('offices/o1/clients/c1/2026/sample.pdf');
      await expect(
        adapter.getObjectBuffer('offices/o1/clients/c1/2026/sample.pdf')
      ).rejects.toThrow();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates document metadata, document requests, and reminder dates strictly', () => {
    expect(
      uploadDocumentMetadataSchema.safeParse({
        officeId: 'spoofed',
        clientId: 'cli_1',
        documentName: 'PAN Card',
        category: 'PAN_CARD',
      }).success
    ).toBe(false);

    expect(
      uploadDocumentMetadataSchema.safeParse({
        clientId: 'cli_1',
        documentName: 'GST Reg',
        category: 'GST_CERTIFICATE',
        issueDate: '2026-12-20',
        expiryDate: '2026-12-01',
      }).success
    ).toBe(false);

    expect(
      createDocumentRequestSchema.safeParse({
        clientId: 'cli_1',
        documentName: 'FY 2025-26 Form 16',
        category: 'FORM_16',
        dueDate: '2026-12-25',
      }).success
    ).toBe(true);

    expect(parseReminderDueAt('2026-02-30')).toBeNull();
    expect(parseReminderDueAt('not-a-date')).toBeNull();
    expect(parseReminderDueAt('2026-12-20 14:30')).toBeInstanceOf(Date);

    expect(
      createReminderSchema.safeParse({
        title: 'Call client for Aadhaar',
        reminderType: 'DOCUMENT_PENDING',
        priority: 'HIGH',
        dueAt: '2026-12-20 11:00',
      }).success
    ).toBe(true);
  });
});
