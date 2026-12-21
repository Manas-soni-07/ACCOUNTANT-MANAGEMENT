import {
  AssignmentWorkType,
  AttendanceStatus,
  ClientServiceStatus,
  DocumentRequestStatus,
  GSTFilingStatus,
  ITRFilingStatus,
  Prisma,
  ReminderStatus,
  RoleCode,
  WorkAssignmentStatus,
} from '../generated/prisma';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import { hashPassword } from '../utils/password';
import { getDateKeyInTimezone, getStartOfDayInOfficeTz } from '../utils/timezone';
import {
  CreateStaffInput,
  CreateWorkAssignmentInput,
  ListStaffQuery,
  ListWorkAssignmentsQuery,
  ReassignWorkAssignmentInput,
  StaffAttendanceQuery,
  UpdateStaffInput,
  UpdateWorkAssignmentStatusInput,
} from '../validators/staff.validator';
import { recordAuditLog } from './audit.service';
import { ensureRole, RequestMeta } from './auth.service';
import {
  assertCanCreateStaff,
  assertSubscriptionAllowsWrite,
} from './subscription.service';

interface StaffUserRow {
  id: string;
  officeId: string;
  fullName: string;
  email: string;
  phone: string | null;
  employeeCode: string | null;
  designation: string | null;
  joiningDate: Date | null;
  notes: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  role: { code: RoleCode; name: string };
}

interface AssignmentRow {
  id: string;
  officeId: string;
  clientId: string | null;
  workType: AssignmentWorkType;
  gstReturnId: string | null;
  incomeTaxReturnId: string | null;
  clientServiceId: string | null;
  documentRequestId: string | null;
  reminderId: string | null;
  title: string;
  assignedToId: string;
  assignedById: string;
  status: WorkAssignmentStatus;
  dueDate: Date | null;
  notes: string | null;
  staffNotes: string | null;
  reassignedFromId: string | null;
  completedAt: Date | null;
  completedById: string | null;
  createdAt: Date;
  updatedAt: Date;
  client?: { id: string; clientCode: string; name: string } | null;
  assignedTo?: {
    id: string;
    fullName: string;
    employeeCode: string | null;
    designation: string | null;
    role?: { code: RoleCode } | null;
  } | null;
  assignedBy?: { id: string; fullName: string } | null;
  completedBy?: { id: string; fullName: string } | null;
  gstReturn?: {
    id: string;
    returnType: string;
    financialYear: string;
    taxPeriod: string;
    filingStatus: GSTFilingStatus;
  } | null;
  incomeTaxReturn?: {
    id: string;
    returnType: string;
    assessmentYear: string;
    filingStatus: ITRFilingStatus;
  } | null;
  clientService?: {
    id: string;
    serviceNameSnapshot: string;
    serviceReference: string | null;
    filingStatus: ClientServiceStatus;
  } | null;
  documentRequest?: {
    id: string;
    documentName: string;
    category: string;
    status: DocumentRequestStatus;
  } | null;
  reminder?: {
    id: string;
    title: string;
    reminderType: string;
    status: ReminderStatus;
  } | null;
}

const assignmentInclude = {
  client: {
    select: {
      id: true,
      clientCode: true,
      name: true,
    },
  },
  assignedTo: {
    select: {
      id: true,
      fullName: true,
      employeeCode: true,
      designation: true,
      role: { select: { code: true } },
    },
  },
  assignedBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
  completedBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
  gstReturn: {
    select: {
      id: true,
      returnType: true,
      financialYear: true,
      taxPeriod: true,
      filingStatus: true,
    },
  },
  incomeTaxReturn: {
    select: {
      id: true,
      returnType: true,
      assessmentYear: true,
      filingStatus: true,
    },
  },
  clientService: {
    select: {
      id: true,
      serviceNameSnapshot: true,
      serviceReference: true,
      filingStatus: true,
    },
  },
  documentRequest: {
    select: {
      id: true,
      documentName: true,
      category: true,
      status: true,
    },
  },
  reminder: {
    select: {
      id: true,
      title: true,
      reminderType: true,
      status: true,
    },
  },
} as const;

function sanitizeStaffUser(user: StaffUserRow) {
  return {
    id: user.id,
    officeId: user.officeId,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    employeeCode: user.employeeCode,
    designation: user.designation,
    joiningDate: user.joiningDate,
    notes: user.notes,
    role: user.role.code,
    roleName: user.role.name,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function isAssignmentOverdue(
  status: WorkAssignmentStatus,
  dueDate: Date | null,
  startOfToday: Date
): boolean {
  if (!dueDate) return false;
  if (
    status !== WorkAssignmentStatus.PENDING &&
    status !== WorkAssignmentStatus.IN_PROGRESS
  ) {
    return false;
  }
  return dueDate < startOfToday;
}

function sanitizeAssignment(row: AssignmentRow, startOfToday: Date) {
  let targetSummary: string | null = null;
  let underlyingStatus: string | null = null;

  if (row.gstReturn) {
    targetSummary = `${row.gstReturn.returnType} • ${row.gstReturn.taxPeriod} (${row.gstReturn.financialYear})`;
    underlyingStatus = row.gstReturn.filingStatus;
  } else if (row.incomeTaxReturn) {
    targetSummary = `${row.incomeTaxReturn.returnType} • AY ${row.incomeTaxReturn.assessmentYear}`;
    underlyingStatus = row.incomeTaxReturn.filingStatus;
  } else if (row.clientService) {
    targetSummary = `${row.clientService.serviceNameSnapshot}${
      row.clientService.serviceReference
        ? ` (${row.clientService.serviceReference})`
        : ''
    }`;
    underlyingStatus = row.clientService.filingStatus;
  } else if (row.documentRequest) {
    targetSummary = `${row.documentRequest.documentName} (${row.documentRequest.category})`;
    underlyingStatus = row.documentRequest.status;
  } else if (row.reminder) {
    targetSummary = `${row.reminder.title} (${row.reminder.reminderType})`;
    underlyingStatus = row.reminder.status;
  }

  return {
    id: row.id,
    clientId: row.clientId,
    workType: row.workType,
    gstReturnId: row.gstReturnId,
    incomeTaxReturnId: row.incomeTaxReturnId,
    clientServiceId: row.clientServiceId,
    documentRequestId: row.documentRequestId,
    reminderId: row.reminderId,
    title: row.title,
    targetSummary,
    underlyingStatus,
    assignedToId: row.assignedToId,
    assignedToName: row.assignedTo?.fullName ?? null,
    assignedToEmployeeCode: row.assignedTo?.employeeCode ?? null,
    assignedToDesignation: row.assignedTo?.designation ?? null,
    assignedToRole: row.assignedTo?.role?.code ?? null,
    assignedById: row.assignedById,
    assignedByName: row.assignedBy?.fullName ?? null,
    status: row.status,
    dueDate: row.dueDate,
    isOverdue: isAssignmentOverdue(row.status, row.dueDate, startOfToday),
    notes: row.notes,
    staffNotes: row.staffNotes,
    reassignedFromId: row.reassignedFromId,
    completedAt: row.completedAt,
    completedByName: row.completedBy?.fullName ?? null,
    client: row.client
      ? {
          id: row.client.id,
          clientCode: row.client.clientCode,
          name: row.client.name,
        }
      : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function assertOwner(authContext: AuthContext, message: string): void {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError(message);
  }
}

function assertOwnerOrAccountant(authContext: AuthContext, message: string): void {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(message);
  }
}

function assertStaffSelfOrManager(
  authContext: AuthContext,
  targetId: string,
  allowAccountant: boolean
): void {
  if (authContext.role === RoleCode.OWNER) {
    return;
  }
  if (authContext.role === RoleCode.ACCOUNTANT && allowAccountant) {
    return;
  }
  if (authContext.role === RoleCode.STAFF && targetId === authContext.userId) {
    return;
  }
  throw new ForbiddenError('You do not have permission to access this staff record');
}

function isUniqueError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

export async function computeUserWorkload(officeId: string, staffUserId: string) {
  const startOfToday = getStartOfDayInOfficeTz(new Date());

  const [assignments, gstRows, itrRows, svcRows, docReqRows, remRows] =
    await Promise.all([
      prisma.workAssignment.findMany({
        where: {
          officeId,
          assignedToId: staffUserId,
          status: {
            in: [
              WorkAssignmentStatus.PENDING,
              WorkAssignmentStatus.IN_PROGRESS,
              WorkAssignmentStatus.COMPLETED,
            ],
          },
        },
        select: {
          id: true,
          workType: true,
          status: true,
          dueDate: true,
          gstReturnId: true,
          incomeTaxReturnId: true,
          clientServiceId: true,
          documentRequestId: true,
          reminderId: true,
        },
      }),
      prisma.gSTReturn.findMany({
        where: { officeId, assignedToId: staffUserId },
        select: { id: true, filingStatus: true, dueDate: true },
      }),
      prisma.incomeTaxReturn.findMany({
        where: { officeId, assignedToId: staffUserId },
        select: { id: true, filingStatus: true, dueDate: true },
      }),
      prisma.clientService.findMany({
        where: { officeId, assignedToId: staffUserId },
        select: { id: true, filingStatus: true, dueDate: true },
      }),
      prisma.clientDocumentRequest.findMany({
        where: { officeId, assignedToId: staffUserId },
        select: { id: true, status: true, dueDate: true },
      }),
      prisma.reminder.findMany({
        where: { officeId, assignedToId: staffUserId },
        select: { id: true, status: true, dueAt: true },
      }),
    ]);

  const byWorkType: Record<
    AssignmentWorkType,
    { pending: number; inProgress: number; completed: number; overdue: number; total: number }
  > = {
    GST_RETURN: { pending: 0, inProgress: 0, completed: 0, overdue: 0, total: 0 },
    ITR_RETURN: { pending: 0, inProgress: 0, completed: 0, overdue: 0, total: 0 },
    CLIENT_SERVICE: { pending: 0, inProgress: 0, completed: 0, overdue: 0, total: 0 },
    DOCUMENT_REQUEST: { pending: 0, inProgress: 0, completed: 0, overdue: 0, total: 0 },
    REMINDER: { pending: 0, inProgress: 0, completed: 0, overdue: 0, total: 0 },
  };

  const coveredGst = new Set<string>();
  const coveredItr = new Set<string>();
  const coveredSvc = new Set<string>();
  const coveredDoc = new Set<string>();
  const coveredRem = new Set<string>();

  for (const a of assignments) {
    if (a.gstReturnId) coveredGst.add(a.gstReturnId);
    if (a.incomeTaxReturnId) coveredItr.add(a.incomeTaxReturnId);
    if (a.clientServiceId) coveredSvc.add(a.clientServiceId);
    if (a.documentRequestId) coveredDoc.add(a.documentRequestId);
    if (a.reminderId) coveredRem.add(a.reminderId);

    const bucket = byWorkType[a.workType];
    bucket.total += 1;
    if (a.status === WorkAssignmentStatus.PENDING) bucket.pending += 1;
    if (a.status === WorkAssignmentStatus.IN_PROGRESS) bucket.inProgress += 1;
    if (a.status === WorkAssignmentStatus.COMPLETED) bucket.completed += 1;
    if (isAssignmentOverdue(a.status, a.dueDate, startOfToday)) {
      bucket.overdue += 1;
    }
  }

  for (const g of gstRows) {
    if (coveredGst.has(g.id) || g.filingStatus === GSTFilingStatus.NOT_APPLICABLE) continue;
    const bucket = byWorkType.GST_RETURN;
    bucket.total += 1;
    if (g.filingStatus === GSTFilingStatus.FILED) {
      bucket.completed += 1;
    } else if (
      g.filingStatus === GSTFilingStatus.IN_PROGRESS ||
      g.filingStatus === GSTFilingStatus.READY_TO_FILE
    ) {
      bucket.inProgress += 1;
      if (g.dueDate < startOfToday) bucket.overdue += 1;
    } else {
      bucket.pending += 1;
      if (g.dueDate < startOfToday) bucket.overdue += 1;
    }
  }

  for (const itr of itrRows) {
    if (coveredItr.has(itr.id) || itr.filingStatus === ITRFilingStatus.NOT_APPLICABLE) continue;
    const bucket = byWorkType.ITR_RETURN;
    bucket.total += 1;
    if (itr.filingStatus === ITRFilingStatus.FILED) {
      bucket.completed += 1;
    } else if (itr.filingStatus === ITRFilingStatus.NOT_STARTED) {
      bucket.pending += 1;
      if (itr.dueDate < startOfToday) bucket.overdue += 1;
    } else {
      bucket.inProgress += 1;
      if (itr.dueDate < startOfToday) bucket.overdue += 1;
    }
  }

  for (const svc of svcRows) {
    if (
      coveredSvc.has(svc.id) ||
      svc.filingStatus === ClientServiceStatus.CANCELLED ||
      svc.filingStatus === ClientServiceStatus.REJECTED
    ) {
      continue;
    }
    const bucket = byWorkType.CLIENT_SERVICE;
    bucket.total += 1;
    if (svc.filingStatus === ClientServiceStatus.COMPLETED) {
      bucket.completed += 1;
    } else if (svc.filingStatus === ClientServiceStatus.NOT_STARTED) {
      bucket.pending += 1;
      if (svc.dueDate && svc.dueDate < startOfToday) bucket.overdue += 1;
    } else {
      bucket.inProgress += 1;
      if (svc.dueDate && svc.dueDate < startOfToday) bucket.overdue += 1;
    }
  }

  for (const req of docReqRows) {
    if (coveredDoc.has(req.id) || req.status === DocumentRequestStatus.CANCELLED) continue;
    const bucket = byWorkType.DOCUMENT_REQUEST;
    bucket.total += 1;
    if (req.status === DocumentRequestStatus.RECEIVED) {
      bucket.completed += 1;
    } else {
      bucket.pending += 1;
      if (req.dueDate && req.dueDate < startOfToday) bucket.overdue += 1;
    }
  }

  for (const rem of remRows) {
    if (coveredRem.has(rem.id) || rem.status === ReminderStatus.CANCELLED) continue;
    const bucket = byWorkType.REMINDER;
    bucket.total += 1;
    if (rem.status === ReminderStatus.COMPLETED) {
      bucket.completed += 1;
    } else {
      bucket.pending += 1;
      if (rem.dueAt < new Date()) bucket.overdue += 1;
    }
  }

  let pendingCount = 0;
  let inProgressCount = 0;
  let completedCount = 0;
  let overdueCount = 0;
  let totalCount = 0;

  for (const key of Object.keys(byWorkType) as AssignmentWorkType[]) {
    pendingCount += byWorkType[key].pending;
    inProgressCount += byWorkType[key].inProgress;
    completedCount += byWorkType[key].completed;
    overdueCount += byWorkType[key].overdue;
    totalCount += byWorkType[key].total;
  }

  return {
    totalAssigned: totalCount,
    pendingCount,
    inProgressCount,
    openCount: pendingCount + inProgressCount,
    completedCount,
    overdueCount,
    byWorkType,
  };
}

export async function listStaff(authContext: AuthContext, query: ListStaffQuery) {
  assertOwnerOrAccountant(
    authContext,
    'Only office owners and accountants can list staff members'
  );

  const staffRole = await prisma.role.findUnique({
    where: { code: RoleCode.STAFF },
    select: { id: true },
  });

  if (!staffRole) {
    return {
      staff: [],
      summary: { totalStaff: 0, activeStaff: 0, inactiveStaff: 0, pendingAssignments: 0 },
      pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
    };
  }

  const baseWhere: Prisma.UserWhereInput = {
    officeId: authContext.officeId,
    roleId: staffRole.id,
  };

  const filteredWhere: Prisma.UserWhereInput = {
    ...baseWhere,
    ...(typeof query.isActive === 'boolean' ? { isActive: query.isActive } : {}),
    ...(query.designation
      ? { designation: { contains: query.designation } }
      : {}),
    ...(query.search
      ? {
          OR: [
            { fullName: { contains: query.search } },
            { email: { contains: query.search } },
            { employeeCode: { contains: query.search } },
            { designation: { contains: query.search } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [rows, total, totalStaff, activeStaff, pendingAssignments] =
    await Promise.all([
      prisma.user.findMany({
        where: filteredWhere,
        include: { role: true },
        orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
        skip,
        take: query.limit,
      }),
      prisma.user.count({ where: filteredWhere }),
      prisma.user.count({ where: baseWhere }),
      prisma.user.count({ where: { ...baseWhere, isActive: true } }),
      prisma.workAssignment.count({
        where: {
          officeId: authContext.officeId,
          status: {
            in: [WorkAssignmentStatus.PENDING, WorkAssignmentStatus.IN_PROGRESS],
          },
          assignedTo: { role: { code: RoleCode.STAFF } },
        },
      }),
    ]);

  const staffWithWorkload = await Promise.all(
    rows.map(async (u) => {
      const workload = await computeUserWorkload(authContext.officeId, u.id);
      return {
        ...sanitizeStaffUser(u as unknown as StaffUserRow),
        workload: {
          openCount: workload.openCount,
          completedCount: workload.completedCount,
          overdueCount: workload.overdueCount,
        },
      };
    })
  );

  return {
    staff: staffWithWorkload,
    summary: {
      totalStaff,
      activeStaff,
      inactiveStaff: Math.max(0, totalStaff - activeStaff),
      pendingAssignments,
    },
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function createStaffMember(
  authContext: AuthContext,
  input: CreateStaffInput,
  meta: RequestMeta
) {
  assertOwner(authContext, 'Only office owners can create staff accounts');
  await assertCanCreateStaff(authContext.officeId);

  const [existingEmail, existingCode] = await Promise.all([
    prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    }),
    input.employeeCode
      ? prisma.user.findFirst({
          where: {
            officeId: authContext.officeId,
            employeeCode: input.employeeCode,
          },
          select: { id: true },
        })
      : Promise.resolve(null),
  ]);

  if (existingEmail) {
    throw new ConflictError('A user with this email already exists');
  }
  if (existingCode) {
    throw new ConflictError(
      'Another team member in your office already uses this employee code'
    );
  }

  const passwordHash = await hashPassword(input.password);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const staffRole = await ensureRole(tx, RoleCode.STAFF);

      const user = await tx.user.create({
        data: {
          officeId: authContext.officeId,
          roleId: staffRole.id,
          fullName: input.fullName,
          email: input.email,
          phone: input.phone ?? null,
          employeeCode: input.employeeCode ?? null,
          designation: input.designation ?? null,
          joiningDate: input.joiningDate ?? null,
          notes: input.notes ?? null,
          passwordHash,
          isActive: true,
        },
        include: { role: true },
      });

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'STAFF_CREATED',
        targetType: 'User',
        targetId: user.id,
        metadata: {
          role: RoleCode.STAFF,
          employeeCode: user.employeeCode,
          designation: user.designation,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return user;
    });

    return sanitizeStaffUser(created as unknown as StaffUserRow);
  } catch (err) {
    if (isUniqueError(err)) {
      throw new ConflictError(
        'Email or employee code already exists in your office'
      );
    }
    throw err;
  }
}

export async function getOwnStaffPortalProfile(authContext: AuthContext) {
  const user = await prisma.user.findFirst({
    where: {
      id: authContext.userId,
      officeId: authContext.officeId,
    },
    include: {
      role: true,
      office: {
        select: {
          id: true,
          name: true,
          code: true,
          email: true,
          phone: true,
          address: true,
        },
      },
    },
  });

  if (!user) {
    throw new NotFoundError('User profile not found');
  }

  const todayKey = getDateKeyInTimezone(new Date());
  const monthPrefix = todayKey.slice(0, 7);

  const [workload, monthAttendances, todayAttendance] = await Promise.all([
    computeUserWorkload(authContext.officeId, user.id),
    prisma.staffAttendance.findMany({
      where: {
        officeId: authContext.officeId,
        staffUserId: user.id,
        attendanceDateKey: { startsWith: `${monthPrefix}-` },
      },
      select: { status: true },
    }),
    prisma.staffAttendance.findFirst({
      where: {
        officeId: authContext.officeId,
        staffUserId: user.id,
        attendanceDateKey: todayKey,
      },
      select: {
        id: true,
        attendanceDateKey: true,
        status: true,
        checkInAt: true,
        checkOutAt: true,
      },
    }),
  ]);

  const attendanceSummary = {
    month: monthPrefix,
    presentDays: monthAttendances.filter((a) => a.status === AttendanceStatus.PRESENT).length,
    absentDays: monthAttendances.filter((a) => a.status === AttendanceStatus.ABSENT).length,
    halfDays: monthAttendances.filter((a) => a.status === AttendanceStatus.HALF_DAY).length,
    leaveDays: monthAttendances.filter((a) => a.status === AttendanceStatus.LEAVE).length,
    todayStatus: todayAttendance?.status ?? null,
    todayAttendance,
  };

  return {
    staff: sanitizeStaffUser(user as unknown as StaffUserRow),
    office: user.office,
    workload,
    attendanceSummary,
  };
}

async function findOfficeStaffMember(
  officeId: string,
  staffId: string
): Promise<StaffUserRow> {
  const user = await prisma.user.findFirst({
    where: {
      id: staffId,
      officeId,
    },
    include: { role: true },
  });

  if (!user) {
    throw new NotFoundError('Staff member not found in your office');
  }

  if (user.role.code !== RoleCode.STAFF) {
    throw new ForbiddenError(
      'Owner and Accountant accounts cannot be viewed or modified via staff endpoints'
    );
  }

  return user as unknown as StaffUserRow;
}

export async function getStaffById(
  authContext: AuthContext,
  staffId: string
) {
  assertStaffSelfOrManager(authContext, staffId, true);

  const user = await findOfficeStaffMember(authContext.officeId, staffId);
  const workload = await computeUserWorkload(authContext.officeId, user.id);

  return {
    staff: sanitizeStaffUser(user),
    workload,
  };
}

export async function updateStaffMember(
  authContext: AuthContext,
  staffId: string,
  input: UpdateStaffInput,
  meta: RequestMeta
) {
  assertOwner(authContext, 'Only office owners can edit staff profiles');
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating staff profiles'
  );

  const existing = await findOfficeStaffMember(authContext.officeId, staffId);

  if (input.employeeCode !== undefined && input.employeeCode !== null) {
    const dup = await prisma.user.findFirst({
      where: {
        officeId: authContext.officeId,
        employeeCode: input.employeeCode,
        id: { not: existing.id },
      },
      select: { id: true },
    });
    if (dup) {
      throw new ConflictError(
        'Another team member in your office already uses this employee code'
      );
    }
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: existing.id },
        data: {
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.employeeCode !== undefined
            ? { employeeCode: input.employeeCode }
            : {}),
          ...(input.designation !== undefined
            ? { designation: input.designation }
            : {}),
          ...(input.joiningDate !== undefined
            ? { joiningDate: input.joiningDate }
            : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
        include: { role: true },
      });

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'STAFF_UPDATED',
        targetType: 'User',
        targetId: row.id,
        metadata: {
          updatedFields: Object.keys(input),
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return row;
    });

    return sanitizeStaffUser(updated as unknown as StaffUserRow);
  } catch (err) {
    if (isUniqueError(err)) {
      throw new ConflictError('Employee code already in use in your office');
    }
    throw err;
  }
}

export async function updateStaffMemberStatus(
  authContext: AuthContext,
  staffId: string,
  isActive: boolean,
  meta: RequestMeta
) {
  assertOwner(authContext, 'Only office owners can activate or deactivate staff');

  if (staffId === authContext.userId) {
    throw new BadRequestError('You cannot change your own active status');
  }

  const existing = await findOfficeStaffMember(authContext.officeId, staffId);

  if (isActive && !existing.isActive) {
    await assertCanCreateStaff(authContext.officeId);
  } else {
    await assertSubscriptionAllowsWrite(
      authContext.officeId,
      'updating staff status'
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.user.update({
      where: { id: existing.id },
      data: { isActive },
      include: { role: true },
    });

    if (!isActive) {
      await tx.refreshToken.updateMany({
        where: {
          officeId: authContext.officeId,
          userId: existing.id,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'STAFF_STATUS_UPDATED',
      targetType: 'User',
      targetId: existing.id,
      metadata: { isActive },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  return sanitizeStaffUser(updated as unknown as StaffUserRow);
}

export async function getStaffWorkload(
  authContext: AuthContext,
  staffId: string
) {
  assertStaffSelfOrManager(authContext, staffId, true);

  const target = await prisma.user.findFirst({
    where: { id: staffId, officeId: authContext.officeId },
    include: { role: true },
  });

  if (!target) {
    throw new NotFoundError('Staff member not found in your office');
  }
  if (
    target.role.code !== RoleCode.STAFF &&
    target.id !== authContext.userId &&
    authContext.role !== RoleCode.OWNER
  ) {
    throw new ForbiddenError('Cannot inspect this user workload');
  }

  const workload = await computeUserWorkload(authContext.officeId, target.id);
  return {
    staffId: target.id,
    fullName: target.fullName,
    employeeCode: target.employeeCode,
    designation: target.designation,
    role: target.role.code,
    workload,
  };
}

async function resolveAssignmentTarget(
  tx: Prisma.TransactionClient,
  officeId: string,
  input: CreateWorkAssignmentInput
): Promise<{
  clientId: string | null;
  defaultTitle: string;
  defaultDueDate: Date | null;
  targetFilterWhere: Prisma.WorkAssignmentWhereInput;
}> {
  if (input.workType === AssignmentWorkType.GST_RETURN && input.gstReturnId) {
    const ret = await tx.gSTReturn.findFirst({
      where: { id: input.gstReturnId, officeId },
      include: { client: { select: { name: true } } },
    });
    if (!ret) {
      throw new NotFoundError('GST return not found in your office');
    }
    if (input.clientId && input.clientId !== ret.clientId) {
      throw new BadRequestError('GST return does not belong to selected client');
    }
    return {
      clientId: ret.clientId,
      defaultTitle: `${ret.returnType} (${ret.taxPeriod} ${ret.financialYear}) - ${ret.client.name}`,
      defaultDueDate: ret.dueDate,
      targetFilterWhere: { gstReturnId: ret.id },
    };
  }

  if (input.workType === AssignmentWorkType.ITR_RETURN && input.incomeTaxReturnId) {
    const itr = await tx.incomeTaxReturn.findFirst({
      where: { id: input.incomeTaxReturnId, officeId },
      include: { client: { select: { name: true } } },
    });
    if (!itr) {
      throw new NotFoundError('ITR record not found in your office');
    }
    if (input.clientId && input.clientId !== itr.clientId) {
      throw new BadRequestError('ITR record does not belong to selected client');
    }
    return {
      clientId: itr.clientId,
      defaultTitle: `${itr.returnType} (AY ${itr.assessmentYear}) - ${itr.client.name}`,
      defaultDueDate: itr.dueDate,
      targetFilterWhere: { incomeTaxReturnId: itr.id },
    };
  }

  if (input.workType === AssignmentWorkType.CLIENT_SERVICE && input.clientServiceId) {
    const svc = await tx.clientService.findFirst({
      where: { id: input.clientServiceId, officeId },
      include: { client: { select: { name: true } } },
    });
    if (!svc) {
      throw new NotFoundError('Client service not found in your office');
    }
    if (input.clientId && input.clientId !== svc.clientId) {
      throw new BadRequestError('Client service does not belong to selected client');
    }
    return {
      clientId: svc.clientId,
      defaultTitle: `${svc.serviceNameSnapshot} - ${svc.client.name}`,
      defaultDueDate: svc.dueDate,
      targetFilterWhere: { clientServiceId: svc.id },
    };
  }

  if (input.workType === AssignmentWorkType.DOCUMENT_REQUEST && input.documentRequestId) {
    const docReq = await tx.clientDocumentRequest.findFirst({
      where: { id: input.documentRequestId, officeId },
      include: { client: { select: { name: true } } },
    });
    if (!docReq) {
      throw new NotFoundError('Document request not found in your office');
    }
    if (input.clientId && input.clientId !== docReq.clientId) {
      throw new BadRequestError('Document request does not belong to selected client');
    }
    return {
      clientId: docReq.clientId,
      defaultTitle: `Doc Req: ${docReq.documentName} - ${docReq.client.name}`,
      defaultDueDate: docReq.dueDate,
      targetFilterWhere: { documentRequestId: docReq.id },
    };
  }

  if (input.workType === AssignmentWorkType.REMINDER && input.reminderId) {
    const rem = await tx.reminder.findFirst({
      where: { id: input.reminderId, officeId },
      select: { id: true, clientId: true, title: true, dueAt: true },
    });
    if (!rem) {
      throw new NotFoundError('Reminder not found in your office');
    }
    if (input.clientId && rem.clientId && input.clientId !== rem.clientId) {
      throw new BadRequestError('Reminder does not belong to selected client');
    }
    return {
      clientId: rem.clientId ?? input.clientId ?? null,
      defaultTitle: rem.title,
      defaultDueDate: rem.dueAt,
      targetFilterWhere: { reminderId: rem.id },
    };
  }

  throw new BadRequestError('Invalid work assignment target');
}

async function syncTargetAssignedToId(
  tx: Prisma.TransactionClient,
  officeId: string,
  target: {
    workType: AssignmentWorkType;
    gstReturnId: string | null;
    incomeTaxReturnId: string | null;
    clientServiceId: string | null;
    documentRequestId: string | null;
    reminderId: string | null;
  },
  assignedToId: string
): Promise<void> {
  if (target.workType === AssignmentWorkType.GST_RETURN && target.gstReturnId) {
    await tx.gSTReturn.updateMany({
      where: { id: target.gstReturnId, officeId },
      data: { assignedToId },
    });
  } else if (
    target.workType === AssignmentWorkType.ITR_RETURN &&
    target.incomeTaxReturnId
  ) {
    await tx.incomeTaxReturn.updateMany({
      where: { id: target.incomeTaxReturnId, officeId },
      data: { assignedToId },
    });
  } else if (
    target.workType === AssignmentWorkType.CLIENT_SERVICE &&
    target.clientServiceId
  ) {
    await tx.clientService.updateMany({
      where: { id: target.clientServiceId, officeId },
      data: { assignedToId },
    });
  } else if (
    target.workType === AssignmentWorkType.DOCUMENT_REQUEST &&
    target.documentRequestId
  ) {
    await tx.clientDocumentRequest.updateMany({
      where: { id: target.documentRequestId, officeId },
      data: { assignedToId },
    });
  } else if (target.workType === AssignmentWorkType.REMINDER && target.reminderId) {
    await tx.reminder.updateMany({
      where: { id: target.reminderId, officeId },
      data: { assignedToId },
    });
  }
}

async function verifyAssignableOfficeUser(
  tx: Prisma.TransactionClient,
  officeId: string,
  userId: string
) {
  const user = await tx.user.findFirst({
    where: { id: userId, officeId },
    include: { role: true },
  });
  if (!user) {
    throw new NotFoundError('Assignee user not found in your office');
  }
  if (!user.isActive) {
    throw new BadRequestError('Cannot assign work to an inactive team member');
  }
  return user;
}

export async function createWorkAssignment(
  authContext: AuthContext,
  input: CreateWorkAssignmentInput,
  meta: RequestMeta
) {
  assertOwnerOrAccountant(
    authContext,
    'Only office owners and accountants can assign work'
  );
  await assertSubscriptionAllowsWrite(authContext.officeId, 'assigning work');

  const created = await prisma.$transaction(async (tx) => {
    const assignee = await verifyAssignableOfficeUser(
      tx,
      authContext.officeId,
      input.assignedToId
    );

    const target = await resolveAssignmentTarget(tx, authContext.officeId, input);

    const previousActive = await tx.workAssignment.findFirst({
      where: {
        officeId: authContext.officeId,
        ...target.targetFilterWhere,
        status: {
          in: [WorkAssignmentStatus.PENDING, WorkAssignmentStatus.IN_PROGRESS],
        },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    if (previousActive) {
      await tx.workAssignment.update({
        where: { id: previousActive.id },
        data: { status: WorkAssignmentStatus.REASSIGNED },
      });
    }

    await syncTargetAssignedToId(
      tx,
      authContext.officeId,
      {
        workType: input.workType,
        gstReturnId: input.gstReturnId ?? null,
        incomeTaxReturnId: input.incomeTaxReturnId ?? null,
        clientServiceId: input.clientServiceId ?? null,
        documentRequestId: input.documentRequestId ?? null,
        reminderId: input.reminderId ?? null,
      },
      assignee.id
    );

    const row = await tx.workAssignment.create({
      data: {
        officeId: authContext.officeId,
        clientId: target.clientId,
        workType: input.workType,
        gstReturnId: input.gstReturnId ?? null,
        incomeTaxReturnId: input.incomeTaxReturnId ?? null,
        clientServiceId: input.clientServiceId ?? null,
        documentRequestId: input.documentRequestId ?? null,
        reminderId: input.reminderId ?? null,
        title: (input.title ?? target.defaultTitle).slice(0, 180),
        assignedToId: assignee.id,
        assignedById: authContext.userId,
        status: WorkAssignmentStatus.PENDING,
        dueDate: input.dueDate ?? target.defaultDueDate ?? null,
        notes: input.notes ?? null,
        reassignedFromId: previousActive?.id ?? null,
      },
      include: assignmentInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: previousActive ? 'WORK_REASSIGNED' : 'WORK_ASSIGNED',
      targetType: 'WorkAssignment',
      targetId: row.id,
      metadata: {
        workType: row.workType,
        assignedToId: assignee.id,
        previousAssignmentId: previousActive?.id ?? null,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  return sanitizeAssignment(
    created as unknown as AssignmentRow,
    getStartOfDayInOfficeTz(new Date())
  );
}

export async function reassignWorkAssignment(
  authContext: AuthContext,
  assignmentId: string,
  input: ReassignWorkAssignmentInput,
  meta: RequestMeta
) {
  assertOwnerOrAccountant(
    authContext,
    'Only office owners and accountants can reassign work'
  );
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'reassigning work assignments'
  );

  const created = await prisma.$transaction(async (tx) => {
    const existing = await tx.workAssignment.findFirst({
      where: { id: assignmentId, officeId: authContext.officeId },
    });
    if (!existing) {
      throw new NotFoundError('Work assignment not found in your office');
    }
    if (
      existing.status === WorkAssignmentStatus.REASSIGNED ||
      existing.status === WorkAssignmentStatus.CANCELLED
    ) {
      throw new BadRequestError(
        `Cannot reassign an assignment with status ${existing.status}`
      );
    }

    const assignee = await verifyAssignableOfficeUser(
      tx,
      authContext.officeId,
      input.assignedToId
    );

    if (assignee.id === existing.assignedToId) {
      throw new BadRequestError('Assignment is already assigned to this user');
    }

    await tx.workAssignment.update({
      where: { id: existing.id },
      data: { status: WorkAssignmentStatus.REASSIGNED },
    });

    await syncTargetAssignedToId(
      tx,
      authContext.officeId,
      {
        workType: existing.workType,
        gstReturnId: existing.gstReturnId,
        incomeTaxReturnId: existing.incomeTaxReturnId,
        clientServiceId: existing.clientServiceId,
        documentRequestId: existing.documentRequestId,
        reminderId: existing.reminderId,
      },
      assignee.id
    );

    const row = await tx.workAssignment.create({
      data: {
        officeId: authContext.officeId,
        clientId: existing.clientId,
        workType: existing.workType,
        gstReturnId: existing.gstReturnId,
        incomeTaxReturnId: existing.incomeTaxReturnId,
        clientServiceId: existing.clientServiceId,
        documentRequestId: existing.documentRequestId,
        reminderId: existing.reminderId,
        title: existing.title,
        assignedToId: assignee.id,
        assignedById: authContext.userId,
        status: WorkAssignmentStatus.PENDING,
        dueDate:
          input.dueDate !== undefined ? input.dueDate : existing.dueDate,
        notes: input.notes !== undefined ? input.notes : existing.notes,
        reassignedFromId: existing.id,
      },
      include: assignmentInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'WORK_REASSIGNED',
      targetType: 'WorkAssignment',
      targetId: row.id,
      metadata: {
        previousAssignmentId: existing.id,
        fromUserId: existing.assignedToId,
        toUserId: assignee.id,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  return sanitizeAssignment(
    created as unknown as AssignmentRow,
    getStartOfDayInOfficeTz(new Date())
  );
}

export async function updateWorkAssignmentStatus(
  authContext: AuthContext,
  assignmentId: string,
  input: UpdateWorkAssignmentStatusInput,
  meta: RequestMeta
) {
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating work assignment status'
  );
  const existing = await prisma.workAssignment.findFirst({
    where: {
      id: assignmentId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('Work assignment not found in your office');
  }

  if (existing.status === WorkAssignmentStatus.REASSIGNED) {
    throw new BadRequestError('Historical reassigned records cannot be modified');
  }

  if (authContext.role === RoleCode.STAFF) {
    if (existing.assignedToId !== authContext.userId) {
      throw new ForbiddenError('You can only update your own assigned work');
    }
    if (
      input.status !== WorkAssignmentStatus.IN_PROGRESS &&
      input.status !== WorkAssignmentStatus.COMPLETED
    ) {
      throw new ForbiddenError(
        'Staff can only mark assigned work as IN_PROGRESS or COMPLETED'
      );
    }
    if (input.dueDate !== undefined || input.notes !== undefined) {
      throw new ForbiddenError(
        'Staff can only update progress status and staffNotes'
      );
    }
  } else {
    assertOwnerOrAccountant(
      authContext,
      'You do not have permission to update this assignment'
    );
  }

  // Explicitly update ONLY the WorkAssignment record; never auto-mark GST/ITR as FILED.
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.workAssignment.update({
      where: { id: existing.id },
      data: {
        status: input.status,
        completedAt:
          input.status === WorkAssignmentStatus.COMPLETED
            ? existing.completedAt ?? new Date()
            : null,
        completedById:
          input.status === WorkAssignmentStatus.COMPLETED
            ? authContext.userId
            : null,
        ...(input.staffNotes !== undefined ? { staffNotes: input.staffNotes } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
      },
      include: assignmentInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'ASSIGNMENT_STATUS_UPDATED',
      targetType: 'WorkAssignment',
      targetId: row.id,
      metadata: {
        previousStatus: existing.status,
        newStatus: row.status,
        workType: row.workType,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  return sanitizeAssignment(
    updated as unknown as AssignmentRow,
    getStartOfDayInOfficeTz(new Date())
  );
}

export async function listWorkAssignments(
  authContext: AuthContext,
  query: ListWorkAssignmentsQuery
) {
  if (authContext.role === RoleCode.STAFF) {
    if (query.staffId && query.staffId !== authContext.userId) {
      throw new ForbiddenError('Staff can only view their own assignments');
    }
  } else {
    assertOwnerOrAccountant(
      authContext,
      'Only authorized office members can view assignments'
    );
  }

  const effectiveStaffId =
    authContext.role === RoleCode.STAFF ? authContext.userId : query.staffId;
  const startOfToday = getStartOfDayInOfficeTz(new Date());

  const statusFilter: Prisma.WorkAssignmentWhereInput['status'] = query.status
    ? query.status
    : query.includeHistory
      ? undefined
      : { not: WorkAssignmentStatus.REASSIGNED };

  const where: Prisma.WorkAssignmentWhereInput = {
    officeId: authContext.officeId,
    ...(effectiveStaffId ? { assignedToId: effectiveStaffId } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.workType ? { workType: query.workType } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(query.overdue
      ? {
          status: {
            in: [WorkAssignmentStatus.PENDING, WorkAssignmentStatus.IN_PROGRESS],
          },
          dueDate: { lt: startOfToday },
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search } },
            { client: { name: { contains: query.search } } },
            { client: { clientCode: { contains: query.search } } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    prisma.workAssignment.findMany({
      where,
      include: assignmentInclude,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.workAssignment.count({ where }),
  ]);

  return {
    assignments: rows.map((row) =>
      sanitizeAssignment(row as unknown as AssignmentRow, startOfToday)
    ),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getStaffAssignments(
  authContext: AuthContext,
  staffId: string,
  query: ListWorkAssignmentsQuery
) {
  assertStaffSelfOrManager(authContext, staffId, true);

  const user = await prisma.user.findFirst({
    where: { id: staffId, officeId: authContext.officeId },
    include: { role: true },
  });
  if (!user) {
    throw new NotFoundError('Staff member not found in your office');
  }
  if (user.role.code !== RoleCode.STAFF && user.id !== authContext.userId) {
    throw new ForbiddenError('Cannot view assignments via staff endpoint');
  }

  return listWorkAssignments(authContext, {
    ...query,
    staffId: user.id,
  });
}

export async function getStaffAttendance(
  authContext: AuthContext,
  staffId: string,
  query: StaffAttendanceQuery
) {
  assertStaffSelfOrManager(authContext, staffId, false);

  const user = await prisma.user.findFirst({
    where: { id: staffId, officeId: authContext.officeId },
    include: { role: true },
  });
  if (!user) {
    throw new NotFoundError('Staff member not found in your office');
  }

  const targetMonth = query.month ?? getDateKeyInTimezone(new Date()).slice(0, 7);
  const where: Prisma.StaffAttendanceWhereInput = {
    officeId: authContext.officeId,
    staffUserId: user.id,
    attendanceDateKey: { startsWith: `${targetMonth}-` },
  };

  const skip = (query.page - 1) * query.limit;
  const [records, total, allMonthRecords] = await Promise.all([
    prisma.staffAttendance.findMany({
      where,
      include: {
        markedBy: { select: { id: true, fullName: true } },
      },
      orderBy: [{ attendanceDateKey: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.staffAttendance.count({ where }),
    prisma.staffAttendance.findMany({
      where,
      select: { status: true },
    }),
  ]);

  const summary = {
    month: targetMonth,
    presentDays: allMonthRecords.filter((r) => r.status === AttendanceStatus.PRESENT).length,
    absentDays: allMonthRecords.filter((r) => r.status === AttendanceStatus.ABSENT).length,
    halfDays: allMonthRecords.filter((r) => r.status === AttendanceStatus.HALF_DAY).length,
    leaveDays: allMonthRecords.filter((r) => r.status === AttendanceStatus.LEAVE).length,
    totalMarkedDays: allMonthRecords.length,
  };

  return {
    staff: {
      id: user.id,
      fullName: user.fullName,
      employeeCode: user.employeeCode,
      designation: user.designation,
    },
    summary,
    records: records.map((r) => ({
      id: r.id,
      staffUserId: r.staffUserId,
      attendanceDate: r.attendanceDateKey,
      status: r.status,
      checkInAt: r.checkInAt,
      checkOutAt: r.checkOutAt,
      notes: r.notes,
      markedByName: r.markedBy.fullName,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}
