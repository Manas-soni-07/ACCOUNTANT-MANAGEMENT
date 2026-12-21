import { describe, expect, it } from 'vitest';
import { buildCsvContent, sanitizeCsvText } from '../../src/utils/csv';
import {
  createStaffSchema,
  createWorkAssignmentSchema,
  parseStrictCalendarDate,
} from '../../src/validators/staff.validator';
import { markAttendanceSchema } from '../../src/validators/attendance.validator';

describe('Phase 8 Validation & CSV Formula Security', () => {
  it('validates strict calendar dates and rejects impossible dates', () => {
    const valid = parseStrictCalendarDate('2026-02-28');
    expect(valid).not.toBeNull();
    expect(valid?.toISOString().slice(0, 10)).toBe('2026-02-28');

    expect(parseStrictCalendarDate('2026-02-30')).toBeNull();
    expect(parseStrictCalendarDate('2026-13-01')).toBeNull();
  });

  it('prevents privilege escalation in createStaffSchema and enforces strict assignment targets', () => {
    const escalated = createStaffSchema.safeParse({
      fullName: 'Test Staff',
      email: 'staff@office.test',
      password: 'UserPass1',
      role: 'OWNER',
    });
    expect(escalated.success).toBe(false);

    const mismatchedAssignment = createWorkAssignmentSchema.safeParse({
      assignedToId: 'staff-1',
      workType: 'GST_RETURN',
      incomeTaxReturnId: 'itr-1',
    });
    expect(mismatchedAssignment.success).toBe(false);

    const badAttendance = markAttendanceSchema.safeParse({
      staffUserId: 'staff-1',
      attendanceDate: '2026-02-31',
      status: 'PRESENT',
    });
    expect(badAttendance.success).toBe(false);
  });

  it('neutralizes CSV formula injection triggers and formats cells safely', () => {
    expect(sanitizeCsvText('=CMD("calc")')).toBe("'=CMD(\"calc\")");
    expect(sanitizeCsvText('+1+1')).toBe("'+1+1");
    expect(sanitizeCsvText('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvText('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeCsvText('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeCsvText('  =1+1')).toBe("'  =1+1");
    expect(sanitizeCsvText(2500.5)).toBe('2500.5');

    const csv = buildCsvContent(
      ['Client', 'Note', 'Amount'],
      [['=1+1, Traders', 'Hello\nWorld', 1500]]
    );
    expect(csv).toContain("\"'=1+1, Traders\",Hello World,1500");
  });
});
