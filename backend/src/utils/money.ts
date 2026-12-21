import { Prisma } from '../generated/prisma';

export const MAX_PAYMENT_AMOUNT_INR = 100_000_000; // ₹10,00,00,000.00 (10 Crore)
export const MAX_PAYMENT_AMOUNT_PAISE = MAX_PAYMENT_AMOUNT_INR * 100;

const STRICT_NON_NEGATIVE_DECIMAL_REGEX = /^\d+(\.\d{1,2})?$/;

/**
 * Parses a decimal string or finite number into exact integer paise without
 * floating-point multiplication. Returns null if format, precision, or bounds fail.
 */
export function parseMoneyInputToPaise(
  value: unknown,
  options: { allowZero?: boolean; maxPaise?: number } = {}
): number | null {
  const { allowZero = false, maxPaise = MAX_PAYMENT_AMOUNT_PAISE } = options;

  let raw: string;
  if (typeof value === 'string') {
    raw = value.trim();
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      return null;
    }
    raw = value.toString();
  } else {
    return null;
  }

  if (!STRICT_NON_NEGATIVE_DECIMAL_REGEX.test(raw)) {
    return null;
  }

  const [wholePart = '0', fracPart = ''] = raw.split('.');
  const rupees = Number.parseInt(wholePart, 10);
  if (!Number.isSafeInteger(rupees) || rupees < 0) {
    return null;
  }

  const paddedFrac = fracPart.padEnd(2, '0');
  const paiseFraction = Number.parseInt(paddedFrac, 10);
  const totalPaise = rupees * 100 + paiseFraction;

  if (!Number.isSafeInteger(totalPaise)) {
    return null;
  }
  if (allowZero ? totalPaise < 0 : totalPaise <= 0) {
    return null;
  }
  if (totalPaise > maxPaise) {
    return null;
  }

  return totalPaise;
}

/**
 * Converts a Prisma.Decimal, decimal string, or number stored in DB into integer paise.
 */
export function decimalToPaise(
  value: Prisma.Decimal | string | number | null | undefined
): number {
  if (value === null || value === undefined) {
    return 0;
  }

  const raw =
    typeof value === 'object' && 'toFixed' in value
      ? value.toFixed(2)
      : String(value).trim();

  if (raw.length === 0) {
    return 0;
  }

  const isNegative = raw.startsWith('-');
  const unsigned = isNegative ? raw.slice(1) : raw;
  const [wholePart = '0', fracPart = ''] = unsigned.split('.');
  const rupees = Number.parseInt(wholePart || '0', 10);
  const paiseFraction = Number.parseInt(fracPart.slice(0, 2).padEnd(2, '0'), 10);
  const total = rupees * 100 + paiseFraction;
  return isNegative ? -total : total;
}

export function paiseToDecimalString(paise: number): string {
  const safe = Math.trunc(paise);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}${rupees}.${String(rem).padStart(2, '0')}`;
}

export function paiseToNumber(paise: number): number {
  return Number(paiseToDecimalString(paise));
}

export function paiseToPrismaDecimal(paise: number): Prisma.Decimal {
  return new Prisma.Decimal(paiseToDecimalString(paise));
}

/**
 * Formats integer paise in standard Indian numbering (e.g. ₹1,23,456.78).
 */
export function formatInrFromPaise(paise: number): string {
  const safe = Math.trunc(paise);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const rupeesStr = String(Math.floor(abs / 100));
  const remStr = String(abs % 100).padStart(2, '0');

  let grouped = rupeesStr;
  if (rupeesStr.length > 3) {
    const lastThree = rupeesStr.slice(-3);
    const rest = rupeesStr.slice(0, -3);
    const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${groupedRest},${lastThree}`;
  }

  return `${sign}₹${grouped}.${remStr}`;
}
