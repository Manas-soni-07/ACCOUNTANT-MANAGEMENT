import {
  GSTFilingFrequency,
  GSTFilingStatus,
  GSTRegistrationStatus,
  GSTRegistrationType,
  GSTReturnType,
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
  CreateGSTRegistrationInput,
  CreateGSTReturnInput,
  isValidFrequencyForReturnType,
  isValidTaxPeriodForFrequency,
  ListGSTRegistrationsQuery,
  ListGSTReturnsQuery,
  OverdueGSTReturnsQuery,
  UpcomingGSTReturnsQuery,
  UpdateGSTRegistrationInput,
  UpdateGSTReturnInput,
  UpdateGSTReturnStatusInput,
} from '../validators/gst.validator';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import { assertSubscriptionAllowsWrite } from './subscription.service';

const PENDING_FILING_STATUSES: GSTFilingStatus[] = [
  GSTFilingStatus.NOT_STARTED,
  GSTFilingStatus.IN_PROGRESS,
  GSTFilingStatus.READY_TO_FILE,
];

function assertCanAccessGST(authContext: AuthContext): void {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(
      'Only office owners and accountants can access GST management'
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

interface GSTRegistrationWithRelations {
  id: string;
  officeId: string;
  clientId: string;
  gstin: string;
  legalName: string | null;
  tradeName: string | null;
  registrationType: GSTRegistrationType | null;
  status: GSTRegistrationStatus;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
  client?: {
    id: string;
    clientCode: string;
    name: string;
    mobile: string;
    status: string;
  } | null;
  createdBy?: {
    id: string;
    fullName: string;
  } | null;
  _count?: {
    returns: number;
  };
}

interface GSTReturnWithRelations {
  id: string;
  officeId: string;
  clientId: string;
  gstRegistrationId: string;
  returnType: GSTReturnType;
  filingFrequency: GSTFilingFrequency;
  financialYear: string;
  taxPeriod: string;
  dueDate: Date;
  filingStatus: GSTFilingStatus;
  filingDate: Date | null;
  arn: string | null;
  assignedToId: string | null;
  notes: string | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
  client?: {
    id: string;
    clientCode: string;
    name: string;
    mobile: string;
  } | null;
  gstRegistration?: {
    id: string;
    gstin: string;
    tradeName: string | null;
    legalName: string | null;
    registrationType: GSTRegistrationType | null;
    status: GSTRegistrationStatus;
  } | null;
  assignedTo?: {
    id: string;
    fullName: string;
    role?: { code: RoleCode } | null;
  } | null;
  createdBy?: {
    id: string;
    fullName: string;
  } | null;
}

function sanitizeGSTRegistration(reg: GSTRegistrationWithRelations) {
  return {
    id: reg.id,
    officeId: reg.officeId,
    clientId: reg.clientId,
    gstin: reg.gstin,
    legalName: reg.legalName,
    tradeName: reg.tradeName,
    registrationType: reg.registrationType,
    status: reg.status,
    createdById: reg.createdById,
    createdByName: reg.createdBy?.fullName ?? null,
    client: reg.client
      ? {
          id: reg.client.id,
          clientCode: reg.client.clientCode,
          name: reg.client.name,
          mobile: reg.client.mobile,
          status: reg.client.status,
        }
      : null,
    returnsCount: reg._count?.returns ?? undefined,
    createdAt: reg.createdAt,
    updatedAt: reg.updatedAt,
  };
}

function sanitizeGSTReturn(ret: GSTReturnWithRelations) {
  const startOfToday = getStartOfTodayInOfficeTz();
  const isOverdue =
    ret.dueDate < startOfToday &&
    PENDING_FILING_STATUSES.includes(ret.filingStatus);

  return {
    id: ret.id,
    officeId: ret.officeId,
    clientId: ret.clientId,
    gstRegistrationId: ret.gstRegistrationId,
    returnType: ret.returnType,
    filingFrequency: ret.filingFrequency,
    financialYear: ret.financialYear,
    taxPeriod: ret.taxPeriod,
    dueDate: ret.dueDate,
    filingStatus: ret.filingStatus,
    filingDate: ret.filingDate,
    arn: ret.arn,
    assignedToId: ret.assignedToId,
    assignedToName: ret.assignedTo?.fullName ?? null,
    notes: ret.notes,
    isOverdue,
    createdById: ret.createdById,
    createdByName: ret.createdBy?.fullName ?? null,
    client: ret.client
      ? {
          id: ret.client.id,
          clientCode: ret.client.clientCode,
          name: ret.client.name,
          mobile: ret.client.mobile,
        }
      : null,
    gstRegistration: ret.gstRegistration
      ? {
          id: ret.gstRegistration.id,
          gstin: ret.gstRegistration.gstin,
          tradeName: ret.gstRegistration.tradeName,
          legalName: ret.gstRegistration.legalName,
          registrationType: ret.gstRegistration.registrationType,
          status: ret.gstRegistration.status,
        }
      : null,
    createdAt: ret.createdAt,
    updatedAt: ret.updatedAt,
  };
}

const registrationInclude = {
  client: {
    select: {
      id: true,
      clientCode: true,
      name: true,
      mobile: true,
      status: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
  _count: {
    select: {
      returns: true,
    },
  },
} as const;

const returnInclude = {
  client: {
    select: {
      id: true,
      clientCode: true,
      name: true,
      mobile: true,
    },
  },
  gstRegistration: {
    select: {
      id: true,
      gstin: true,
      tradeName: true,
      legalName: true,
      registrationType: true,
      status: true,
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
    throw new BadRequestError('Cannot assign GST return to an inactive team member');
  }
  if (
    assignee.role.code !== RoleCode.OWNER &&
    assignee.role.code !== RoleCode.ACCOUNTANT
  ) {
    throw new BadRequestError(
      'GST returns can only be assigned to an Owner or Accountant'
    );
  }
}

export async function listGSTAssignees(authContext: AuthContext) {
  assertCanAccessGST(authContext);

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

export async function createGSTRegistration(
  authContext: AuthContext,
  input: CreateGSTRegistrationInput,
  meta: RequestMeta
) {
  assertCanAccessGST(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'creating GST registrations'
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

  const duplicate = await prisma.gSTRegistration.findFirst({
    where: {
      officeId: authContext.officeId,
      gstin: input.gstin,
    },
    select: { id: true },
  });

  if (duplicate) {
    throw new ConflictError(
      'This GSTIN is already registered in your office'
    );
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const registration = await tx.gSTRegistration.create({
        data: {
          officeId: authContext.officeId,
          clientId: client.id,
          createdById: authContext.userId,
          gstin: input.gstin,
          legalName: input.legalName ?? null,
          tradeName: input.tradeName ?? null,
          registrationType:
            (input.registrationType as GSTRegistrationType | null | undefined) ??
            null,
          status: GSTRegistrationStatus.ACTIVE,
        },
        include: registrationInclude,
      });

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'GST_REGISTRATION_CREATED',
        targetType: 'GSTRegistration',
        targetId: registration.id,
        metadata: {
          clientId: registration.clientId,
          gstin: registration.gstin,
          registrationType: registration.registrationType,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return registration;
    });

    return sanitizeGSTRegistration(created);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'This GSTIN is already registered in your office'
      );
    }
    throw err;
  }
}

export async function listGSTRegistrations(
  authContext: AuthContext,
  query: ListGSTRegistrationsQuery
) {
  assertCanAccessGST(authContext);

  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const skip = (page - 1) * limit;

  const where: Prisma.GSTRegistrationWhereInput = {
    officeId: authContext.officeId,
    ...(query.status ? { status: query.status as GSTRegistrationStatus } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.registrationType
      ? { registrationType: query.registrationType as GSTRegistrationType }
      : {}),
  };

  if (query.search) {
    const searchUpper = query.search.toUpperCase();
    where.OR = [
      { gstin: { contains: searchUpper } },
      { legalName: { contains: query.search } },
      { tradeName: { contains: query.search } },
      { client: { name: { contains: query.search } } },
      { client: { clientCode: { contains: searchUpper } } },
    ];
  }

  const [total, registrations] = await Promise.all([
    prisma.gSTRegistration.count({ where }),
    prisma.gSTRegistration.findMany({
      where,
      include: registrationInclude,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take: limit,
    }),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    registrations: registrations.map(sanitizeGSTRegistration),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}

export async function getGSTRegistrationById(
  authContext: AuthContext,
  registrationId: string
) {
  assertCanAccessGST(authContext);

  const registration = await prisma.gSTRegistration.findFirst({
    where: {
      id: registrationId,
      officeId: authContext.officeId,
    },
    include: registrationInclude,
  });

  if (!registration) {
    throw new NotFoundError('GST registration not found in your office');
  }

  return sanitizeGSTRegistration(registration);
}

export async function updateGSTRegistration(
  authContext: AuthContext,
  registrationId: string,
  input: UpdateGSTRegistrationInput,
  meta: RequestMeta
) {
  assertCanAccessGST(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating GST registrations'
  );

  const existing = await prisma.gSTRegistration.findFirst({
    where: {
      id: registrationId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('GST registration not found in your office');
  }

  if (input.gstin && input.gstin !== existing.gstin) {
    const duplicate = await prisma.gSTRegistration.findFirst({
      where: {
        officeId: authContext.officeId,
        gstin: input.gstin,
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictError(
        'This GSTIN is already registered in your office'
      );
    }
  }

  const updateData: Prisma.GSTRegistrationUncheckedUpdateManyInput = {};
  if (input.gstin !== undefined) updateData.gstin = input.gstin;
  if (input.legalName !== undefined) updateData.legalName = input.legalName;
  if (input.tradeName !== undefined) updateData.tradeName = input.tradeName;
  if (input.registrationType !== undefined) {
    updateData.registrationType =
      input.registrationType as GSTRegistrationType | null;
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.gSTRegistration.updateMany({
        where: {
          id: existing.id,
          officeId: authContext.officeId,
        },
        data: updateData,
      });

      if (result.count === 0) {
        throw new NotFoundError('GST registration not found in your office');
      }

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'GST_REGISTRATION_UPDATED',
        targetType: 'GSTRegistration',
        targetId: existing.id,
        metadata: { updatedFields: Object.keys(updateData) },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return tx.gSTRegistration.findFirstOrThrow({
        where: {
          id: existing.id,
          officeId: authContext.officeId,
        },
        include: registrationInclude,
      });
    });

    return sanitizeGSTRegistration(updated);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'This GSTIN is already registered in your office'
      );
    }
    throw err;
  }
}

export async function updateGSTRegistrationStatus(
  authContext: AuthContext,
  registrationId: string,
  status: 'ACTIVE' | 'INACTIVE',
  meta: RequestMeta
) {
  assertCanAccessGST(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating GST registration status'
  );

  const existing = await prisma.gSTRegistration.findFirst({
    where: {
      id: registrationId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('GST registration not found in your office');
  }

  const nextStatus = status as GSTRegistrationStatus;

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.gSTRegistration.updateMany({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      data: { status: nextStatus },
    });

    if (result.count === 0) {
      throw new NotFoundError('GST registration not found in your office');
    }

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'GST_REGISTRATION_STATUS_UPDATED',
      targetType: 'GSTRegistration',
      targetId: existing.id,
      metadata: {
        previousStatus: existing.status,
        newStatus: nextStatus,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return tx.gSTRegistration.findFirstOrThrow({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      include: registrationInclude,
    });
  });

  return sanitizeGSTRegistration(updated);
}

export async function createGSTReturn(
  authContext: AuthContext,
  input: CreateGSTReturnInput,
  meta: RequestMeta
) {
  assertCanAccessGST(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'creating GST returns'
  );

  if (input.clientId) {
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
  }

  const registration = await prisma.gSTRegistration.findFirst({
    where: {
      id: input.gstRegistrationId,
      officeId: authContext.officeId,
    },
    select: { id: true, clientId: true, status: true },
  });

  if (!registration) {
    throw new NotFoundError('GST registration not found in your office');
  }

  if (input.clientId && registration.clientId !== input.clientId) {
    throw new BadRequestError(
      'Selected GST registration does not belong to the selected client'
    );
  }

  if (input.assignedToId) {
    await verifyOfficeAssignee(authContext.officeId, input.assignedToId);
  }

  const duplicate = await prisma.gSTReturn.findFirst({
    where: {
      officeId: authContext.officeId,
      gstRegistrationId: registration.id,
      returnType: input.returnType as GSTReturnType,
      financialYear: input.financialYear,
      taxPeriod: input.taxPeriod,
    },
    select: { id: true },
  });

  if (duplicate) {
    throw new ConflictError(
      'A GST return for this GST registration, return type, financial year, and tax period already exists'
    );
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const gstReturn = await tx.gSTReturn.create({
        data: {
          officeId: authContext.officeId,
          clientId: registration.clientId,
          gstRegistrationId: registration.id,
          createdById: authContext.userId,
          returnType: input.returnType as GSTReturnType,
          filingFrequency: input.filingFrequency as GSTFilingFrequency,
          financialYear: input.financialYear,
          taxPeriod: input.taxPeriod,
          dueDate: input.dueDate,
          filingStatus: GSTFilingStatus.NOT_STARTED,
          assignedToId: input.assignedToId ?? null,
          notes: input.notes ?? null,
        },
        include: returnInclude,
      });

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'GST_RETURN_CREATED',
        targetType: 'GSTReturn',
        targetId: gstReturn.id,
        metadata: {
          gstRegistrationId: gstReturn.gstRegistrationId,
          returnType: gstReturn.returnType,
          financialYear: gstReturn.financialYear,
          taxPeriod: gstReturn.taxPeriod,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return gstReturn;
    });

    return sanitizeGSTReturn(created);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'A GST return for this GST registration, return type, financial year, and tax period already exists'
      );
    }
    throw err;
  }
}

export async function listGSTReturns(
  authContext: AuthContext,
  query: ListGSTReturnsQuery
) {
  assertCanAccessGST(authContext);

  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const skip = (page - 1) * limit;

  const where: Prisma.GSTReturnWhereInput = {
    officeId: authContext.officeId,
    ...(query.financialYear ? { financialYear: query.financialYear } : {}),
    ...(query.taxPeriod ? { taxPeriod: query.taxPeriod } : {}),
    ...(query.returnType
      ? { returnType: query.returnType as GSTReturnType }
      : {}),
    ...(query.filingStatus
      ? { filingStatus: query.filingStatus as GSTFilingStatus }
      : query.pendingOnly
        ? { filingStatus: { in: PENDING_FILING_STATUSES } }
        : {}),
    ...(query.assignedToId ? { assignedToId: query.assignedToId } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.gstRegistrationId
      ? { gstRegistrationId: query.gstRegistrationId }
      : {}),
  };

  if (query.search) {
    const searchUpper = query.search.toUpperCase();
    where.OR = [
      { arn: { contains: searchUpper } },
      { gstRegistration: { gstin: { contains: searchUpper } } },
      { client: { name: { contains: query.search } } },
      { client: { clientCode: { contains: searchUpper } } },
    ];
  }

  const [total, returns] = await Promise.all([
    prisma.gSTReturn.count({ where }),
    prisma.gSTReturn.findMany({
      where,
      include: returnInclude,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      skip,
      take: limit,
    }),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    returns: returns.map(sanitizeGSTReturn),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}

export async function getGSTReturnById(
  authContext: AuthContext,
  returnId: string
) {
  assertCanAccessGST(authContext);

  const gstReturn = await prisma.gSTReturn.findFirst({
    where: {
      id: returnId,
      officeId: authContext.officeId,
    },
    include: returnInclude,
  });

  if (!gstReturn) {
    throw new NotFoundError('GST return not found in your office');
  }

  return sanitizeGSTReturn(gstReturn);
}

export async function updateGSTReturn(
  authContext: AuthContext,
  returnId: string,
  input: UpdateGSTReturnInput,
  meta: RequestMeta
) {
  assertCanAccessGST(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating GST returns'
  );

  const existing = await prisma.gSTReturn.findFirst({
    where: {
      id: returnId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('GST return not found in your office');
  }

  const nextReturnType = (input.returnType ?? existing.returnType) as
    | 'GSTR1'
    | 'GSTR3B'
    | 'CMP08'
    | 'GSTR4';
  const nextFrequency = (input.filingFrequency ?? existing.filingFrequency) as
    | 'MONTHLY'
    | 'QUARTERLY'
    | 'ANNUALLY';
  const nextFinancialYear = input.financialYear ?? existing.financialYear;
  const nextTaxPeriod = input.taxPeriod ?? existing.taxPeriod;

  if (!isValidFrequencyForReturnType(nextReturnType, nextFrequency)) {
    throw new BadRequestError(
      `${nextReturnType} does not support ${nextFrequency} filing frequency`
    );
  }

  if (!isValidTaxPeriodForFrequency(nextFrequency, nextTaxPeriod)) {
    throw new BadRequestError(
      `Tax period ${nextTaxPeriod} is invalid for ${nextFrequency} filing frequency`
    );
  }

  const nextStatus = (input.filingStatus ?? existing.filingStatus) as GSTFilingStatus;
  const nextFilingDate =
    input.filingDate !== undefined ? input.filingDate : existing.filingDate;
  const nextArn = input.arn !== undefined ? input.arn : existing.arn;

  if (nextStatus === GSTFilingStatus.FILED) {
    if (!nextFilingDate) {
      throw new BadRequestError(
        'Filing date is required when return status is FILED'
      );
    }
    if (!nextArn) {
      throw new BadRequestError('ARN is required when return status is FILED');
    }
    if (input.confirmFiled === false) {
      throw new BadRequestError(
        'Explicit confirmation is required to mark a return FILED'
      );
    }
  }

  if (input.assignedToId) {
    await verifyOfficeAssignee(authContext.officeId, input.assignedToId);
  }

  const keyChanged =
    nextReturnType !== existing.returnType ||
    nextFinancialYear !== existing.financialYear ||
    nextTaxPeriod !== existing.taxPeriod;

  if (keyChanged) {
    const duplicate = await prisma.gSTReturn.findFirst({
      where: {
        officeId: authContext.officeId,
        gstRegistrationId: existing.gstRegistrationId,
        returnType: nextReturnType as GSTReturnType,
        financialYear: nextFinancialYear,
        taxPeriod: nextTaxPeriod,
      },
      select: { id: true },
    });
    if (duplicate && duplicate.id !== existing.id) {
      throw new ConflictError(
        'A GST return for this GST registration, return type, financial year, and tax period already exists'
      );
    }
  }

  const updateData: Prisma.GSTReturnUncheckedUpdateManyInput = {};
  if (input.returnType !== undefined)
    updateData.returnType = input.returnType as GSTReturnType;
  if (input.filingFrequency !== undefined)
    updateData.filingFrequency = input.filingFrequency as GSTFilingFrequency;
  if (input.financialYear !== undefined)
    updateData.financialYear = input.financialYear;
  if (input.taxPeriod !== undefined) updateData.taxPeriod = input.taxPeriod;
  if (input.dueDate !== undefined) updateData.dueDate = input.dueDate;
  if (input.filingStatus !== undefined)
    updateData.filingStatus = input.filingStatus as GSTFilingStatus;
  if (input.filingDate !== undefined) updateData.filingDate = input.filingDate;
  if (input.arn !== undefined) updateData.arn = input.arn;
  if (input.assignedToId !== undefined)
    updateData.assignedToId = input.assignedToId;
  if (input.notes !== undefined) updateData.notes = input.notes;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.gSTReturn.updateMany({
        where: {
          id: existing.id,
          officeId: authContext.officeId,
        },
        data: updateData,
      });

      if (result.count === 0) {
        throw new NotFoundError('GST return not found in your office');
      }

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'GST_RETURN_UPDATED',
        targetType: 'GSTReturn',
        targetId: existing.id,
        metadata: { updatedFields: Object.keys(updateData) },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return tx.gSTReturn.findFirstOrThrow({
        where: {
          id: existing.id,
          officeId: authContext.officeId,
        },
        include: returnInclude,
      });
    });

    return sanitizeGSTReturn(updated);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'A GST return for this GST registration, return type, financial year, and tax period already exists'
      );
    }
    throw err;
  }
}

export async function updateGSTReturnStatus(
  authContext: AuthContext,
  returnId: string,
  input: UpdateGSTReturnStatusInput,
  meta: RequestMeta
) {
  assertCanAccessGST(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating GST return status'
  );

  const existing = await prisma.gSTReturn.findFirst({
    where: {
      id: returnId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('GST return not found in your office');
  }

  const nextStatus = input.filingStatus as GSTFilingStatus;
  const updateData: Prisma.GSTReturnUncheckedUpdateManyInput = {
    filingStatus: nextStatus,
  };

  if (nextStatus === GSTFilingStatus.FILED) {
    if (!input.filingDate || !input.arn) {
      throw new BadRequestError(
        'Filing date and ARN are required to mark a return as FILED'
      );
    }
    updateData.filingDate = input.filingDate;
    updateData.arn = input.arn;
  } else {
    if (input.filingDate !== undefined) updateData.filingDate = input.filingDate;
    if (input.arn !== undefined) updateData.arn = input.arn;
  }

  if (input.notes !== undefined) {
    updateData.notes = input.notes;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.gSTReturn.updateMany({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      data: updateData,
    });

    if (result.count === 0) {
      throw new NotFoundError('GST return not found in your office');
    }

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'GST_RETURN_STATUS_UPDATED',
      targetType: 'GSTReturn',
      targetId: existing.id,
      metadata: {
        previousStatus: existing.filingStatus,
        newStatus: nextStatus,
        ...(nextStatus === GSTFilingStatus.FILED && input.arn
          ? { arn: input.arn }
          : {}),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return tx.gSTReturn.findFirstOrThrow({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      include: returnInclude,
    });
  });

  return sanitizeGSTReturn(updated);
}

export async function getGSTStats(authContext: AuthContext) {
  assertCanAccessGST(authContext);

  const startOfToday = getStartOfTodayInOfficeTz();
  const upcomingEnd = new Date(startOfToday.getTime() + 14 * 24 * 60 * 60 * 1000);

  const [
    totalRegistrations,
    activeRegistrations,
    totalReturns,
    pendingReturns,
    inProgressReturns,
    readyToFileReturns,
    filedReturns,
    overdueReturns,
    upcomingDeadlinesCount,
  ] = await Promise.all([
    prisma.gSTRegistration.count({
      where: { officeId: authContext.officeId },
    }),
    prisma.gSTRegistration.count({
      where: {
        officeId: authContext.officeId,
        status: GSTRegistrationStatus.ACTIVE,
      },
    }),
    prisma.gSTReturn.count({
      where: { officeId: authContext.officeId },
    }),
    prisma.gSTReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: GSTFilingStatus.NOT_STARTED,
      },
    }),
    prisma.gSTReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: GSTFilingStatus.IN_PROGRESS,
      },
    }),
    prisma.gSTReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: GSTFilingStatus.READY_TO_FILE,
      },
    }),
    prisma.gSTReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: GSTFilingStatus.FILED,
      },
    }),
    prisma.gSTReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: { in: PENDING_FILING_STATUSES },
        dueDate: { lt: startOfToday },
      },
    }),
    prisma.gSTReturn.count({
      where: {
        officeId: authContext.officeId,
        filingStatus: { in: PENDING_FILING_STATUSES },
        dueDate: { gte: startOfToday, lte: upcomingEnd },
      },
    }),
  ]);

  return {
    totalRegistrations,
    activeRegistrations,
    totalReturns,
    pendingReturns,
    inProgressReturns,
    readyToFileReturns,
    filedReturns,
    overdueReturns,
    upcomingDeadlinesCount,
  };
}

export async function getUpcomingGSTReturns(
  authContext: AuthContext,
  query: UpcomingGSTReturnsQuery
) {
  assertCanAccessGST(authContext);

  const startOfToday = getStartOfTodayInOfficeTz();
  const days = query.days ?? 14;
  const limit = query.limit ?? 20;
  const endDate = new Date(startOfToday.getTime() + days * 24 * 60 * 60 * 1000);

  const returns = await prisma.gSTReturn.findMany({
    where: {
      officeId: authContext.officeId,
      filingStatus: { in: PENDING_FILING_STATUSES },
      dueDate: {
        gte: startOfToday,
        lte: endDate,
      },
    },
    include: returnInclude,
    orderBy: [{ dueDate: 'asc' }],
    take: limit,
  });

  return returns.map(sanitizeGSTReturn);
}

export async function getOverdueGSTReturns(
  authContext: AuthContext,
  query: OverdueGSTReturnsQuery
) {
  assertCanAccessGST(authContext);

  const startOfToday = getStartOfTodayInOfficeTz();
  const limit = query.limit ?? 20;

  const returns = await prisma.gSTReturn.findMany({
    where: {
      officeId: authContext.officeId,
      filingStatus: { in: PENDING_FILING_STATUSES },
      dueDate: {
        lt: startOfToday,
      },
    },
    include: returnInclude,
    orderBy: [{ dueDate: 'asc' }],
    take: limit,
  });

  return returns.map(sanitizeGSTReturn);
}
