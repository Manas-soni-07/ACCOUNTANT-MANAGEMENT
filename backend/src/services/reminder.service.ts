import {
  ClientServiceStatus,
  DocumentRequestStatus,
  GSTFilingStatus,
  ITRFilingStatus,
  Prisma,
  ReminderPriority,
  ReminderStatus,
  ReminderType,
  RoleCode,
} from '../generated/prisma';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import {
  addCalendarDaysToDateKey,
  getDateKeyInTimezone,
  getEndOfDayInOfficeTz,
  getStartOfDayInOfficeTz,
} from '../utils/timezone';
import {
  CreateReminderInput,
  ListRemindersQuery,
  OverdueRemindersQuery,
  UpcomingRemindersQuery,
  UpdateReminderInput,
  UpdateReminderStatusInput,
} from '../validators/reminder.validator';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import { assertSubscriptionAllowsWrite } from './subscription.service';

function assertCanAccessReminders(authContext: AuthContext): void {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(
      'Only office owners and accountants can access Reminders management'
    );
  }
}

interface ReminderWithRelations {
  id: string;
  officeId: string;
  clientId: string | null;
  title: string;
  description: string | null;
  followUpNotes: string | null;
  reminderType: ReminderType;
  priority: ReminderPriority;
  dueAt: Date;
  status: ReminderStatus;
  assignedToId: string | null;
  createdById: string;
  completedAt: Date | null;
  completedById: string | null;
  gstReturnId: string | null;
  incomeTaxReturnId: string | null;
  clientServiceId: string | null;
  documentRequestId: string | null;
  createdAt: Date;
  updatedAt: Date;
  client?: {
    id: string;
    clientCode: string;
    name: string;
    mobile: string;
  } | null;
  assignedTo?: {
    id: string;
    fullName: string;
  } | null;
  createdBy?: {
    id: string;
    fullName: string;
  } | null;
  completedBy?: {
    id: string;
    fullName: string;
  } | null;
  gstReturn?: {
    id: string;
    returnType: string;
    financialYear: string;
    taxPeriod: string;
    filingStatus: string;
  } | null;
  incomeTaxReturn?: {
    id: string;
    returnType: string;
    assessmentYear: string;
    filingStatus: string;
  } | null;
  clientService?: {
    id: string;
    serviceNameSnapshot: string;
    serviceReference: string | null;
    filingStatus: string;
  } | null;
  documentRequest?: {
    id: string;
    documentName: string;
    category: string;
    status: string;
  } | null;
}

const reminderInclude = {
  client: {
    select: {
      id: true,
      clientCode: true,
      name: true,
      mobile: true,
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
} as const;

function sanitizeReminder(record: ReminderWithRelations) {
  const now = new Date();
  const isOverdue = Boolean(
    record.status === ReminderStatus.PENDING && record.dueAt < now
  );

  return {
    id: record.id,
    clientId: record.clientId,
    title: record.title,
    description: record.description,
    followUpNotes: record.followUpNotes,
    reminderType: record.reminderType,
    priority: record.priority,
    dueAt: record.dueAt,
    timezone: env.APP_TIMEZONE,
    status: record.status,
    isOverdue,
    assignedToId: record.assignedToId,
    assignedToName: record.assignedTo?.fullName ?? null,
    createdById: record.createdById,
    createdByName: record.createdBy?.fullName ?? null,
    completedAt: record.completedAt,
    completedByName: record.completedBy?.fullName ?? null,
    gstReturnId: record.gstReturnId,
    incomeTaxReturnId: record.incomeTaxReturnId,
    clientServiceId: record.clientServiceId,
    documentRequestId: record.documentRequestId,
    client: record.client ?? null,
    gstReturn: record.gstReturn ?? null,
    incomeTaxReturn: record.incomeTaxReturn ?? null,
    clientService: record.clientService ?? null,
    documentRequest: record.documentRequest ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

async function verifyOfficeAssignee(
  tx: Prisma.TransactionClient,
  officeId: string,
  assignedToId: string
): Promise<void> {
  const assignee = await tx.user.findFirst({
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
      'Cannot assign reminders to an inactive team member'
    );
  }
  if (
    assignee.role.code !== RoleCode.OWNER &&
    assignee.role.code !== RoleCode.ACCOUNTANT
  ) {
    throw new BadRequestError(
      'Reminders can only be assigned to an Owner or Accountant'
    );
  }
}

async function verifyReminderLinks(
  tx: Prisma.TransactionClient,
  officeId: string,
  links: {
    clientId: string | null;
    gstReturnId: string | null;
    incomeTaxReturnId: string | null;
    clientServiceId: string | null;
    documentRequestId: string | null;
  }
): Promise<string | null> {
  let effectiveClientId = links.clientId;

  if (effectiveClientId) {
    const client = await tx.client.findFirst({
      where: { id: effectiveClientId, officeId },
      select: { id: true },
    });
    if (!client) {
      throw new NotFoundError('Client not found in your office');
    }
  }

  const assertClientMatch = (linkedClientId: string, label: string) => {
    if (effectiveClientId && linkedClientId !== effectiveClientId) {
      throw new BadRequestError(
        `Linked ${label} does not belong to the selected client`
      );
    }
    if (!effectiveClientId) {
      effectiveClientId = linkedClientId;
    }
  };

  if (links.gstReturnId) {
    const gst = await tx.gSTReturn.findFirst({
      where: { id: links.gstReturnId, officeId },
      select: { id: true, clientId: true },
    });
    if (!gst) {
      throw new NotFoundError('Linked GST return not found in your office');
    }
    assertClientMatch(gst.clientId, 'GST return');
  }

  if (links.incomeTaxReturnId) {
    const itr = await tx.incomeTaxReturn.findFirst({
      where: { id: links.incomeTaxReturnId, officeId },
      select: { id: true, clientId: true },
    });
    if (!itr) {
      throw new NotFoundError('Linked ITR record not found in your office');
    }
    assertClientMatch(itr.clientId, 'ITR record');
  }

  if (links.clientServiceId) {
    const svc = await tx.clientService.findFirst({
      where: { id: links.clientServiceId, officeId },
      select: { id: true, clientId: true },
    });
    if (!svc) {
      throw new NotFoundError('Linked client service not found in your office');
    }
    assertClientMatch(svc.clientId, 'client service');
  }

  if (links.documentRequestId) {
    const reqRecord = await tx.clientDocumentRequest.findFirst({
      where: { id: links.documentRequestId, officeId },
      select: { id: true, clientId: true },
    });
    if (!reqRecord) {
      throw new NotFoundError('Linked document request not found in your office');
    }
    assertClientMatch(reqRecord.clientId, 'document request');
  }

  return effectiveClientId;
}

export async function listReminderAssignees(authContext: AuthContext) {
  assertCanAccessReminders(authContext);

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

export async function createReminder(
  authContext: AuthContext,
  input: CreateReminderInput,
  meta: RequestMeta
) {
  assertCanAccessReminders(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'creating reminders'
  );

  const created = await prisma.$transaction(async (tx) => {
    if (input.assignedToId) {
      await verifyOfficeAssignee(tx, authContext.officeId, input.assignedToId);
    }

    const effectiveClientId = await verifyReminderLinks(tx, authContext.officeId, {
      clientId: input.clientId ?? null,
      gstReturnId: input.gstReturnId ?? null,
      incomeTaxReturnId: input.incomeTaxReturnId ?? null,
      clientServiceId: input.clientServiceId ?? null,
      documentRequestId: input.documentRequestId ?? null,
    });

    const reminder = await tx.reminder.create({
      data: {
        officeId: authContext.officeId,
        clientId: effectiveClientId,
        title: input.title,
        description: input.description ?? null,
        followUpNotes: input.followUpNotes ?? null,
        reminderType: input.reminderType,
        priority: input.priority,
        dueAt: input.dueAt,
        status: ReminderStatus.PENDING,
        assignedToId: input.assignedToId ?? null,
        createdById: authContext.userId,
        gstReturnId: input.gstReturnId ?? null,
        incomeTaxReturnId: input.incomeTaxReturnId ?? null,
        clientServiceId: input.clientServiceId ?? null,
        documentRequestId: input.documentRequestId ?? null,
      },
      include: reminderInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'REMINDER_CREATED',
      targetType: 'Reminder',
      targetId: reminder.id,
      metadata: {
        reminderType: input.reminderType,
        priority: input.priority,
        dueAt: input.dueAt.toISOString(),
        assignedToId: input.assignedToId ?? null,
        clientId: effectiveClientId,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return reminder;
  });

  return sanitizeReminder(created as unknown as ReminderWithRelations);
}

export async function listReminders(
  authContext: AuthContext,
  query: ListRemindersQuery
) {
  assertCanAccessReminders(authContext);

  const where: Prisma.ReminderWhereInput = {
    officeId: authContext.officeId,
  };

  if (query.reminderType) where.reminderType = query.reminderType;
  if (query.priority) where.priority = query.priority;
  if (query.status) where.status = query.status;
  if (query.assignedToId) where.assignedToId = query.assignedToId;
  if (query.clientId) where.clientId = query.clientId;

  if (query.dateFrom || query.dateTo) {
    where.dueAt = {
      ...(query.dateFrom
        ? { gte: getStartOfDayInOfficeTz(query.dateFrom) }
        : {}),
      ...(query.dateTo ? { lte: getEndOfDayInOfficeTz(query.dateTo) } : {}),
    };
  }

  if (query.search) {
    where.OR = [
      { title: { contains: query.search } },
      { description: { contains: query.search } },
      { client: { name: { contains: query.search } } },
      { client: { clientCode: { contains: query.search } } },
    ];
  }

  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    prisma.reminder.findMany({
      where,
      include: reminderInclude,
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.reminder.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    reminders: items.map((r) =>
      sanitizeReminder(r as unknown as ReminderWithRelations)
    ),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNextPage: query.page < totalPages,
    },
  };
}

export async function getReminderById(
  authContext: AuthContext,
  reminderId: string
) {
  assertCanAccessReminders(authContext);

  const reminder = await prisma.reminder.findFirst({
    where: {
      id: reminderId,
      officeId: authContext.officeId,
    },
    include: reminderInclude,
  });

  if (!reminder) {
    throw new NotFoundError('Reminder not found');
  }

  return sanitizeReminder(reminder as unknown as ReminderWithRelations);
}

export async function updateReminder(
  authContext: AuthContext,
  reminderId: string,
  input: UpdateReminderInput,
  meta: RequestMeta
) {
  assertCanAccessReminders(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating reminders'
  );

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.reminder.findFirst({
      where: {
        id: reminderId,
        officeId: authContext.officeId,
      },
    });

    if (!existing) {
      throw new NotFoundError('Reminder not found');
    }

    if (input.assignedToId) {
      await verifyOfficeAssignee(tx, authContext.officeId, input.assignedToId);
    }

    const nextLinks = {
      clientId:
        input.clientId !== undefined ? input.clientId : existing.clientId,
      gstReturnId:
        input.gstReturnId !== undefined
          ? input.gstReturnId
          : existing.gstReturnId,
      incomeTaxReturnId:
        input.incomeTaxReturnId !== undefined
          ? input.incomeTaxReturnId
          : existing.incomeTaxReturnId,
      clientServiceId:
        input.clientServiceId !== undefined
          ? input.clientServiceId
          : existing.clientServiceId,
      documentRequestId:
        input.documentRequestId !== undefined
          ? input.documentRequestId
          : existing.documentRequestId,
    };

    const effectiveClientId = await verifyReminderLinks(
      tx,
      authContext.officeId,
      nextLinks
    );

    await tx.reminder.updateMany({
      where: {
        id: reminderId,
        officeId: authContext.officeId,
      },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.followUpNotes !== undefined
          ? { followUpNotes: input.followUpNotes }
          : {}),
        ...(input.reminderType !== undefined
          ? { reminderType: input.reminderType }
          : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.dueAt !== undefined ? { dueAt: input.dueAt } : {}),
        ...(input.assignedToId !== undefined
          ? { assignedToId: input.assignedToId }
          : {}),
        clientId: effectiveClientId,
        ...(input.gstReturnId !== undefined
          ? { gstReturnId: input.gstReturnId }
          : {}),
        ...(input.incomeTaxReturnId !== undefined
          ? { incomeTaxReturnId: input.incomeTaxReturnId }
          : {}),
        ...(input.clientServiceId !== undefined
          ? { clientServiceId: input.clientServiceId }
          : {}),
        ...(input.documentRequestId !== undefined
          ? { documentRequestId: input.documentRequestId }
          : {}),
      },
    });

    const refreshed = await tx.reminder.findFirstOrThrow({
      where: {
        id: reminderId,
        officeId: authContext.officeId,
      },
      include: reminderInclude,
    });

    const assignmentChanged =
      input.assignedToId !== undefined &&
      input.assignedToId !== existing.assignedToId;

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: assignmentChanged ? 'REMINDER_ASSIGNED' : 'REMINDER_UPDATED',
      targetType: 'Reminder',
      targetId: reminderId,
      metadata: {
        updatedFields: Object.keys(input),
        previousAssignedToId: existing.assignedToId,
        newAssignedToId: refreshed.assignedToId,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return refreshed;
  });

  return sanitizeReminder(updated as unknown as ReminderWithRelations);
}

export async function updateReminderStatus(
  authContext: AuthContext,
  reminderId: string,
  input: UpdateReminderStatusInput,
  meta: RequestMeta
) {
  assertCanAccessReminders(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating reminder status'
  );

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.reminder.findFirst({
      where: {
        id: reminderId,
        officeId: authContext.officeId,
      },
    });

    if (!existing) {
      throw new NotFoundError('Reminder not found');
    }

    const isCompleted = input.status === ReminderStatus.COMPLETED;
    const completedAt = isCompleted ? new Date() : null;
    const completedById = isCompleted ? authContext.userId : null;

    await tx.reminder.updateMany({
      where: {
        id: reminderId,
        officeId: authContext.officeId,
      },
      data: {
        status: input.status,
        completedAt,
        completedById,
        ...(input.followUpNotes !== undefined
          ? { followUpNotes: input.followUpNotes }
          : {}),
      },
    });

    const refreshed = await tx.reminder.findFirstOrThrow({
      where: {
        id: reminderId,
        officeId: authContext.officeId,
      },
      include: reminderInclude,
    });

    const action =
      input.status === ReminderStatus.COMPLETED
        ? 'REMINDER_COMPLETED'
        : input.status === ReminderStatus.CANCELLED
          ? 'REMINDER_CANCELLED'
          : 'REMINDER_STATUS_UPDATED';

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action,
      targetType: 'Reminder',
      targetId: reminderId,
      metadata: {
        previousStatus: existing.status,
        newStatus: input.status,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return refreshed;
  });

  return sanitizeReminder(updated as unknown as ReminderWithRelations);
}

export async function getUpcomingReminders(
  authContext: AuthContext,
  query: UpcomingRemindersQuery
) {
  assertCanAccessReminders(authContext);

  const now = new Date();
  const todayKey = getDateKeyInTimezone(now);
  const cutoffKey = addCalendarDaysToDateKey(todayKey, query.days);
  const endWindow = getEndOfDayInOfficeTz(
    new Date(`${cutoffKey}T12:00:00.000Z`)
  );

  const items = await prisma.reminder.findMany({
    where: {
      officeId: authContext.officeId,
      status: ReminderStatus.PENDING,
      dueAt: {
        gte: now,
        lte: endWindow,
      },
    },
    include: reminderInclude,
    orderBy: [{ dueAt: 'asc' }],
    take: query.limit,
  });

  return items.map((r) =>
    sanitizeReminder(r as unknown as ReminderWithRelations)
  );
}

export async function getOverdueReminders(
  authContext: AuthContext,
  query: OverdueRemindersQuery
) {
  assertCanAccessReminders(authContext);

  const now = new Date();
  const items = await prisma.reminder.findMany({
    where: {
      officeId: authContext.officeId,
      status: ReminderStatus.PENDING,
      dueAt: {
        lt: now,
      },
    },
    include: reminderInclude,
    orderBy: [{ dueAt: 'asc' }],
    take: query.limit,
  });

  return items.map((r) =>
    sanitizeReminder(r as unknown as ReminderWithRelations)
  );
}

export async function getDerivedDeadlines(
  authContext: AuthContext,
  days = 14
) {
  assertCanAccessReminders(authContext);

  const todayKey = getDateKeyInTimezone(new Date());
  const cutoffKey = addCalendarDaysToDateKey(todayKey, days);
  const cutoffDate = new Date(`${cutoffKey}T23:59:59.999Z`);

  const [gstReturns, itrReturns, services, docRequests] = await Promise.all([
    prisma.gSTReturn.findMany({
      where: {
        officeId: authContext.officeId,
        filingStatus: {
          in: [
            GSTFilingStatus.NOT_STARTED,
            GSTFilingStatus.IN_PROGRESS,
            GSTFilingStatus.READY_TO_FILE,
          ],
        },
        dueDate: { lte: cutoffDate },
      },
      include: {
        client: { select: { id: true, name: true, clientCode: true } },
      },
      orderBy: [{ dueDate: 'asc' }],
      take: 25,
    }),
    prisma.incomeTaxReturn.findMany({
      where: {
        officeId: authContext.officeId,
        filingStatus: {
          in: [
            ITRFilingStatus.NOT_STARTED,
            ITRFilingStatus.IN_PROGRESS,
            ITRFilingStatus.INFORMATION_PENDING,
            ITRFilingStatus.READY_TO_FILE,
          ],
        },
        dueDate: { lte: cutoffDate },
      },
      include: {
        client: { select: { id: true, name: true, clientCode: true } },
      },
      orderBy: [{ dueDate: 'asc' }],
      take: 25,
    }),
    prisma.clientService.findMany({
      where: {
        officeId: authContext.officeId,
        filingStatus: {
          in: [
            ClientServiceStatus.NOT_STARTED,
            ClientServiceStatus.IN_PROGRESS,
            ClientServiceStatus.INFORMATION_PENDING,
          ],
        },
        dueDate: { lte: cutoffDate },
      },
      include: {
        client: { select: { id: true, name: true, clientCode: true } },
      },
      orderBy: [{ dueDate: 'asc' }],
      take: 25,
    }),
    prisma.clientDocumentRequest.findMany({
      where: {
        officeId: authContext.officeId,
        status: DocumentRequestStatus.REQUESTED,
        dueDate: { lte: cutoffDate },
      },
      include: {
        client: { select: { id: true, name: true, clientCode: true } },
      },
      orderBy: [{ dueDate: 'asc' }],
      take: 25,
    }),
  ]);

  const items: Array<{
    sourceType: 'GST_RETURN' | 'ITR' | 'CLIENT_SERVICE' | 'DOCUMENT_REQUEST';
    sourceId: string;
    title: string;
    clientId: string;
    clientName: string;
    clientCode: string;
    dueDate: Date;
    isOverdue: boolean;
  }> = [];

  for (const g of gstReturns) {
    const dueKey = g.dueDate.toISOString().slice(0, 10);
    items.push({
      sourceType: 'GST_RETURN',
      sourceId: g.id,
      title: `${g.returnType} (${g.taxPeriod}, FY ${g.financialYear})`,
      clientId: g.clientId,
      clientName: g.client.name,
      clientCode: g.client.clientCode,
      dueDate: g.dueDate,
      isOverdue: dueKey < todayKey,
    });
  }

  for (const itr of itrReturns) {
    const dueKey = itr.dueDate.toISOString().slice(0, 10);
    items.push({
      sourceType: 'ITR',
      sourceId: itr.id,
      title: `${itr.returnType} (AY ${itr.assessmentYear})`,
      clientId: itr.clientId,
      clientName: itr.client.name,
      clientCode: itr.client.clientCode,
      dueDate: itr.dueDate,
      isOverdue: dueKey < todayKey,
    });
  }

  for (const svc of services) {
    if (!svc.dueDate) continue;
    const dueKey = svc.dueDate.toISOString().slice(0, 10);
    items.push({
      sourceType: 'CLIENT_SERVICE',
      sourceId: svc.id,
      title: svc.serviceNameSnapshot,
      clientId: svc.clientId,
      clientName: svc.client.name,
      clientCode: svc.client.clientCode,
      dueDate: svc.dueDate,
      isOverdue: dueKey < todayKey,
    });
  }

  for (const req of docRequests) {
    if (!req.dueDate) continue;
    const dueKey = req.dueDate.toISOString().slice(0, 10);
    items.push({
      sourceType: 'DOCUMENT_REQUEST',
      sourceId: req.id,
      title: `Doc Request: ${req.documentName}`,
      clientId: req.clientId,
      clientName: req.client.name,
      clientCode: req.client.clientCode,
      dueDate: req.dueDate,
      isOverdue: dueKey < todayKey,
    });
  }

  items.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

  return {
    overdueDeadlines: items.filter((i) => i.isOverdue),
    upcomingDeadlines: items.filter((i) => !i.isOverdue),
  };
}

export async function getReminderStats(authContext: AuthContext) {
  assertCanAccessReminders(authContext);

  const now = new Date();
  const todayKey = getDateKeyInTimezone(now);
  const upcomingCutoffKey = addCalendarDaysToDateKey(todayKey, 7);
  const upcomingEnd = getEndOfDayInOfficeTz(
    new Date(`${upcomingCutoffKey}T12:00:00.000Z`)
  );

  const [reminders, derived] = await Promise.all([
    prisma.reminder.findMany({
      where: { officeId: authContext.officeId },
      select: {
        id: true,
        status: true,
        dueAt: true,
        priority: true,
      },
    }),
    getDerivedDeadlines(authContext, 14),
  ]);

  let pendingCount = 0;
  let dueTodayCount = 0;
  let overdueCount = 0;
  let upcomingCount = 0;
  let completedCount = 0;
  let cancelledCount = 0;
  let urgentPendingCount = 0;

  for (const r of reminders) {
    if (r.status === ReminderStatus.COMPLETED) {
      completedCount += 1;
      continue;
    }
    if (r.status === ReminderStatus.CANCELLED) {
      cancelledCount += 1;
      continue;
    }
    pendingCount += 1;
    if (getDateKeyInTimezone(r.dueAt) === todayKey) {
      dueTodayCount += 1;
    }
    if (r.priority === ReminderPriority.URGENT) {
      urgentPendingCount += 1;
    }
    if (r.dueAt < now) {
      overdueCount += 1;
    } else if (r.dueAt <= upcomingEnd) {
      upcomingCount += 1;
    }
  }

  return {
    timezone: env.APP_TIMEZONE,
    pendingCount,
    dueTodayCount,
    overdueCount,
    upcomingCount,
    completedCount,
    cancelledCount,
    urgentPendingCount,
    derivedOverdueWorkCount: derived.overdueDeadlines.length,
    derivedUpcomingWorkCount: derived.upcomingDeadlines.length,
  };
}
