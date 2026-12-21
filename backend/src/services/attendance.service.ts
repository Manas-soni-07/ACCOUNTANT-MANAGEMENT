import { AttendanceStatus, Prisma, RoleCode } from '../generated/prisma';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import { getDateKeyInTimezone } from '../utils/timezone';
import {
  ListAttendanceQuery,
  MarkAttendanceInput,
  MonthlyAttendanceQuery,
  TodayAttendanceQuery,
  UpdateAttendanceInput,
} from '../validators/attendance.validator';
import { parseStrictCalendarDate } from '../validators/staff.validator';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import { getStaffAttendance } from './staff.service';
import { assertSubscriptionAllowsWrite } from './subscription.service';

function assertOwner(authContext: AuthContext, message: string): void {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError(message);
  }
}

function assertAttendanceDateNotFuture(dateKey: string): void {
  const todayKey = getDateKeyInTimezone(new Date());
  if (dateKey > todayKey) {
    throw new BadRequestError(
      `Future attendance date (${dateKey}) is not allowed`
    );
  }
}

function isUniqueError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

interface AttendanceWithRelations {
  id: string;
  officeId: string;
  staffUserId: string;
  attendanceDateKey: string;
  attendanceDate: Date;
  status: AttendanceStatus;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  notes: string | null;
  markedById: string;
  createdAt: Date;
  updatedAt: Date;
  staffUser?: {
    id: string;
    fullName: string;
    employeeCode: string | null;
    designation: string | null;
    isActive: boolean;
  } | null;
  markedBy?: {
    id: string;
    fullName: string;
  } | null;
}

function sanitizeAttendance(row: AttendanceWithRelations) {
  return {
    id: row.id,
    staffUserId: row.staffUserId,
    attendanceDate: row.attendanceDateKey,
    status: row.status,
    checkInAt: row.checkInAt,
    checkOutAt: row.checkOutAt,
    notes: row.notes,
    staff: row.staffUser
      ? {
          id: row.staffUser.id,
          fullName: row.staffUser.fullName,
          employeeCode: row.staffUser.employeeCode,
          designation: row.staffUser.designation,
          isActive: row.staffUser.isActive,
        }
      : null,
    markedById: row.markedById,
    markedByName: row.markedBy?.fullName ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function markAttendance(
  authContext: AuthContext,
  input: MarkAttendanceInput,
  meta: RequestMeta
) {
  assertOwner(authContext, 'Only office owners can mark staff attendance');
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'marking attendance'
  );
  assertAttendanceDateNotFuture(input.attendanceDate);

  if (
    input.checkInAt &&
    input.checkOutAt &&
    input.checkOutAt < input.checkInAt
  ) {
    throw new BadRequestError('Check-out time cannot be earlier than check-in time');
  }

  const staff = await prisma.user.findFirst({
    where: {
      id: input.staffUserId,
      officeId: authContext.officeId,
    },
    include: { role: true },
  });

  if (!staff) {
    throw new NotFoundError('Staff member not found in your office');
  }
  if (staff.role.code !== RoleCode.STAFF) {
    throw new BadRequestError('Attendance can only be marked for STAFF members');
  }
  if (!staff.isActive) {
    throw new BadRequestError('Cannot mark attendance for an inactive staff member');
  }

  const existing = await prisma.staffAttendance.findFirst({
    where: {
      officeId: authContext.officeId,
      staffUserId: staff.id,
      attendanceDateKey: input.attendanceDate,
    },
    select: { id: true },
  });

  if (existing) {
    throw new ConflictError(
      `Attendance is already marked for ${staff.fullName} on ${input.attendanceDate}. Edit the existing entry instead.`
    );
  }

  const normalizedDate = parseStrictCalendarDate(input.attendanceDate);
  if (!normalizedDate) {
    throw new BadRequestError('Invalid attendance date');
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.staffAttendance.create({
        data: {
          officeId: authContext.officeId,
          staffUserId: staff.id,
          attendanceDateKey: input.attendanceDate,
          attendanceDate: normalizedDate,
          status: input.status,
          checkInAt: input.checkInAt ?? null,
          checkOutAt: input.checkOutAt ?? null,
          notes: input.notes ?? null,
          markedById: authContext.userId,
        },
        include: {
          staffUser: {
            select: {
              id: true,
              fullName: true,
              employeeCode: true,
              designation: true,
              isActive: true,
            },
          },
          markedBy: {
            select: { id: true, fullName: true },
          },
        },
      });

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'ATTENDANCE_MARKED',
        targetType: 'StaffAttendance',
        targetId: record.id,
        metadata: {
          staffUserId: staff.id,
          attendanceDate: input.attendanceDate,
          status: record.status,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return record;
    });

    return sanitizeAttendance(created as unknown as AttendanceWithRelations);
  } catch (err) {
    if (isUniqueError(err)) {
      throw new ConflictError(
        `Attendance is already marked for ${staff.fullName} on ${input.attendanceDate}`
      );
    }
    throw err;
  }
}

export async function updateAttendance(
  authContext: AuthContext,
  attendanceId: string,
  input: UpdateAttendanceInput,
  meta: RequestMeta
) {
  assertOwner(authContext, 'Only office owners can edit staff attendance');
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating attendance'
  );

  const existing = await prisma.staffAttendance.findFirst({
    where: {
      id: attendanceId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('Attendance record not found in your office');
  }

  const nextCheckIn =
    input.checkInAt !== undefined ? input.checkInAt : existing.checkInAt;
  const nextCheckOut =
    input.checkOutAt !== undefined ? input.checkOutAt : existing.checkOutAt;

  if (nextCheckIn && nextCheckOut && nextCheckOut < nextCheckIn) {
    throw new BadRequestError('Check-out time cannot be earlier than check-in time');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const record = await tx.staffAttendance.update({
      where: { id: existing.id },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.checkInAt !== undefined ? { checkInAt: input.checkInAt } : {}),
        ...(input.checkOutAt !== undefined ? { checkOutAt: input.checkOutAt } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        markedById: authContext.userId,
      },
      include: {
        staffUser: {
          select: {
            id: true,
            fullName: true,
            employeeCode: true,
            designation: true,
            isActive: true,
          },
        },
        markedBy: {
          select: { id: true, fullName: true },
        },
      },
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'ATTENDANCE_UPDATED',
      targetType: 'StaffAttendance',
      targetId: record.id,
      metadata: {
        staffUserId: existing.staffUserId,
        attendanceDate: existing.attendanceDateKey,
        previousStatus: existing.status,
        newStatus: record.status,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return record;
  });

  return sanitizeAttendance(updated as unknown as AttendanceWithRelations);
}

export async function listAttendance(
  authContext: AuthContext,
  query: ListAttendanceQuery
) {
  if (authContext.role === RoleCode.STAFF) {
    if (query.staffId && query.staffId !== authContext.userId) {
      throw new ForbiddenError('Staff can only view their own attendance');
    }
  } else {
    assertOwner(authContext, 'Only office owners can view office attendance logs');
  }

  const effectiveStaffId =
    authContext.role === RoleCode.STAFF ? authContext.userId : query.staffId;

  const dateFilter: Prisma.StringFilter = {};
  if (query.dateFrom) dateFilter.gte = query.dateFrom;
  if (query.dateTo) dateFilter.lte = query.dateTo;

  const where: Prisma.StaffAttendanceWhereInput = {
    officeId: authContext.officeId,
    ...(effectiveStaffId ? { staffUserId: effectiveStaffId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.dateFrom || query.dateTo ? { attendanceDateKey: dateFilter } : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [rows, total] = await Promise.all([
    prisma.staffAttendance.findMany({
      where,
      include: {
        staffUser: {
          select: {
            id: true,
            fullName: true,
            employeeCode: true,
            designation: true,
            isActive: true,
          },
        },
        markedBy: {
          select: { id: true, fullName: true },
        },
      },
      orderBy: [{ attendanceDateKey: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.staffAttendance.count({ where }),
  ]);

  return {
    records: rows.map((r) => sanitizeAttendance(r as unknown as AttendanceWithRelations)),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getTodayAttendance(
  authContext: AuthContext,
  query: TodayAttendanceQuery
) {
  assertOwner(authContext, 'Only office owners can manage daily attendance');

  const dateKey = query.date ?? getDateKeyInTimezone(new Date());
  assertAttendanceDateNotFuture(dateKey);

  const staffRole = await prisma.role.findUnique({
    where: { code: RoleCode.STAFF },
    select: { id: true },
  });

  if (!staffRole) {
    return {
      date: dateKey,
      summary: {
        totalStaff: 0,
        present: 0,
        absent: 0,
        halfDay: 0,
        leave: 0,
        unmarked: 0,
      },
      entries: [],
    };
  }

  const [staffList, records] = await Promise.all([
    prisma.user.findMany({
      where: {
        officeId: authContext.officeId,
        roleId: staffRole.id,
        isActive: true,
      },
      orderBy: [{ fullName: 'asc' }],
      select: {
        id: true,
        fullName: true,
        employeeCode: true,
        designation: true,
      },
    }),
    prisma.staffAttendance.findMany({
      where: {
        officeId: authContext.officeId,
        attendanceDateKey: dateKey,
      },
      include: {
        markedBy: { select: { id: true, fullName: true } },
      },
    }),
  ]);

  const byStaff = new Map(records.map((r) => [r.staffUserId, r]));

  let present = 0;
  let absent = 0;
  let halfDay = 0;
  let leave = 0;
  let unmarked = 0;

  const entries = staffList.map((member) => {
    const rec = byStaff.get(member.id) ?? null;
    if (!rec) {
      unmarked += 1;
    } else if (rec.status === AttendanceStatus.PRESENT) {
      present += 1;
    } else if (rec.status === AttendanceStatus.ABSENT) {
      absent += 1;
    } else if (rec.status === AttendanceStatus.HALF_DAY) {
      halfDay += 1;
    } else if (rec.status === AttendanceStatus.LEAVE) {
      leave += 1;
    }

    return {
      staffUserId: member.id,
      fullName: member.fullName,
      employeeCode: member.employeeCode,
      designation: member.designation,
      attendance: rec
        ? {
            id: rec.id,
            attendanceDate: rec.attendanceDateKey,
            status: rec.status,
            checkInAt: rec.checkInAt,
            checkOutAt: rec.checkOutAt,
            notes: rec.notes,
            markedByName: rec.markedBy.fullName,
            updatedAt: rec.updatedAt,
          }
        : null,
    };
  });

  return {
    date: dateKey,
    summary: {
      totalStaff: staffList.length,
      present,
      absent,
      halfDay,
      leave,
      unmarked,
    },
    entries,
  };
}

export async function getAttendanceStats(authContext: AuthContext) {
  assertOwner(authContext, 'Only office owners can view attendance statistics');

  const todayKey = getDateKeyInTimezone(new Date());
  const monthPrefix = todayKey.slice(0, 7);

  const staffRole = await prisma.role.findUnique({
    where: { code: RoleCode.STAFF },
    select: { id: true },
  });

  const [activeStaffCount, todayRecords, monthRecords] = await Promise.all([
    staffRole
      ? prisma.user.count({
          where: {
            officeId: authContext.officeId,
            roleId: staffRole.id,
            isActive: true,
          },
        })
      : Promise.resolve(0),
    prisma.staffAttendance.findMany({
      where: {
        officeId: authContext.officeId,
        attendanceDateKey: todayKey,
      },
      select: { status: true },
    }),
    prisma.staffAttendance.findMany({
      where: {
        officeId: authContext.officeId,
        attendanceDateKey: { startsWith: `${monthPrefix}-` },
      },
      select: { status: true },
    }),
  ]);

  return {
    todayDate: todayKey,
    activeStaffCount,
    today: {
      present: todayRecords.filter((r) => r.status === AttendanceStatus.PRESENT).length,
      absent: todayRecords.filter((r) => r.status === AttendanceStatus.ABSENT).length,
      halfDay: todayRecords.filter((r) => r.status === AttendanceStatus.HALF_DAY).length,
      leave: todayRecords.filter((r) => r.status === AttendanceStatus.LEAVE).length,
      marked: todayRecords.length,
      unmarked: Math.max(0, activeStaffCount - todayRecords.length),
    },
    currentMonth: {
      month: monthPrefix,
      presentDays: monthRecords.filter((r) => r.status === AttendanceStatus.PRESENT).length,
      absentDays: monthRecords.filter((r) => r.status === AttendanceStatus.ABSENT).length,
      halfDays: monthRecords.filter((r) => r.status === AttendanceStatus.HALF_DAY).length,
      leaveDays: monthRecords.filter((r) => r.status === AttendanceStatus.LEAVE).length,
      totalRecords: monthRecords.length,
    },
  };
}

export async function getMonthlyAttendanceSummary(
  authContext: AuthContext,
  query: MonthlyAttendanceQuery
) {
  if (authContext.role === RoleCode.STAFF) {
    if (query.staffId && query.staffId !== authContext.userId) {
      throw new ForbiddenError('Staff can only view their own attendance summary');
    }
  } else {
    assertOwner(
      authContext,
      'Only office owners can view office monthly attendance summary'
    );
  }

  const targetMonth = query.month ?? getDateKeyInTimezone(new Date()).slice(0, 7);
  const effectiveStaffId =
    authContext.role === RoleCode.STAFF ? authContext.userId : query.staffId;

  const staffRole = await prisma.role.findUnique({
    where: { code: RoleCode.STAFF },
    select: { id: true },
  });

  const [staffList, records] = await Promise.all([
    effectiveStaffId
      ? prisma.user.findMany({
          where: { id: effectiveStaffId, officeId: authContext.officeId },
          select: {
            id: true,
            fullName: true,
            employeeCode: true,
            designation: true,
            isActive: true,
          },
        })
      : staffRole
        ? prisma.user.findMany({
            where: {
              officeId: authContext.officeId,
              roleId: staffRole.id,
            },
            orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
            select: {
              id: true,
              fullName: true,
              employeeCode: true,
              designation: true,
              isActive: true,
            },
          })
        : Promise.resolve([]),
    prisma.staffAttendance.findMany({
      where: {
        officeId: authContext.officeId,
        attendanceDateKey: { startsWith: `${targetMonth}-` },
        ...(effectiveStaffId ? { staffUserId: effectiveStaffId } : {}),
      },
      select: {
        staffUserId: true,
        status: true,
      },
    }),
  ]);

  const countsMap = new Map<
    string,
    { presentDays: number; absentDays: number; halfDays: number; leaveDays: number }
  >();

  for (const r of records) {
    const agg = countsMap.get(r.staffUserId) ?? {
      presentDays: 0,
      absentDays: 0,
      halfDays: 0,
      leaveDays: 0,
    };
    if (r.status === AttendanceStatus.PRESENT) agg.presentDays += 1;
    else if (r.status === AttendanceStatus.ABSENT) agg.absentDays += 1;
    else if (r.status === AttendanceStatus.HALF_DAY) agg.halfDays += 1;
    else if (r.status === AttendanceStatus.LEAVE) agg.leaveDays += 1;
    countsMap.set(r.staffUserId, agg);
  }

  const staffBreakdown = staffList.map((member) => {
    const c = countsMap.get(member.id) ?? {
      presentDays: 0,
      absentDays: 0,
      halfDays: 0,
      leaveDays: 0,
    };
    return {
      staffUserId: member.id,
      fullName: member.fullName,
      employeeCode: member.employeeCode,
      designation: member.designation,
      isActive: member.isActive,
      presentDays: c.presentDays,
      absentDays: c.absentDays,
      halfDays: c.halfDays,
      leaveDays: c.leaveDays,
      totalMarkedDays:
        c.presentDays + c.absentDays + c.halfDays + c.leaveDays,
    };
  });

  const totals = staffBreakdown.reduce(
    (acc, item) => ({
      presentDays: acc.presentDays + item.presentDays,
      absentDays: acc.absentDays + item.absentDays,
      halfDays: acc.halfDays + item.halfDays,
      leaveDays: acc.leaveDays + item.leaveDays,
      totalMarkedDays: acc.totalMarkedDays + item.totalMarkedDays,
    }),
    { presentDays: 0, absentDays: 0, halfDays: 0, leaveDays: 0, totalMarkedDays: 0 }
  );

  return {
    month: targetMonth,
    totals,
    staffBreakdown,
  };
}

export async function getAttendanceByStaffId(
  authContext: AuthContext,
  staffId: string,
  month?: string
) {
  return getStaffAttendance(authContext, staffId, {
    month,
    page: 1,
    limit: 31,
  });
}
