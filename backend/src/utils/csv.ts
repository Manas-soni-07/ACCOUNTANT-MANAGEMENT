const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

function hasFormulaPrefixAfterLeadingControlOrSpace(str: string): boolean {
  let i = 0;
  while (i < str.length && str.charCodeAt(i) <= 32) {
    i += 1;
  }
  const firstNonSpace = str.charAt(i);
  return (
    firstNonSpace === '=' ||
    firstNonSpace === '+' ||
    firstNonSpace === '-' ||
    firstNonSpace === '@'
  );
}

export function sanitizeCsvText(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  }

  if (typeof value === 'boolean') {
    return value ? 'YES' : 'NO';
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return '';
    }
    return String(value);
  }

  let str = String(value);
  // Normalize embedded CR/LF so single cells stay intact and don't forge rows
  str = str.replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');

  if (
    FORMULA_PREFIX_REGEX.test(str) ||
    hasFormulaPrefixAfterLeadingControlOrSpace(str)
  ) {
    str = `'${str}`;
  }

  return str;
}

export function formatCsvCell(value: unknown): string {
  const sanitized = sanitizeCsvText(value);
  if (
    sanitized.includes(',') ||
    sanitized.includes('"') ||
    sanitized.includes('\n') ||
    sanitized.includes('\r')
  ) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

export function buildCsvContent(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>
): string {
  const headerLine = headers.map((h) => formatCsvCell(h)).join(',');
  const dataLines = rows.map((row) =>
    row.map((cell) => formatCsvCell(cell)).join(',')
  );
  return [headerLine, ...dataLines].join('\r\n');
}
