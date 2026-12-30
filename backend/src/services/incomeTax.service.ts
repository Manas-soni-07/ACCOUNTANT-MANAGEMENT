import {
  ITREVerificationStatus,
  ITRFilingNature,
  ITRFilingStatus,
  ITRReturnType,
  Prisma,
  RoleCode,
} from '../generated/prisma';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import { getStartOfDayInOfficeTz } from '../utils/timezone';
import {
  CreateITRInput,
  isMatchingAssessmentYear,
  ListITRQuery,
  OverdueITRQuery,
  UpcomingITRQuery,
  UpdateITRInput,
  UpdateITRStatusInput,
  UpdateITRVerificationInput,
} from '../validators/incomeTax.validator';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import { assertSubscriptionAllowsWrite } from './subscription.service';

const OPEN_FILING_STATUSES: ITRFilingStatus[] = [
  ITRFilingStatus.NOT_STARTED,
  ITRFilingStatus.IN_PROGRESS,
  ITRFilingStatus.INFORMATION_PENDING,
  ITRFilingStatus.READY_TO_FILE,
];

function assertCanAccessITR(authContext: AuthContext): void {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(
      'Only office owners and accountants can access Income Tax management'
    );
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

function getStartOfTodayInOfficeTz(): Date {
  return getStartOfDayInOfficeTz(new Date());
}

interface ITRWithRelations {
  id: string;
  officeId: string;
  clientId: string;
  returnType: ITRReturnType;
  financialYear: string;
  assessmentYear: string;
  filingNature: ITRFilingNature;
  revisionNumber: number;
  filingStatus: ITRFilingStatus;
  dueDate: Date;
  assignedToId: string | null;
  filingDate: Date | null;
  acknowledgementNumber: string | null;
  eVerificationStatus: ITREVerificationStatus;
  eVerificationDate: Date | null;
  notes: string | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
  client?: {
    id: string;
    clientCode: string;
    name: string;
    mobile: string;
    panNumber: string | null;
    clientType: string;
  } | null;
  assignedTo?: {
    id: string;
    fullName: string;
  } | null;
  createdBy?: {
    id: string;
    fullName: string;
  } | null;
}

const itrInclude = {
  client: {
    select: {
      id: true,
      clientCode: true,
      name: true,
      mobile: true,
      panNumber: true,
      clientType: true,
    },
  },
  assignedTo: {
    select: {
      id: true,
      fullName: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
} as const;

function sanitizeITR(record: ITRWithRelations) {
  const startOfToday = getStartOfTodayInOfficeTz();
  const isOverdue =
    record.dueDate < startOfToday &&
    OPEN_FILING_STATUSES.includes(record.filingStatus);

  return {
    id: record.id,
    officeId: record.officeId,
    clientId: record.clientId,
    returnType: record.returnType,
    financialYear: record.financialYear,
    assessmentYear: record.assessmentYear,
    filingNature: record.filingNature,
    revisionNumber:
      record.filingNature === ITRFilingNature.REVISED ||
      record.revisionNumber > 0
        ? record.revisionNumber
        : null,
    filingStatus: record.filingStatus,
    dueDate: record.dueDate,
    assignedToId: record.assignedToId,
    assignedToName: record.assignedTo?.fullName ?? null,
    filingDate: record.filingDate,
    acknowledgementNumber: record.acknowledgementNumber,
    eVerificationStatus: record.eVerificationStatus,
    eVerificationDate: record.eVerificationDate,
    notes: record.notes,
    isOverdue,
    createdById: record.createdById,
    createdByName: record.createdBy?.fullName ?? null,
    client: record.client
      ? {
          id: record.client.id,
          clientCode: record.client.clientCode,
          name: record.client.name,
          mobile: record.client.mobile,
          panNumber: record.client.panNumber,
          clientType: record.client.clientType,
        }
      : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

async function verifyOfficeAssignee(
  officeId: string,
  assignedToId: string
): Promise<void> {
  const assignee = await prisma.user.findFirst({
    where: {
      id: assignedToId,
      officeId,
    },
    include: {
      role: true,
    },
  });

  if (!assignee) {
    throw new NotFoundError('Assigned team member not found in your office');
  }
  if (!assignee.isActive) {
    throw new BadRequestError(
      'Cannot assign ITR return to an inactive team member'
    );
  }
  if (
    assignee.role.code !== RoleCode.OWNER &&
    assignee.role.code !== RoleCode.ACCOUNTANT
  ) {
    throw new BadRequestError(
      'ITR returns can only be assigned to an Owner or Accountant'
    );
  }
}

export async function listITRAssignees(authContext: AuthContext) {
  assertCanAccessITR(authContext);

  const users = await prisma.user.findMany({
    where: {
      officeId: authContext.officeId,
      isActive: true,
      role: {
        code: {
          in: [RoleCode.OWNER, RoleCode.ACCOUNTANT],
        },
      },
    },
    include: {
      role: true,
    },
    orderBy: [{ fullName: 'asc' }],
  });

  return users.map((u) => ({
    id: u.id,
    fullName: u.fullName,
    role: u.role.code,
  }));
}

export async function createITR(
  authContext: AuthContext,
  input: CreateITRInput,
  meta: RequestMeta
) {
  assertCanAccessITR(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'creating income tax returns'
  );

  const client = await prisma.client.findFirst({
    where: {
      id: input.clientId,
      officeId: authContext.officeId,
    },
    select: { id: true },
  });

  if (!client) {
    throw new NotFoundError('Client not found in your office');
  }

  if (input.assignedToId) {
    await verifyOfficeAssignee(authContext.officeId, input.assignedToId);
  }

  const filingNature = input.filingNature as ITRFilingNature;
  const revisionNumber =
    filingNature === ITRFilingNature.REVISED
      ? (input.revisionNumber ?? 1)
      : filingNature === ITRFilingNature.UPDATED
        ? (input.revisionNumber ?? 0)
        : 0;

  const duplicate = await prisma.incomeTaxReturn.findFirst({
    where: {
      officeId: authContext.officeId,
      clientId: client.id,
      assessmentYear: input.assessmentYear,
      filingNature,
      revisionNumber,
    },
    select: { id: true },
  });

  if (duplicate) {
    throw new ConflictError(
      filingNature === ITRFilingNature.REVISED
        ? `Revised ITR (Revision #${revisionNumber}) already exists for this client and assessment year`
        : `A ${filingNature} ITR already exists for this client and assessment year`
    );
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.incomeTaxReturn.create({
        data: {
          officeId: authContext.officeId,
          clientId: client.id,
          createdById: authContext.userId,
          returnType: input.returnType as ITRReturnType,
          financialYear: input.financialYear,
          assessmentYear: input.assessmentYear,
          filingNature,
          revisionNumber,
          filingStatus: ITRFilingStatus.NOT_STARTED,
          dueDate: input.dueDate,
          assignedToId: input.assignedToId ?? null,
          eVerificationStatus: ITREVerificationStatus.NOT_STARTED,
          notes: input.notes ?? null,
        },
        include: itrInclude,
      });

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'ITR_CREATED',
        targetType: 'IncomeTaxReturn',
        targetId: record.id,
        metadata: {
          clientId: record.clientId,
          returnType: record.returnType,
          assessmentYear: record.assessmentYear,
          filingNature: record.filingNature,
          revisionNumber: record.revisionNumber,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return record;
    });

    return sanitizeITR(created);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'An ITR record with this assessment year, filing nature, and revision already exists for this client'
      );
    }
    throw err;
  }
}

export async function listITRs(
  authContext: AuthContext,
  query: ListITRQuery
) {
  assertCanAccessITR(authContext);

  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const skip = (page - 1) * limit;

  const where: Prisma.IncomeTaxReturnWhereInput = {
    officeId: authContext.officeId,
    ...(query.assessmentYear ? { assessmentYear: query.assessmentYear } : {}),
    ...(query.financialYear ? { financialYear: query.financialYear } : {}),
    ...(query.returnType
      ? { returnType: query.returnType as ITRReturnType }
      : {}),
    ...(query.filingNature
      ? { filingNature: query.filingNature as ITRFilingNature }
      : {}),
    ...(query.filingStatus
      ? { filingStatus: query.filingStatus as ITRFilingStatus }
      : query.pendingOnly
        ? { filingStatus: { in: OPEN_FILING_STATUSES } }
        : {}),
    ...(query.eVerificationStatus
      ? {
          eVerificationStatus:
            query.eVerificationStatus as ITREVerificationStatus,
        }
      : {}),
    ...(query.assignedToId ? { assignedToId: query.assignedToId } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
  };

  if (query.search) {
    const searchUpper = query.search.toUpperCase();
    where.OR = [
      { acknowledgementNumber: { contains: query.search } },
      { client: { name: { contains: query.search } } },
      { client: { panNumber: { contains: searchUpper } } },
      { client: { clientCode: { contains: searchUpper } } },
    ];
  }

  const [total, records] = await Promise.all([
    prisma.incomeTaxReturn.count({ where }),
    prisma.incomeTaxReturn.findMany({
      where,
      include: itrInclude,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      skip,
      take: limit,
    }),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    returns: records.map(sanitizeITR),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}

export async function getITRById(authContext: AuthContext, returnId: string) {
  assertCanAccessITR(authContext);

  const record = await prisma.incomeTaxReturn.findFirst({
    where: {
      id: returnId,
      officeId: authContext.officeId,
    },
    include: itrInclude,
  });

  if (!record) {
    throw new NotFoundError('Income Tax return not found in your office');
  }

  return sanitizeITR(record);
}

export async function updateITR(
  authContext: AuthContext,
  returnId: string,
  input: UpdateITRInput,
  meta: RequestMeta
) {
  assertCanAccessITR(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating income tax returns'
  );

  const existing = await prisma.incomeTaxReturn.findFirst({
    where: {
      id: returnId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('Income Tax return not found in your office');
  }

  const nextFinancialYear = input.financialYear ?? existing.financialYear;
  const nextAssessmentYear = input.assessmentYear ?? existing.assessmentYear;
  if (!isMatchingAssessmentYear(nextFinancialYear, nextAssessmentYear)) {
    throw new BadRequestError(
      'Assessment year must immediately follow financial year (e.g. FY 2024-25 -> AY 2025-26)'
    );
  }

  const nextNature = (input.filingNature ?? existing.filingNature) as ITRFilingNature;
  let nextRevisionNumber =
    input.revisionNumber !== undefined
      ? input.revisionNumber
      : existing.revisionNumber;

  if (nextNature === ITRFilingNature.REVISED) {
    if (input.revisionNumber !== undefined && input.revisionNumber < 1) {
      throw new BadRequestError(
        'Revision number must be at least 1 for revised returns'
      );
    }
    if (nextRevisionNumber < 1) {
      nextRevisionNumber = 1;
    }
  } else if (
    nextNature === ITRFilingNature.ORIGINAL ||
    nextNature === ITRFilingNature.BELATED
  ) {
    if (input.revisionNumber !== undefined && input.revisionNumber > 0) {
      throw new BadRequestError(
        'Revision number is only applicable for REVISED or UPDATED returns'
      );
    }
    nextRevisionNumber = 0;
  }

  const nextStatus = (input.filingStatus ?? existing.filingStatus) as ITRFilingStatus;
  const nextFilingDate =
    input.filingDate !== undefined ? input.filingDate : existing.filingDate;
  const nextAck =
    input.acknowledgementNumber !== undefined
      ? input.acknowledgementNumber
      : existing.acknowledgementNumber;

  if (nextStatus === ITRFilingStatus.FILED) {
    if (!nextFilingDate) {
      throw new BadRequestError('Filing date is required when ITR is FILED');
    }
    if (!nextAck) {
      throw new BadRequestError(
        '15-digit acknowledgement number is required when ITR is FILED'
      );
    }
    if (input.confirmFiled === false) {
      throw new BadRequestError(
        'Explicit confirmation is required to mark ITR as FILED'
      );
    }
  }

  const nextEVerifStatus = (input.eVerificationStatus ??
    existing.eVerificationStatus) as ITREVerificationStatus;
  const nextEVerifDate =
    input.eVerificationDate !== undefined
      ? input.eVerificationDate
      : existing.eVerificationDate;

  if (nextEVerifStatus === ITREVerificationStatus.VERIFIED) {
    if (nextStatus !== ITRFilingStatus.FILED) {
      throw new BadRequestError(
        'Only a FILED return can be marked as e-verified'
      );
    }
    if (!nextEVerifDate) {
      throw new BadRequestError(
        'E-verification date is required when status is VERIFIED'
      );
    }
    if (nextFilingDate && nextEVerifDate < nextFilingDate) {
      throw new BadRequestError(
        'E-verification date cannot be earlier than filing date'
      );
    }
    if (input.confirmVerified === false) {
      throw new BadRequestError(
        'Explicit confirmation is required to mark e-verification complete'
      );
    }
  }

  if (input.assignedToId) {
    await verifyOfficeAssignee(authContext.officeId, input.assignedToId);
  }

  const keyChanged =
    nextAssessmentYear !== existing.assessmentYear ||
    nextNature !== existing.filingNature ||
    nextRevisionNumber !== existing.revisionNumber;

  if (keyChanged) {
    const duplicate = await prisma.incomeTaxReturn.findFirst({
      where: {
        officeId: authContext.officeId,
        clientId: existing.clientId,
        assessmentYear: nextAssessmentYear,
        filingNature: nextNature,
        revisionNumber: nextRevisionNumber,
      },
      select: { id: true },
    });
    if (duplicate && duplicate.id !== existing.id) {
      throw new ConflictError(
        'An ITR record with this assessment year, filing nature, and revision already exists for this client'
      );
    }
  }

  const updateData: Prisma.IncomeTaxReturnUncheckedUpdateManyInput = {};
  if (input.returnType !== undefined)
    updateData.returnType = input.returnType as ITRReturnType;
  if (input.financialYear !== undefined)
    updateData.financialYear = input.financialYear;
  if (input.assessmentYear !== undefined)
    updateData.assessmentYear = input.assessmentYear;
  if (input.filingNature !== undefined) updateData.filingNature = nextNature;
  if (
    input.revisionNumber !== undefined ||
    nextRevisionNumber !== existing.revisionNumber
  ) {
    updateData.revisionNumber = nextRevisionNumber;
  }
  if (input.dueDate !== undefined) updateData.dueDate = input.dueDate;
  if (input.filingStatus !== undefined) updateData.filingStatus = nextStatus;
  if (input.filingDate !== undefined) updateData.filingDate = input.filingDate;
  if (input.acknowledgementNumber !== undefined) {
    updateData.acknowledgementNumber = input.acknowledgementNumber;
  }
  if (input.eVerificationStatus !== undefined) {
    updateData.eVerificationStatus = nextEVerifStatus;
  }
  if (input.eVerificationDate !== undefined) {
    updateData.eVerificationDate = input.eVerificationDate;
  }
  if (input.assignedToId !== undefined)
    updateData.assignedToId = input.assignedToId;
  if (input.notes !== undefined) updateData.notes = input.notes;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.incomeTaxReturn.updateMany({
        where: {
          id: existing.id,
          officeId: authContext.officeId,
        },
        data: updateData,
      });

      if (result.count === 0) {
        throw new NotFoundError('Income Tax return not found in your office');
      }

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'ITR_UPDATED',
        targetType: 'IncomeTaxReturn',
        targetId: existing.id,
        metadata: { updatedFields: Object.keys(updateData) },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return tx.incomeTaxReturn.findFirstOrThrow({
        where: {
          id: existing.id,
          officeId: authContext.officeId,
        },
        include: itrInclude,
      });
    });

    return sanitizeITR(updated);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'An ITR record with this assessment year, filing nature, and revision already exists for this client'
      );
    }
    throw err;
  }
}

export async function updateITRStatus(
  authContext: AuthContext,
  returnId: string,
  input: UpdateITRStatusInput,
  meta: RequestMeta
) {
  assertCanAccessITR(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating income tax return status'
  );

  const existing = await prisma.incomeTaxReturn.findFirst({
    where: {
      id: returnId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('Income Tax return not found in your office');
  }

  const nextStatus = input.filingStatus as ITRFilingStatus;
  const updateData: Prisma.IncomeTaxReturnUncheckedUpdateManyInput = {
    filingStatus: nextStatus,
  };

  if (nextStatus === ITRFilingStatus.FILED) {
    if (!input.filingDate || !input.acknowledgementNumber) {
      throw new BadRequestError(
        'Filing date and 15-digit acknowledgement number are required to mark ITR as FILED'
      );
    }
    updateData.filingDate = input.filingDate;
    updateData.acknowledgementNumber = input.acknowledgementNumber;
    if (existing.eVerificationStatus === ITREVerificationStatus.NOT_STARTED) {
      updateData.eVerificationStatus = ITREVerificationStatus.PENDING;
    }
  } else {
    if (input.filingDate !== undefined) updateData.filingDate = input.filingDate;
    if (input.acknowledgementNumber !== undefined) {
      updateData.acknowledgementNumber = input.acknowledgementNumber;
    }
    if (existing.eVerificationStatus !== ITREVerificationStatus.NOT_STARTED) {
      updateData.eVerificationStatus = ITREVerificationStatus.NOT_STARTED;
      updateData.eVerificationDate = null;
    }
  }

  if (input.notes !== undefined) {
    updateData.notes = input.notes;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.incomeTaxReturn.updateMany({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      data: updateData,
    });

    if (result.count === 0) {
      throw new NotFoundError('Income Tax return not found in your office');
    }

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'ITR_STATUS_UPDATED',
      targetType: 'IncomeTaxReturn',
      targetId: existing.id,
      metadata: {
        previousStatus: existing.filingStatus,
        newStatus: nextStatus,
        ...(nextStatus === ITRFilingStatus.FILED && input.acknowledgementNumber
          ? { acknowledgementNumber: input.acknowledgementNumber }
          : {}),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return tx.incomeTaxReturn.findFirstOrThrow({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      include: itrInclude,
    });
  });

  return sanitizeITR(updated);
}

export async function updateITRVerification(
  authContext: AuthContext,
  returnId: string,
  input: UpdateITRVerificationInput,
  meta: RequestMeta
) {
  assertCanAccessITR(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating ITR verification status'
  );

  const existing = await prisma.incomeTaxReturn.findFirst({
    where: {
      id: returnId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('Income Tax return not found in your office');
  }

  const nextVerifStatus = input.eVerificationStatus as ITREVerificationStatus;

  if (nextVerifStatus === ITREVerificationStatus.VERIFIED) {
    if (existing.filingStatus !== ITRFilingStatus.FILED) {
      throw new BadRequestError(
        'Only a FILED ITR return can be marked as e-verified'
      );
    }
    if (!input.eVerificationDate) {
      throw new BadRequestError(
        'E-verification date is required when marking VERIFIED'
      );
    }
    if (existing.filingDate && input.eVerificationDate < existing.filingDate) {
      throw new BadRequestError(
        'E-verification date cannot be earlier than filing date'
      );
    }
  }

  const updateData: Prisma.IncomeTaxReturnUncheckedUpdateManyInput = {
    eVerificationStatus: nextVerifStatus,
    eVerificationDate:
      nextVerifStatus === ITREVerificationStatus.VERIFIED
        ? (input.eVerificationDate ?? null)
        : (input.eVerificationDate ?? null),
  };

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.incomeTaxReturn.updateMany({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      data: updateData,
    });

    if (result.count === 0) {
      throw new NotFoundError('Income Tax return not found in your office');
    }

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'ITR_VERIFICATION_UPDATED',
      targetType: 'IncomeTaxReturn',
      targetId: existing.id,
      metadata: {
        previousStatus: existing.eVerificationStatus,
        newStatus: nextVerifStatus,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return tx.incomeTaxReturn.findFirstOrThrow({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      include: itrInclude,
    });
  });

  return sanitizeITR(updated);
}

export async function getITRStats(authContext: AuthContext) {
  assertCanAccessITR(authContext);

  const startOfToday = getStartOfTodayInOfficeTz();
  const upcomingEnd = new Date(startOfToday.getTime() + 14 * 24 * 60 * 60 * 1000);

  const [
    totalReturns,
    notStartedReturns,
    inProgressReturns,
    informationPendingReturns,
    readyToFileReturns,
    filedReturns,
    eVerificationPendingReturns,
    overdueReturns,
    upcomingDeadlinesCount,
  ] = await Promise.all([
    prisma.incomeTaxReturn.count({
      where: { officeId: authContext.officeId },
    }),
    prisma.incomeTaxReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: ITRFilingStatus.NOT_STARTED,
      },
    }),
    prisma.incomeTaxReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: ITRFilingStatus.IN_PROGRESS,
      },
    }),
    prisma.incomeTaxReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: ITRFilingStatus.INFORMATION_PENDING,
      },
    }),
    prisma.incomeTaxReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: ITRFilingStatus.READY_TO_FILE,
      },
    }),
    prisma.incomeTaxReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: ITRFilingStatus.FILED,
      },
    }),
    prisma.incomeTaxReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: ITRFilingStatus.FILED,
        eVerificationStatus: {
          in: [
            ITREVerificationStatus.NOT_STARTED,
            ITREVerificationStatus.PENDING,
          ],
        },
      },
    }),
    prisma.incomeTaxReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: { in: OPEN_FILING_STATUSES },
        dueDate: { lt: startOfToday },
      },
    }),
    prisma.incomeTaxReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: { in: OPEN_FILING_STATUSES },
        dueDate: { gte: startOfToday, lte: upcomingEnd },
      },
    }),
  ]);

  return {
    totalReturns,
    notStartedReturns,
    inProgressReturns,
    informationPendingReturns,
    readyToFileReturns,
    filedReturns,
    eVerificationPendingReturns,
    overdueReturns,
    upcomingDeadlinesCount,
  };
}

export async function getUpcomingITRs(
  authContext: AuthContext,
  query: UpcomingITRQuery
) {
  assertCanAccessITR(authContext);

  const startOfToday = getStartOfTodayInOfficeTz();
  const days = query.days ?? 14;
  const limit = query.limit ?? 20;
  const endDate = new Date(startOfToday.getTime() + days * 24 * 60 * 60 * 1000);

  const records = await prisma.incomeTaxReturn.findMany({
    where: {
      officeId: authContext.officeId,
      filingStatus: { in: OPEN_FILING_STATUSES },
      dueDate: {
        gte: startOfToday,
        lte: endDate,
      },
    },
    include: itrInclude,
    orderBy: [{ dueDate: 'asc' }],
    take: limit,
  });

  return records.map(sanitizeITR);
}

export async function getOverdueITRs(
  authContext: AuthContext,
  query: OverdueITRQuery
) {
  assertCanAccessITR(authContext);

  const startOfToday = getStartOfTodayInOfficeTz();
  const limit = query.limit ?? 20;

  const records = await prisma.incomeTaxReturn.findMany({
    where: {
      officeId: authContext.officeId,
      filingStatus: { in: OPEN_FILING_STATUSES },
      dueDate: {
        lt: startOfToday,
      },
    },
    include: itrInclude,
    orderBy: [{ dueDate: 'asc' }],
    take: limit,
  });

  return records.map(sanitizeITR);
}
