import crypto from 'crypto';
import {
  ClientServiceStatus,
  Prisma,
  RoleCode,
  ServiceCategory,
  ServiceQuarter,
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
  CreateCatalogueServiceInput,
  CreateClientServiceInput,
  ListCatalogueQuery,
  ListClientServicesQuery,
  OverdueServicesQuery,
  UpcomingServicesQuery,
  UpdateCatalogueServiceInput,
  UpdateCatalogueStatusInput,
  UpdateClientServiceInput,
  UpdateClientServiceStatusInput,
} from '../validators/services.validator';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import { decimalToPaise, paiseToNumber } from '../utils/money';
import { assertSubscriptionAllowsWrite } from './subscription.service';

const OPEN_WORK_STATUSES: ClientServiceStatus[] = [
  ClientServiceStatus.NOT_STARTED,
  ClientServiceStatus.IN_PROGRESS,
  ClientServiceStatus.INFORMATION_PENDING,
];

const TDS_QUARTERLY_RETURN_NAMES = new Set([
  'form 24q',
  'form 26q',
  'form 27q',
  'form 27eq',
]);

interface DefaultServiceSeed {
  category: ServiceCategory;
  serviceName: string;
  description: string;
}

export const DEFAULT_OFFICE_SERVICES: readonly DefaultServiceSeed[] = [
  // TDS
  {
    category: ServiceCategory.TDS,
    serviceName: 'Form 24Q',
    description: 'Quarterly TDS statement for salary deductions',
  },
  {
    category: ServiceCategory.TDS,
    serviceName: 'Form 26Q',
    description: 'Quarterly TDS statement for domestic non-salary payments',
  },
  {
    category: ServiceCategory.TDS,
    serviceName: 'Form 27Q',
    description: 'Quarterly TDS statement for non-resident / foreign payments',
  },
  {
    category: ServiceCategory.TDS,
    serviceName: 'Form 27EQ',
    description: 'Quarterly TCS statement tracking',
  },
  {
    category: ServiceCategory.TDS,
    serviceName: 'Other TDS work',
    description: 'Miscellaneous TDS compliance, correction or challan follow-up',
  },
  // PAN
  {
    category: ServiceCategory.PAN,
    serviceName: 'New PAN application',
    description: 'New PAN application preparation and tracking',
  },
  {
    category: ServiceCategory.PAN,
    serviceName: 'PAN correction',
    description: 'PAN detail correction / change request work',
  },
  {
    category: ServiceCategory.PAN,
    serviceName: 'PAN reprint',
    description: 'Duplicate / reprint PAN card application tracking',
  },
  // TAN
  {
    category: ServiceCategory.TAN,
    serviceName: 'New TAN application',
    description: 'New TAN application tracking',
  },
  {
    category: ServiceCategory.TAN,
    serviceName: 'TAN correction',
    description: 'TAN data amendment / correction request tracking',
  },
  // BUSINESS_REGISTRATION
  {
    category: ServiceCategory.BUSINESS_REGISTRATION,
    serviceName: 'Proprietorship registration',
    description: 'Sole proprietorship registration workflow',
  },
  {
    category: ServiceCategory.BUSINESS_REGISTRATION,
    serviceName: 'Partnership registration',
    description: 'Partnership firm registration tracking',
  },
  {
    category: ServiceCategory.BUSINESS_REGISTRATION,
    serviceName: 'LLP registration',
    description: 'Limited Liability Partnership incorporation tracking',
  },
  {
    category: ServiceCategory.BUSINESS_REGISTRATION,
    serviceName: 'Private Limited registration',
    description: 'Private Limited company incorporation tracking',
  },
  {
    category: ServiceCategory.BUSINESS_REGISTRATION,
    serviceName: 'Other business registration work',
    description: 'Other entity registration / amendment work',
  },
  // MSME_UDYAM
  {
    category: ServiceCategory.MSME_UDYAM,
    serviceName: 'Udyam registration',
    description: 'MSME Udyam registration application tracking',
  },
  {
    category: ServiceCategory.MSME_UDYAM,
    serviceName: 'Udyam certificate correction',
    description: 'MSME Udyam certificate amendment / update tracking',
  },
  // OTHER
  {
    category: ServiceCategory.OTHER,
    serviceName: 'General Compliance Service',
    description: 'Miscellaneous office compliance or advisory service',
  },
];

function assertCanAccessServices(authContext: AuthContext): void {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(
      'Only office owners and accountants can access Other Services management'
    );
  }
}

function assertCanManageCatalogue(authContext: AuthContext): void {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError(
      'Only office owners can create, edit, or change status of service catalogue entries'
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

export async function ensureOfficeServiceDefaults(
  officeId: string
): Promise<void> {
  const existingCount = await prisma.officeService.count({
    where: { officeId, isSystemDefault: true },
  });

  if (existingCount >= DEFAULT_OFFICE_SERVICES.length) {
    return;
  }

  await prisma.officeService.createMany({
    data: DEFAULT_OFFICE_SERVICES.map((item) => ({
      officeId,
      category: item.category,
      serviceName: item.serviceName,
      description: item.description,
      isActive: true,
      isSystemDefault: true,
    })),
    skipDuplicates: true,
  });
}

interface CatalogueRecordWithCount {
  id: string;
  officeId: string;
  category: ServiceCategory;
  serviceName: string;
  description: string | null;
  isActive: boolean;
  isSystemDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count?: {
    clientServices: number;
  };
}

function sanitizeCatalogueItem(item: CatalogueRecordWithCount) {
  return {
    id: item.id,
    officeId: item.officeId,
    category: item.category,
    serviceName: item.serviceName,
    description: item.description,
    isActive: item.isActive,
    isSystemDefault: item.isSystemDefault,
    usageCount: item._count?.clientServices ?? 0,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

interface ClientServiceWithRelations {
  id: string;
  officeId: string;
  clientId: string;
  officeServiceId: string;
  serviceNameSnapshot: string;
  serviceReference: string | null;
  financialYear: string | null;
  quarter: ServiceQuarter | null;
  applicationReference: string | null;
  filingStatus: ClientServiceStatus;
  receivedDate: Date;
  dueDate: Date | null;
  completionDate: Date | null;
  assignedToId: string | null;
  notes: string | null;
  agreedFeeAmount?: Prisma.Decimal | string | number;
  feeUpdatedAt?: Date | null;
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
  officeService?: {
    id: string;
    category: ServiceCategory;
    serviceName: string;
    isActive: boolean;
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

const clientServiceInclude = {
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
  officeService: {
    select: {
      id: true,
      category: true,
      serviceName: true,
      isActive: true,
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

function sanitizeClientService(record: ClientServiceWithRelations) {
  const startOfToday = getStartOfTodayInOfficeTz();
  const isOverdue = Boolean(
    record.dueDate &&
      record.dueDate < startOfToday &&
      OPEN_WORK_STATUSES.includes(record.filingStatus)
  );

  return {
    id: record.id,
    officeId: record.officeId,
    clientId: record.clientId,
    officeServiceId: record.officeServiceId,
    category: record.officeService?.category ?? ServiceCategory.OTHER,
    serviceNameSnapshot: record.serviceNameSnapshot,
    serviceReference: record.serviceReference,
    financialYear: record.financialYear,
    quarter: record.quarter,
    applicationReference: record.applicationReference,
    filingStatus: record.filingStatus,
    receivedDate: record.receivedDate,
    dueDate: record.dueDate,
    completionDate: record.completionDate,
    assignedToId: record.assignedToId,
    assignedToName: record.assignedTo?.fullName ?? null,
    notes: record.notes,
    agreedFeeAmount: paiseToNumber(decimalToPaise(record.agreedFeeAmount ?? 0)),
    feeUpdatedAt: record.feeUpdatedAt ?? null,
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
    officeService: record.officeService
      ? {
          id: record.officeService.id,
          category: record.officeService.category,
          serviceName: record.officeService.serviceName,
          isActive: record.officeService.isActive,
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
      'Cannot assign service work to an inactive team member'
    );
  }
  if (
    assignee.role.code !== RoleCode.OWNER &&
    assignee.role.code !== RoleCode.ACCOUNTANT
  ) {
    throw new BadRequestError(
      'Service work can only be assigned to an Owner or Accountant'
    );
  }
}

function validateTDSPeriodRules(
  category: ServiceCategory,
  serviceName: string,
  financialYear: string | null | undefined,
  quarter: ServiceQuarter | null | undefined
): void {
  if (quarter && !financialYear) {
    throw new BadRequestError(
      'Financial year is required when quarter is specified'
    );
  }
  if (
    category === ServiceCategory.TDS &&
    TDS_QUARTERLY_RETURN_NAMES.has(serviceName.trim().toLowerCase())
  ) {
    if (!financialYear || !quarter) {
      throw new BadRequestError(
        `Financial year and quarter are required for ${serviceName}`
      );
    }
  }
}

async function assertNoDuplicatePeriodicTDS(params: {
  officeId: string;
  clientId: string;
  officeServiceId: string;
  category: ServiceCategory;
  financialYear: string | null | undefined;
  quarter: ServiceQuarter | null | undefined;
  filingStatus: ClientServiceStatus;
  excludeId?: string;
}): Promise<void> {
  if (
    params.category !== ServiceCategory.TDS ||
    params.filingStatus === ClientServiceStatus.CANCELLED ||
    !params.financialYear ||
    !params.quarter
  ) {
    return;
  }

  const existing = await prisma.clientService.findFirst({
    where: {
      officeId: params.officeId,
      clientId: params.clientId,
      officeServiceId: params.officeServiceId,
      financialYear: params.financialYear,
      quarter: params.quarter,
      filingStatus: { not: ClientServiceStatus.CANCELLED },
      ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
    },
    select: { id: true },
  });

  if (existing) {
    throw new ConflictError(
      'An active TDS service record already exists for this client, service type, financial year, and quarter'
    );
  }
}

const MAX_AUTO_REF_ATTEMPTS = 8;

async function generateNextServiceReference(
  officeId: string,
  attempt = 0
): Promise<string> {
  const existing = await prisma.clientService.findMany({
    where: { officeId },
    select: { serviceReference: true },
  });

  const existingRefs = new Set(
    existing
      .map((item) => item.serviceReference)
      .filter((ref): ref is string => Boolean(ref))
  );

  let maxNum = existing.length;
  for (const ref of existingRefs) {
    const match = /^SRV-(\d+)$/.exec(ref);
    if (match && match[1]) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }

  let seq = maxNum + 1 + attempt;
  while (true) {
    const base = `SRV-${String(seq).padStart(4, '0')}`;
    const candidate =
      attempt >= 5
        ? `${base}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
        : base;
    if (!existingRefs.has(candidate)) {
      return candidate;
    }
    seq += 1;
  }
}

export async function listServiceAssignees(authContext: AuthContext) {
  assertCanAccessServices(authContext);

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

// ---------- Service Catalogue ----------

export async function listCatalogueServices(
  authContext: AuthContext,
  query: ListCatalogueQuery
) {
  assertCanAccessServices(authContext);
  await ensureOfficeServiceDefaults(authContext.officeId);

  const items = await prisma.officeService.findMany({
    where: {
      officeId: authContext.officeId,
      ...(query.category ? { category: query.category } : {}),
      ...(query.includeInactive ? {} : { isActive: true }),
      ...(query.search
        ? {
            OR: [
              { serviceName: { contains: query.search } },
              { description: { contains: query.search } },
            ],
          }
        : {}),
    },
    include: {
      _count: {
        select: { clientServices: true },
      },
    },
    orderBy: [{ category: 'asc' }, { isSystemDefault: 'desc' }, { serviceName: 'asc' }],
  });

  return items.map(sanitizeCatalogueItem);
}

export async function getCatalogueServiceById(
  authContext: AuthContext,
  catalogueId: string
) {
  assertCanAccessServices(authContext);
  await ensureOfficeServiceDefaults(authContext.officeId);

  const item = await prisma.officeService.findFirst({
    where: {
      id: catalogueId,
      officeId: authContext.officeId,
    },
    include: {
      _count: {
        select: { clientServices: true },
      },
    },
  });

  if (!item) {
    throw new NotFoundError('Service catalogue entry not found');
  }

  return sanitizeCatalogueItem(item);
}

export async function createCatalogueService(
  authContext: AuthContext,
  input: CreateCatalogueServiceInput,
  meta: RequestMeta
) {
  assertCanAccessServices(authContext);
  assertCanManageCatalogue(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'creating service catalogue entries'
  );
  await ensureOfficeServiceDefaults(authContext.officeId);

  const duplicate = await prisma.officeService.findFirst({
    where: {
      officeId: authContext.officeId,
      category: input.category,
      serviceName: input.serviceName,
    },
    select: { id: true },
  });

  if (duplicate) {
    throw new ConflictError(
      'A service with this name already exists in the selected category'
    );
  }

  try {
    const created = await prisma.officeService.create({
      data: {
        officeId: authContext.officeId,
        category: input.category,
        serviceName: input.serviceName,
        description: input.description ?? null,
        isActive: input.isActive ?? true,
        isSystemDefault: false,
      },
      include: {
        _count: {
          select: { clientServices: true },
        },
      },
    });

    await recordAuditLog(prisma, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'SERVICE_CATALOGUE_CREATED',
      targetType: 'OfficeService',
      targetId: created.id,
      metadata: {
        category: created.category,
        serviceName: created.serviceName,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return sanitizeCatalogueItem(created);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'A service with this name already exists in the selected category'
      );
    }
    throw err;
  }
}

export async function updateCatalogueService(
  authContext: AuthContext,
  catalogueId: string,
  input: UpdateCatalogueServiceInput,
  meta: RequestMeta
) {
  assertCanAccessServices(authContext);
  assertCanManageCatalogue(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating service catalogue entries'
  );

  const existing = await prisma.officeService.findFirst({
    where: {
      id: catalogueId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('Service catalogue entry not found');
  }

  if (input.serviceName && input.serviceName !== existing.serviceName) {
    const duplicate = await prisma.officeService.findFirst({
      where: {
        officeId: authContext.officeId,
        category: existing.category,
        serviceName: input.serviceName,
        id: { not: existing.id },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictError(
        'Another service with this name already exists in this category'
      );
    }
  }

  try {
    await prisma.officeService.updateMany({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      data: {
        ...(input.serviceName !== undefined
          ? { serviceName: input.serviceName }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });

    const updated = await prisma.officeService.findFirstOrThrow({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      include: {
        _count: {
          select: { clientServices: true },
        },
      },
    });

    await recordAuditLog(prisma, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'SERVICE_CATALOGUE_UPDATED',
      targetType: 'OfficeService',
      targetId: updated.id,
      metadata: {
        updatedFields: Object.keys(input),
        serviceName: updated.serviceName,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return sanitizeCatalogueItem(updated);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'Another service with this name already exists in this category'
      );
    }
    throw err;
  }
}

export async function updateCatalogueServiceStatus(
  authContext: AuthContext,
  catalogueId: string,
  input: UpdateCatalogueStatusInput,
  meta: RequestMeta
) {
  assertCanAccessServices(authContext);
  assertCanManageCatalogue(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating service catalogue status'
  );

  const existing = await prisma.officeService.findFirst({
    where: {
      id: catalogueId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('Service catalogue entry not found');
  }

  await prisma.officeService.updateMany({
    where: {
      id: existing.id,
      officeId: authContext.officeId,
    },
    data: {
      isActive: input.isActive,
    },
  });

  const updated = await prisma.officeService.findFirstOrThrow({
    where: {
      id: existing.id,
      officeId: authContext.officeId,
    },
    include: {
      _count: {
        select: { clientServices: true },
      },
    },
  });

  await recordAuditLog(prisma, {
    officeId: authContext.officeId,
    actorUserId: authContext.userId,
    action: 'SERVICE_CATALOGUE_STATUS_UPDATED',
    targetType: 'OfficeService',
    targetId: updated.id,
    metadata: {
      previousStatus: existing.isActive,
      newStatus: updated.isActive,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return sanitizeCatalogueItem(updated);
}

// ---------- Client Services ----------

export async function createClientService(
  authContext: AuthContext,
  input: CreateClientServiceInput,
  meta: RequestMeta
) {
  assertCanAccessServices(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'creating client services'
  );
  await ensureOfficeServiceDefaults(authContext.officeId);

  const [client, officeService] = await Promise.all([
    prisma.client.findFirst({
      where: {
        id: input.clientId,
        officeId: authContext.officeId,
      },
      select: { id: true, name: true },
    }),
    prisma.officeService.findFirst({
      where: {
        id: input.officeServiceId,
        officeId: authContext.officeId,
      },
    }),
  ]);

  if (!client) {
    throw new NotFoundError('Client not found in your office');
  }
  if (!officeService) {
    throw new NotFoundError('Service catalogue item not found in your office');
  }
  if (!officeService.isActive) {
    throw new BadRequestError(
      'Cannot create work using an inactive service catalogue entry'
    );
  }

  validateTDSPeriodRules(
    officeService.category,
    officeService.serviceName,
    input.financialYear,
    input.quarter
  );

  if (input.assignedToId) {
    await verifyOfficeAssignee(authContext.officeId, input.assignedToId);
  }

  await assertNoDuplicatePeriodicTDS({
    officeId: authContext.officeId,
    clientId: client.id,
    officeServiceId: officeService.id,
    category: officeService.category,
    financialYear: input.financialYear ?? null,
    quarter: input.quarter ?? null,
    filingStatus: ClientServiceStatus.NOT_STARTED,
  });

  if (input.serviceReference) {
    const refDup = await prisma.clientService.findFirst({
      where: {
        officeId: authContext.officeId,
        serviceReference: input.serviceReference,
      },
      select: { id: true },
    });
    if (refDup) {
      throw new ConflictError(
        'A service record with this service reference already exists in your office'
      );
    }
  }

  let created: ClientServiceWithRelations | null = null;
  for (let attempt = 0; attempt < MAX_AUTO_REF_ATTEMPTS; attempt += 1) {
    const resolvedReference =
      input.serviceReference ??
      (await generateNextServiceReference(authContext.officeId, attempt));

    try {
      created = await prisma.clientService.create({
        data: {
          officeId: authContext.officeId,
          clientId: client.id,
          officeServiceId: officeService.id,
          serviceNameSnapshot: officeService.serviceName,
          serviceReference: resolvedReference,
          financialYear: input.financialYear ?? null,
          quarter: input.quarter ?? null,
          applicationReference: input.applicationReference ?? null,
          filingStatus: ClientServiceStatus.NOT_STARTED,
          receivedDate: input.receivedDate,
          dueDate: input.dueDate ?? null,
          assignedToId: input.assignedToId ?? null,
          notes: input.notes ?? null,
          createdById: authContext.userId,
        },
        include: clientServiceInclude,
      });
      break;
    } catch (err) {
      if (isUniqueConstraintError(err) && !input.serviceReference) {
        if (attempt === MAX_AUTO_REF_ATTEMPTS - 1) {
          throw new ConflictError(
            'Could not generate a unique service reference. Please try again.'
          );
        }
        continue;
      }
      if (isUniqueConstraintError(err)) {
        throw new ConflictError(
          'A service record with this service reference already exists in your office'
        );
      }
      throw err;
    }
  }

  if (!created) {
    throw new ConflictError('Failed to create client service record');
  }

  await recordAuditLog(prisma, {
    officeId: authContext.officeId,
    actorUserId: authContext.userId,
    action: 'CLIENT_SERVICE_CREATED',
    targetType: 'ClientService',
    targetId: created.id,
    metadata: {
      clientId: created.clientId,
      officeServiceId: created.officeServiceId,
      category: officeService.category,
      serviceNameSnapshot: created.serviceNameSnapshot,
      serviceReference: created.serviceReference,
      financialYear: created.financialYear,
      quarter: created.quarter,
      assignedToId: created.assignedToId,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (created.assignedToId) {
    await recordAuditLog(prisma, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'CLIENT_SERVICE_ASSIGNED',
      targetType: 'ClientService',
      targetId: created.id,
      metadata: {
        assignedToId: created.assignedToId,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  return sanitizeClientService(created);
}

export async function listClientServices(
  authContext: AuthContext,
  query: ListClientServicesQuery
) {
  assertCanAccessServices(authContext);

  const { page, limit } = query;
  const skip = (page - 1) * limit;

  const where: Prisma.ClientServiceWhereInput = {
    officeId: authContext.officeId,
    ...(query.category
      ? {
          officeService: {
            category: query.category,
          },
        }
      : {}),
    ...(query.officeServiceId ? { officeServiceId: query.officeServiceId } : {}),
    ...(query.filingStatus
      ? { filingStatus: query.filingStatus }
      : query.pendingOnly
        ? { filingStatus: { in: OPEN_WORK_STATUSES } }
        : {}),
    ...(query.financialYear ? { financialYear: query.financialYear } : {}),
    ...(query.quarter ? { quarter: query.quarter } : {}),
    ...(query.assignedToId ? { assignedToId: query.assignedToId } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.search
      ? {
          OR: [
            { serviceNameSnapshot: { contains: query.search } },
            { serviceReference: { contains: query.search } },
            { applicationReference: { contains: query.search } },
            { client: { name: { contains: query.search } } },
            { client: { clientCode: { contains: query.search } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.clientService.findMany({
      where,
      include: clientServiceInclude,
      orderBy: [{ dueDate: 'asc' }, { receivedDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.clientService.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    services: items.map(sanitizeClientService),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
    },
  };
}

export async function getClientServiceById(
  authContext: AuthContext,
  serviceId: string
) {
  assertCanAccessServices(authContext);

  const record = await prisma.clientService.findFirst({
    where: {
      id: serviceId,
      officeId: authContext.officeId,
    },
    include: clientServiceInclude,
  });

  if (!record) {
    throw new NotFoundError('Client service record not found');
  }

  return sanitizeClientService(record);
}

export async function updateClientService(
  authContext: AuthContext,
  serviceId: string,
  input: UpdateClientServiceInput,
  meta: RequestMeta
) {
  assertCanAccessServices(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating client services'
  );

  const existing = await prisma.clientService.findFirst({
    where: {
      id: serviceId,
      officeId: authContext.officeId,
    },
    include: {
      officeService: true,
    },
  });

  if (!existing) {
    throw new NotFoundError('Client service record not found');
  }

  let targetOfficeService = existing.officeService;
  let nextSnapshot = existing.serviceNameSnapshot;

  if (
    input.officeServiceId !== undefined &&
    input.officeServiceId !== existing.officeServiceId
  ) {
    const newCatalogue = await prisma.officeService.findFirst({
      where: {
        id: input.officeServiceId,
        officeId: authContext.officeId,
      },
    });
    if (!newCatalogue) {
      throw new NotFoundError('Service catalogue item not found in your office');
    }
    if (!newCatalogue.isActive) {
      throw new BadRequestError(
        'Cannot switch work to an inactive service catalogue entry'
      );
    }
    targetOfficeService = newCatalogue;
    nextSnapshot = newCatalogue.serviceName;
  }

  if (input.assignedToId) {
    await verifyOfficeAssignee(authContext.officeId, input.assignedToId);
  }

  const nextFinancialYear =
    input.financialYear !== undefined
      ? input.financialYear
      : existing.financialYear;
  const nextQuarter =
    input.quarter !== undefined ? input.quarter : existing.quarter;
  const nextStatus = input.filingStatus ?? existing.filingStatus;
  const nextReceivedDate = input.receivedDate ?? existing.receivedDate;
  const nextDueDate =
    input.dueDate !== undefined ? input.dueDate : existing.dueDate;
  const nextCompletionDate =
    input.completionDate !== undefined
      ? input.completionDate
      : existing.completionDate;
  const nextAppRef =
    input.applicationReference !== undefined
      ? input.applicationReference
      : existing.applicationReference;

  validateTDSPeriodRules(
    targetOfficeService.category,
    targetOfficeService.serviceName,
    nextFinancialYear,
    nextQuarter
  );

  if (nextDueDate && nextDueDate < nextReceivedDate) {
    throw new BadRequestError('Due date cannot be earlier than received date');
  }
  if (nextCompletionDate && nextCompletionDate < nextReceivedDate) {
    throw new BadRequestError(
      'Completion date cannot be earlier than received date'
    );
  }

  if (nextStatus === ClientServiceStatus.SUBMITTED) {
    if (input.confirmSubmitted === false) {
      throw new BadRequestError(
        'Explicit confirmation is required to mark service as SUBMITTED'
      );
    }
    if (!nextAppRef) {
      throw new BadRequestError(
        'Application or acknowledgement reference is required when marking SUBMITTED'
      );
    }
  }

  if (nextStatus === ClientServiceStatus.COMPLETED) {
    if (input.confirmCompleted === false) {
      throw new BadRequestError(
        'Explicit confirmation is required to mark service as COMPLETED'
      );
    }
    if (!nextCompletionDate) {
      throw new BadRequestError(
        'Completion date is required when marking service COMPLETED'
      );
    }
  }

  await assertNoDuplicatePeriodicTDS({
    officeId: authContext.officeId,
    clientId: existing.clientId,
    officeServiceId: targetOfficeService.id,
    category: targetOfficeService.category,
    financialYear: nextFinancialYear,
    quarter: nextQuarter,
    filingStatus: nextStatus,
    excludeId: existing.id,
  });

  if (
    input.serviceReference !== undefined &&
    input.serviceReference !== existing.serviceReference &&
    input.serviceReference !== null
  ) {
    const dupRef = await prisma.clientService.findFirst({
      where: {
        officeId: authContext.officeId,
        serviceReference: input.serviceReference,
        id: { not: existing.id },
      },
      select: { id: true },
    });
    if (dupRef) {
      throw new ConflictError(
        'A service record with this service reference already exists in your office'
      );
    }
  }

  try {
    await prisma.clientService.updateMany({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      data: {
        ...(input.officeServiceId !== undefined
          ? {
              officeServiceId: targetOfficeService.id,
              serviceNameSnapshot: nextSnapshot,
            }
          : {}),
        ...(input.serviceReference !== undefined
          ? { serviceReference: input.serviceReference }
          : {}),
        ...(input.financialYear !== undefined
          ? { financialYear: input.financialYear }
          : {}),
        ...(input.quarter !== undefined ? { quarter: input.quarter } : {}),
        ...(input.applicationReference !== undefined
          ? { applicationReference: input.applicationReference }
          : {}),
        ...(input.filingStatus !== undefined
          ? { filingStatus: input.filingStatus }
          : {}),
        ...(input.receivedDate !== undefined
          ? { receivedDate: input.receivedDate }
          : {}),
        ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
        ...(input.completionDate !== undefined
          ? { completionDate: input.completionDate }
          : {}),
        ...(input.assignedToId !== undefined
          ? { assignedToId: input.assignedToId }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
    });

    const updated = await prisma.clientService.findFirstOrThrow({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      include: clientServiceInclude,
    });

    await recordAuditLog(prisma, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'CLIENT_SERVICE_UPDATED',
      targetType: 'ClientService',
      targetId: updated.id,
      metadata: {
        updatedFields: Object.keys(input),
        filingStatus: updated.filingStatus,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    if (
      input.assignedToId !== undefined &&
      input.assignedToId !== existing.assignedToId
    ) {
      await recordAuditLog(prisma, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'CLIENT_SERVICE_ASSIGNED',
        targetType: 'ClientService',
        targetId: updated.id,
        metadata: {
          previousAssignedToId: existing.assignedToId,
          newAssignedToId: updated.assignedToId,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    return sanitizeClientService(updated);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'A duplicate service reference or service record conflict occurred'
      );
    }
    throw err;
  }
}

export async function updateClientServiceStatus(
  authContext: AuthContext,
  serviceId: string,
  input: UpdateClientServiceStatusInput,
  meta: RequestMeta
) {
  assertCanAccessServices(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating client service status'
  );

  const existing = await prisma.clientService.findFirst({
    where: {
      id: serviceId,
      officeId: authContext.officeId,
    },
    include: {
      officeService: true,
    },
  });

  if (!existing) {
    throw new NotFoundError('Client service record not found');
  }

  if (
    input.completionDate &&
    input.completionDate < existing.receivedDate
  ) {
    throw new BadRequestError(
      'Completion date cannot be earlier than received date'
    );
  }

  // Re-opening from CANCELLED back to active work should still respect active TDS uniqueness
  if (
    existing.filingStatus === ClientServiceStatus.CANCELLED &&
    input.filingStatus !== ClientServiceStatus.CANCELLED
  ) {
    await assertNoDuplicatePeriodicTDS({
      officeId: authContext.officeId,
      clientId: existing.clientId,
      officeServiceId: existing.officeServiceId,
      category: existing.officeService.category,
      financialYear: existing.financialYear,
      quarter: existing.quarter,
      filingStatus: input.filingStatus,
      excludeId: existing.id,
    });
  }

  await prisma.clientService.updateMany({
    where: {
      id: existing.id,
      officeId: authContext.officeId,
    },
    data: {
      filingStatus: input.filingStatus,
      ...(input.applicationReference !== undefined
        ? { applicationReference: input.applicationReference }
        : {}),
      ...(input.completionDate !== undefined
        ? { completionDate: input.completionDate }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    },
  });

  const updated = await prisma.clientService.findFirstOrThrow({
    where: {
      id: existing.id,
      officeId: authContext.officeId,
    },
    include: clientServiceInclude,
  });

  await recordAuditLog(prisma, {
    officeId: authContext.officeId,
    actorUserId: authContext.userId,
    action: 'CLIENT_SERVICE_STATUS_UPDATED',
    targetType: 'ClientService',
    targetId: updated.id,
    metadata: {
      previousStatus: existing.filingStatus,
      newStatus: updated.filingStatus,
      applicationReference: updated.applicationReference,
      completionDate: updated.completionDate,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return sanitizeClientService(updated);
}

// ---------- Stats, Upcoming & Overdue ----------

export async function getServiceStats(authContext: AuthContext) {
  assertCanAccessServices(authContext);
  await ensureOfficeServiceDefaults(authContext.officeId);

  const officeId = authContext.officeId;
  const startOfToday = getStartOfTodayInOfficeTz();
  const upcomingCutoff = new Date(
    startOfToday.getTime() + 14 * 24 * 60 * 60 * 1000
  );

  const [
    totalServices,
    notStartedServices,
    inProgressServices,
    informationPendingServices,
    submittedServices,
    completedServices,
    rejectedServices,
    cancelledServices,
    overdueServices,
    upcomingDeadlinesCount,
    activeCatalogueCount,
    totalCatalogueCount,
    tdsCount,
    panCount,
    tanCount,
    businessRegistrationCount,
    msmeUdyamCount,
    otherCategoryCount,
  ] = await Promise.all([
    prisma.clientService.count({ where: { officeId } }),
    prisma.clientService.count({
      where: { officeId, filingStatus: ClientServiceStatus.NOT_STARTED },
    }),
    prisma.clientService.count({
      where: { officeId, filingStatus: ClientServiceStatus.IN_PROGRESS },
    }),
    prisma.clientService.count({
      where: { officeId, filingStatus: ClientServiceStatus.INFORMATION_PENDING },
    }),
    prisma.clientService.count({
      where: { officeId, filingStatus: ClientServiceStatus.SUBMITTED },
    }),
    prisma.clientService.count({
      where: { officeId, filingStatus: ClientServiceStatus.COMPLETED },
    }),
    prisma.clientService.count({
      where: { officeId, filingStatus: ClientServiceStatus.REJECTED },
    }),
    prisma.clientService.count({
      where: { officeId, filingStatus: ClientServiceStatus.CANCELLED },
    }),
    prisma.clientService.count({
      where: {
        officeId,
        filingStatus: { in: OPEN_WORK_STATUSES },
        dueDate: { lt: startOfToday },
      },
    }),
    prisma.clientService.count({
      where: {
        officeId,
        filingStatus: { in: OPEN_WORK_STATUSES },
        dueDate: { gte: startOfToday, lte: upcomingCutoff },
      },
    }),
    prisma.officeService.count({
      where: { officeId, isActive: true },
    }),
    prisma.officeService.count({
      where: { officeId },
    }),
    prisma.clientService.count({
      where: { officeId, officeService: { category: ServiceCategory.TDS } },
    }),
    prisma.clientService.count({
      where: { officeId, officeService: { category: ServiceCategory.PAN } },
    }),
    prisma.clientService.count({
      where: { officeId, officeService: { category: ServiceCategory.TAN } },
    }),
    prisma.clientService.count({
      where: {
        officeId,
        officeService: { category: ServiceCategory.BUSINESS_REGISTRATION },
      },
    }),
    prisma.clientService.count({
      where: {
        officeId,
        officeService: { category: ServiceCategory.MSME_UDYAM },
      },
    }),
    prisma.clientService.count({
      where: { officeId, officeService: { category: ServiceCategory.OTHER } },
    }),
  ]);

  return {
    totalServices,
    notStartedServices,
    inProgressServices,
    informationPendingServices,
    submittedServices,
    completedServices,
    rejectedServices,
    cancelledServices,
    overdueServices,
    upcomingDeadlinesCount,
    activeCatalogueCount,
    totalCatalogueCount,
    byCategory: {
      TDS: tdsCount,
      PAN: panCount,
      TAN: tanCount,
      BUSINESS_REGISTRATION: businessRegistrationCount,
      MSME_UDYAM: msmeUdyamCount,
      OTHER: otherCategoryCount,
    },
  };
}

export async function getUpcomingServices(
  authContext: AuthContext,
  query: UpcomingServicesQuery
) {
  assertCanAccessServices(authContext);

  const startOfToday = getStartOfTodayInOfficeTz();
  const cutoff = new Date(
    startOfToday.getTime() + query.days * 24 * 60 * 60 * 1000
  );

  const items = await prisma.clientService.findMany({
    where: {
      officeId: authContext.officeId,
      filingStatus: { in: OPEN_WORK_STATUSES },
      dueDate: {
        gte: startOfToday,
        lte: cutoff,
      },
    },
    include: clientServiceInclude,
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    take: query.limit,
  });

  return items.map(sanitizeClientService);
}

export async function getOverdueServices(
  authContext: AuthContext,
  query: OverdueServicesQuery
) {
  assertCanAccessServices(authContext);

  const startOfToday = getStartOfTodayInOfficeTz();

  const items = await prisma.clientService.findMany({
    where: {
      officeId: authContext.officeId,
      filingStatus: { in: OPEN_WORK_STATUSES },
      dueDate: {
        lt: startOfToday,
      },
    },
    include: clientServiceInclude,
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    take: query.limit,
  });

  return items.map(sanitizeClientService);
}
