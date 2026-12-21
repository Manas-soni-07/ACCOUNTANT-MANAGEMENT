import crypto from 'crypto';
import path from 'path';
import { env } from '../config/env';
import { BadRequestError } from './errors';

export type ApprovedDocumentMime =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png';

const EXTENSION_TO_MIME: Record<string, ApprovedDocumentMime> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

const MIME_TO_CANONICAL_EXT: Record<ApprovedDocumentMime, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

const DECLARED_MIME_NORMALIZATION: Record<string, ApprovedDocumentMime> = {
  'application/pdf': 'application/pdf',
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/png': 'image/png',
};

export interface ValidatedUploadFile {
  safeOriginalFileName: string;
  mimeType: ApprovedDocumentMime;
  canonicalExtension: string;
  fileSize: number;
  storageKey: string;
}

function detectFileMimeByMagicBytes(buffer: Buffer): ApprovedDocumentMime | null {
  if (buffer.length < 4) {
    return null;
  }

  // Reject common executable / script / HTML / SVG / ZIP headers upfront
  const headAscii = buffer.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<svg') ||
    headAscii.startsWith('<script') ||
    headAscii.startsWith('<?xml') ||
    headAscii.startsWith('#!')
  ) {
    return null;
  }

  // Windows PE ("MZ"), ELF ("\x7fELF"), Mach-O, ZIP/DOCX ("PK\x03\x04")
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) ||
    (buffer[0] === 0x7f &&
      buffer[1] === 0x45 &&
      buffer[2] === 0x4c &&
      buffer[3] === 0x46) ||
    (buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04)
  ) {
    return null;
  }

  // PDF: %PDF-
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  return null;
}

export function sanitizeDisplayFileName(originalName: string): string {
  const withoutNulls = originalName.replace(/\0/g, '');
  const base = path.basename(withoutNulls).trim();
  const cleaned = base
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .replace(/\s+/g, ' ')
    .slice(0, 200);
  return cleaned || 'document';
}

export function validateUploadedDocumentFile(params: {
  officeId: string;
  clientId: string;
  originalName: string;
  declaredMimeType?: string;
  buffer: Buffer;
}): ValidatedUploadFile {
  const { officeId, clientId, originalName, declaredMimeType, buffer } = params;

  if (!buffer || buffer.length === 0) {
    throw new BadRequestError('Uploaded file cannot be empty');
  }

  if (buffer.length > env.MAX_DOCUMENT_SIZE_BYTES) {
    throw new BadRequestError(
      `File size exceeds the maximum allowed limit of ${Math.round(
        env.MAX_DOCUMENT_SIZE_BYTES / (1024 * 1024)
      )} MB`
    );
  }

  if (
    originalName.includes('\0') ||
    originalName.includes('..') ||
    originalName.includes('/') ||
    originalName.includes('\\')
  ) {
    // Still check basename below, but reject explicit traversal attempts
    if (originalName.includes('..') || originalName.includes('\0')) {
      throw new BadRequestError('Invalid filename');
    }
  }

  const safeOriginalFileName = sanitizeDisplayFileName(originalName);
  const ext = path.extname(safeOriginalFileName).toLowerCase();
  const expectedFromExt = EXTENSION_TO_MIME[ext];

  if (!expectedFromExt) {
    throw new BadRequestError(
      'Unsupported file extension. Only PDF, JPG, JPEG, and PNG files are allowed.'
    );
  }

  const detectedMime = detectFileMimeByMagicBytes(buffer);
  if (!detectedMime) {
    throw new BadRequestError(
      'Unsupported or invalid file content. Only valid PDF, JPG, JPEG, and PNG files are allowed.'
    );
  }

  if (detectedMime !== expectedFromExt) {
    throw new BadRequestError(
      'File content does not match its file extension.'
    );
  }

  if (declaredMimeType) {
    const normalizedDeclared =
      DECLARED_MIME_NORMALIZATION[declaredMimeType.trim().toLowerCase()];
    if (!normalizedDeclared || normalizedDeclared !== detectedMime) {
      throw new BadRequestError(
        'Declared file MIME type does not match actual file content.'
      );
    }
  }

  const canonicalExtension = MIME_TO_CANONICAL_EXT[detectedMime];
  const year = new Date().getUTCFullYear();
  const storageKey = `offices/${officeId}/clients/${clientId}/${year}/${crypto.randomUUID()}.${canonicalExtension}`;

  return {
    safeOriginalFileName,
    mimeType: detectedMime,
    canonicalExtension,
    fileSize: buffer.length,
    storageKey,
  };
}
