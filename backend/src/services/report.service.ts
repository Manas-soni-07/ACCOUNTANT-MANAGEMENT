import {
  AttendanceStatus,
  ClientServiceStatus,
  ClientStatus,
  ClientType,
  DocumentCategory,
  DocumentRequestStatus,
  DocumentStatus,
  GSTFilingStatus,
  ITRFilingStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ReminderStatus,
  RoleCode,
  ServiceCategory,
} from '../generated/prisma';
import { isFeatureEnabled } from '../config/features';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import { buildCsvContent } from '../utils/csv';
import { ForbiddenError } from '../utils/errors';
import {
  decimalToPaise,
  formatInrFromPaise,
  paiseToNumber,
} from '../utils/money';
import {
  addCalendarDaysToDateKey,
  getDateKeyInTimezone,
  getEndOfDayInOfficeTz,
  getStartOfDayInOfficeTz,
  zonedDateTimeToUtc,
} from '../utils/timezone';
import {
  ActivityReportQuery,
  AttendanceReportQuery,
  ClientReportQuery,
  DocumentsReportQuery,
  GSTReportQuery,
  ITRReportQuery,
  OutstandingReportQuery,
  OverviewReportQuery,
  ParsedDateParam,
  PaymentsReportQuery,
  RemindersReportQuery,
  ReportType,
  ServicesReportQuery,
  StaffWorkloadReportQuery,
} from '../validators/report.validator';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import { computeUserWorkload } from './staff.service';
import {
  assertCanAccessAdvancedReports,
  assertCanExportCsv,
} from './subscription.service';

const EXPORT_ROW_LIMIT = 5000;

function assertCanAccessWorkReports(authContext: AuthContext): void {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(
      'Only authorized owners and accountants can access office reports'
    );
  }
}

function assertOwnerOnlyReport(authContext: AuthContext, label: string): void {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError(
      `Only office owners can access the ${label} report`
    );
  }
}

function buildDateRangeFilter(
  dateFrom?: ParsedDateParam,
  dateTo?: ParsedDateParam
): Prisma.DateTimeFilter | undefined {
  if (!dateFrom && !dateTo) {
    return undefined;
  }
  const filter: Prisma.DateTimeFilter = {};
  if (dateFrom) {
    filter.gte = getStartOfDayInOfficeTz(dateFrom.date);
  }
  if (dateTo) {
    filter.lte = getEndOfDayInOfficeTz(dateTo.date);
  }
  return filter;
}

function toCountMap<T extends string>(
  rows: Array<{ key: T; count: number }>,
  keys: readonly T[]
): Record<T, number> {
  const out = {} as Record<T, number>;
  for (const k of keys) {
    out[k] = 0;
  }
  for (const r of rows) {
    out[r.key] = r.count;
  }
  return out;
}

export async function logReportExportAudit(
  authContext: AuthContext,
  reportType: ReportType,
  rowCount: number,
  meta: RequestMeta
): Promise<void> {
  await recordAuditLog(prisma, {
    officeId: authContext.officeId,
    actorUserId: authContext.userId,
    action: 'REPORT_EXPORTED',
    targetType: 'Report',
    targetId: reportType,
    metadata: { reportType, rowCount },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

async function computeOfficeOutstandingMetrics(officeId: string) {
  const [services, activePayments, allocGroups] = await Promise.all([
    prisma.clientService.findMany({
      where: { officeId },
      select: {
        id: true,
        agreedFeeAmount: true,
      },
    }),
    prisma.clientPayment.aggregate({
      where: { officeId, status: PaymentStatus.ACTIVE },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.paymentAllocation.groupBy({
      by: ['clientServiceId'],
      where: {
        officeId,
        payment: { status: PaymentStatus.ACTIVE },
      },
      _sum: { allocatedAmount: true },
    }),
  ]);

  const allocatedByServicePaise = new Map<string, number>();
  let totalAllocatedPaise = 0;

  for (const g of allocGroups) {
    const amt = decimalToPaise(g._sum.allocatedAmount ?? 0);
    allocatedByServicePaise.set(g.clientServiceId, amt);
    totalAllocatedPaise += amt;
  }

  let totalAgreedFeesPaise = 0;
  let totalOutstandingPaise = 0;

  for (const svc of services) {
    const agreed = decimalToPaise(svc.agreedFeeAmount);
    const allocated = allocatedByServicePaise.get(svc.id) ?? 0;
    totalAgreedFeesPaise += agreed;
    totalOutstandingPaise += Math.max(0, agreed - allocated);
  }

  const totalReceivedPaise = decimalToPaise(activePayments._sum.amount ?? 0);
  const totalUnallocatedAdvancesPaise = Math.max(
    0,
    totalReceivedPaise - totalAllocatedPaise
  );

  return {
    totalAgreedFeesPaise,
    totalReceivedPaise,
    totalAllocatedPaise,
    totalOutstandingPaise,
    totalUnallocatedAdvancesPaise,
    activePaymentCount: activePayments._count._all,
  };
}

export async function getOverviewReport(
  authContext: AuthContext,
  query: OverviewReportQuery
) {
  assertCanAccessWorkReports(authContext);

  const officeId = authContext.officeId;
  const now = new Date();
  const startOfToday = getStartOfDayInOfficeTz(now);
  const todayKey = getDateKeyInTimezone(now);
  const upcomingCutoffKey = addCalendarDaysToDateKey(todayKey, 7);
  const upcomingEnd = zonedDateTimeToUtc(upcomingCutoffKey, 23, 59, 59, 999);
  const expiringCutoff = zonedDateTimeToUtc(
    addCalendarDaysToDateKey(todayKey, 30),
    23,
    59,
    59,
    999
  );
  const dateFilter = buildDateRangeFilter(query.dateFrom, query.dateTo);

  const [
    clientGroups,
    gstGroups,
    itrGroups,
    serviceGroups,
    paymentsRangeAgg,
    outstandingMetrics,
    pendingDocumentRequests,
    expiringDocuments,
    upcomingReminders,
    overdueReminders,
    pendingAssignments,
  ] = await Promise.all([
    prisma.client.groupBy({
      by: ['status'],
      where: { officeId },
      _count: { _all: true },
    }),
    prisma.gSTReturn.groupBy({
      by: ['filingStatus'],
      where: { officeId },
      _count: { _all: true },
    }),
    prisma.incomeTaxReturn.groupBy({
      by: ['filingStatus'],
      where: { officeId },
      _count: { _all: true },
    }),
    prisma.clientService.groupBy({
      by: ['filingStatus'],
      where: { officeId },
      _count: { _all: true },
    }),
    prisma.clientPayment.aggregate({
      where: {
        officeId,
        status: PaymentStatus.ACTIVE,
        ...(dateFilter ? { receivedAt: dateFilter } : {}),
      },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    computeOfficeOutstandingMetrics(officeId),
    prisma.clientDocumentRequest.count({
      where: { officeId, status: DocumentRequestStatus.REQUESTED },
    }),
    prisma.clientDocument.count({
      where: {
        officeId,
        status: DocumentStatus.ACTIVE,
        expiryDate: { not: null, lte: expiringCutoff },
      },
    }),
    prisma.reminder.count({
      where: {
        officeId,
        status: ReminderStatus.PENDING,
        dueAt: { gte: startOfToday, lte: upcomingEnd },
      },
    }),
    prisma.reminder.count({
      where: {
        officeId,
        status: ReminderStatus.PENDING,
        dueAt: { lt: now },
      },
    }),
    isFeatureEnabled('staffAssignments')
      ? prisma.workAssignment.count({
          where: {
            officeId,
            status: { in: ['PENDING', 'IN_PROGRESS'] },
          },
        })
      : Promise.resolve(0),
  ]);

  const clientMap = toCountMap(
    clientGroups.map((g) => ({ key: g.status, count: g._count._all })),
    Object.values(ClientStatus)
  );
  const gstMap = toCountMap(
    gstGroups.map((g) => ({ key: g.filingStatus, count: g._count._all })),
    Object.values(GSTFilingStatus)
  );
  const itrMap = toCountMap(
    itrGroups.map((g) => ({ key: g.filingStatus, count: g._count._all })),
    Object.values(ITRFilingStatus)
  );
  const svcMap = toCountMap(
    serviceGroups.map((g) => ({ key: g.filingStatus, count: g._count._all })),
    Object.values(ClientServiceStatus)
  );

  const rangeCollectedPaise = decimalToPaise(paymentsRangeAgg._sum.amount ?? 0);

  return {
    generatedAt: new Date(),
    clients: {
      totalClients: clientMap.ACTIVE + clientMap.INACTIVE,
      activeClients: clientMap.ACTIVE,
      inactiveClients: clientMap.INACTIVE,
    },
    gstReturnsByStatus: {
      ...gstMap,
      total: Object.values(gstMap).reduce((a, b) => a + b, 0),
    },
    itrReturnsByStatus: {
      ...itrMap,
      total: Object.values(itrMap).reduce((a, b) => a + b, 0),
    },
    clientServicesByStatus: {
      ...svcMap,
      total: Object.values(svcMap).reduce((a, b) => a + b, 0),
    },
    payments: {
      currency: 'INR' as const,
      paymentsCollected: paiseToNumber(rangeCollectedPaise),
      paymentsCollectedFormatted: formatInrFromPaise(rangeCollectedPaise),
      paymentCount: paymentsRangeAgg._count._all,
      outstandingServiceFees: paiseToNumber(
        outstandingMetrics.totalOutstandingPaise
      ),
      outstandingServiceFeesFormatted: formatInrFromPaise(
        outstandingMetrics.totalOutstandingPaise
      ),
      unallocatedAdvances: paiseToNumber(
        outstandingMetrics.totalUnallocatedAdvancesPaise
      ),
      unallocatedAdvancesFormatted: formatInrFromPaise(
        outstandingMetrics.totalUnallocatedAdvancesPaise
      ),
    },
    documentsAndReminders: {
      pendingDocumentRequests,
      expiringDocuments,
      upcomingReminders,
      overdueReminders,
    },
    assignments: {
      pendingAssignments,
    },
  };
}

export async function getClientsReport(
  authContext: AuthContext,
  query: ClientReportQuery
) {
  assertCanAccessWorkReports(authContext);

  const dateFilter = buildDateRangeFilter(query.dateFrom, query.dateTo);
  const where: Prisma.ClientWhereInput = {
    officeId: authContext.officeId,
    ...(query.clientType ? { clientType: query.clientType } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(dateFilter ? { createdAt: dateFilter } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search } },
            { clientCode: { contains: query.search } },
            { mobile: { contains: query.search } },
          ],
        }
      : {}),
  };

  const isCsv = query.format === 'csv';
  const skip = isCsv ? 0 : (query.page - 1) * query.limit;
  const take = isCsv ? EXPORT_ROW_LIMIT : query.limit;

  const [statusGroups, typeGroups, items, total] = await Promise.all([
    prisma.client.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
    }),
    prisma.client.groupBy({
      by: ['clientType'],
      where,
      _count: { _all: true },
    }),
    prisma.client.findMany({
      where,
      orderBy: [{ name: 'asc' }],
      skip,
      take,
      select: {
        id: true,
        clientCode: true,
        name: true,
        mobile: true,
        email: true,
        city: true,
        state: true,
        clientType: true,
        status: true,
        createdAt: true,
        _count: {
          select: {
            gstReturns: true,
            incomeTaxReturns: true,
            clientServices: true,
          },
        },
      },
    }),
    prisma.client.count({ where }),
  ]);

  const statusMap = toCountMap(
    statusGroups.map((g) => ({ key: g.status, count: g._count._all })),
    Object.values(ClientStatus)
  );
  const typeMap = toCountMap(
    typeGroups.map((g) => ({ key: g.clientType, count: g._count._all })),
    Object.values(ClientType)
  );

  return {
    summary: {
      totalClients: statusMap.ACTIVE + statusMap.INACTIVE,
      activeClients: statusMap.ACTIVE,
      inactiveClients: statusMap.INACTIVE,
      individualClients: typeMap.INDIVIDUAL,
      businessClients: typeMap.BUSINESS,
    },
    items: items.map((c) => ({
      id: c.id,
      clientCode: c.clientCode,
      name: c.name,
      mobile: c.mobile,
      email: c.email,
      city: c.city,
      state: c.state,
      clientType: c.clientType,
      status: c.status,
      gstReturnsCount: c._count.gstReturns,
      itrCount: c._count.incomeTaxReturns,
      servicesCount: c._count.clientServices,
      createdAt: c.createdAt,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getGSTReport(
  authContext: AuthContext,
  query: GSTReportQuery
) {
  assertCanAccessWorkReports(authContext);
  await assertCanAccessAdvancedReports(authContext.officeId);

  const dateFilter = buildDateRangeFilter(query.dateFrom, query.dateTo);
  const startOfToday = getStartOfDayInOfficeTz(new Date());

  const where: Prisma.GSTReturnWhereInput = {
    officeId: authContext.officeId,
    ...(query.financialYear ? { financialYear: query.financialYear } : {}),
    ...(query.taxPeriod ? { taxPeriod: query.taxPeriod } : {}),
    ...(query.returnType ? { returnType: query.returnType } : {}),
    ...(query.filingStatus ? { filingStatus: query.filingStatus } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.staffId ? { assignedToId: query.staffId } : {}),
    ...(dateFilter ? { dueDate: dateFilter } : {}),
    ...(query.search
      ? {
          OR: [
            { client: { name: { contains: query.search } } },
            { client: { clientCode: { contains: query.search } } },
            { gstRegistration: { gstin: { contains: query.search } } },
          ],
        }
      : {}),
  };

  const isCsv = query.format === 'csv';
  const skip = isCsv ? 0 : (query.page - 1) * query.limit;
  const take = isCsv ? EXPORT_ROW_LIMIT : query.limit;

  const [statusGroups, overdueCount, items, total] = await Promise.all([
    prisma.gSTReturn.groupBy({
      by: ['filingStatus'],
      where,
      _count: { _all: true },
    }),
    prisma.gSTReturn.count({
      where: {
        ...where,
        filingStatus: {
          in: [
            GSTFilingStatus.NOT_STARTED,
            GSTFilingStatus.IN_PROGRESS,
            GSTFilingStatus.READY_TO_FILE,
          ],
        },
        dueDate: { lt: startOfToday },
      },
    }),
    prisma.gSTReturn.findMany({
      where,
      orderBy: [{ dueDate: 'asc' }],
      skip,
      take,
      select: {
        id: true,
        returnType: true,
        filingFrequency: true,
        financialYear: true,
        taxPeriod: true,
        dueDate: true,
        filingStatus: true,
        filingDate: true,
        arn: true,
        client: { select: { id: true, clientCode: true, name: true } },
        gstRegistration: { select: { gstin: true } },
        assignedTo: { select: { id: true, fullName: true } },
      },
    }),
    prisma.gSTReturn.count({ where }),
  ]);

  const map = toCountMap(
    statusGroups.map((g) => ({ key: g.filingStatus, count: g._count._all })),
    Object.values(GSTFilingStatus)
  );

  return {
    summary: {
      totalReturns: Object.values(map).reduce((a, b) => a + b, 0),
      filed: map.FILED,
      inProgress: map.IN_PROGRESS + map.READY_TO_FILE,
      notStarted: map.NOT_STARTED,
      notApplicable: map.NOT_APPLICABLE,
      overdue: overdueCount,
      byStatus: map,
    },
    items: items.map((r) => ({
      id: r.id,
      clientId: r.client.id,
      clientCode: r.client.clientCode,
      clientName: r.client.name,
      gstin: r.gstRegistration.gstin,
      returnType: r.returnType,
      filingFrequency: r.filingFrequency,
      financialYear: r.financialYear,
      taxPeriod: r.taxPeriod,
      dueDate: r.dueDate,
      filingStatus: r.filingStatus,
      filingDate: r.filingDate,
      arn: r.arn,
      assignedToName: r.assignedTo?.fullName ?? null,
      isOverdue:
        r.dueDate < startOfToday &&
        (r.filingStatus === GSTFilingStatus.NOT_STARTED ||
          r.filingStatus === GSTFilingStatus.IN_PROGRESS ||
          r.filingStatus === GSTFilingStatus.READY_TO_FILE),
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getIncomeTaxReport(
  authContext: AuthContext,
  query: ITRReportQuery
) {
  assertCanAccessWorkReports(authContext);
  await assertCanAccessAdvancedReports(authContext.officeId);

  const dateFilter = buildDateRangeFilter(query.dateFrom, query.dateTo);
  const startOfToday = getStartOfDayInOfficeTz(new Date());

  const where: Prisma.IncomeTaxReturnWhereInput = {
    officeId: authContext.officeId,
    ...(query.financialYear ? { financialYear: query.financialYear } : {}),
    ...(query.assessmentYear ? { assessmentYear: query.assessmentYear } : {}),
    ...(query.returnType ? { returnType: query.returnType } : {}),
    ...(query.filingStatus ? { filingStatus: query.filingStatus } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.staffId ? { assignedToId: query.staffId } : {}),
    ...(dateFilter ? { dueDate: dateFilter } : {}),
    ...(query.search
      ? {
          OR: [
            { client: { name: { contains: query.search } } },
            { client: { clientCode: { contains: query.search } } },
            { acknowledgementNumber: { contains: query.search } },
          ],
        }
      : {}),
  };

  const isCsv = query.format === 'csv';
  const skip = isCsv ? 0 : (query.page - 1) * query.limit;
  const take = isCsv ? EXPORT_ROW_LIMIT : query.limit;

  const [statusGroups, overdueCount, items, total] = await Promise.all([
    prisma.incomeTaxReturn.groupBy({
      by: ['filingStatus'],
      where,
      _count: { _all: true },
    }),
    prisma.incomeTaxReturn.count({
      where: {
        ...where,
        filingStatus: {
          in: [
            ITRFilingStatus.NOT_STARTED,
            ITRFilingStatus.IN_PROGRESS,
            ITRFilingStatus.INFORMATION_PENDING,
            ITRFilingStatus.READY_TO_FILE,
          ],
        },
        dueDate: { lt: startOfToday },
      },
    }),
    prisma.incomeTaxReturn.findMany({
      where,
      orderBy: [{ dueDate: 'asc' }],
      skip,
      take,
      select: {
        id: true,
        returnType: true,
        financialYear: true,
        assessmentYear: true,
        filingNature: true,
        filingStatus: true,
        eVerificationStatus: true,
        dueDate: true,
        filingDate: true,
        acknowledgementNumber: true,
        client: { select: { id: true, clientCode: true, name: true } },
        assignedTo: { select: { id: true, fullName: true } },
      },
    }),
    prisma.incomeTaxReturn.count({ where }),
  ]);

  const map = toCountMap(
    statusGroups.map((g) => ({ key: g.filingStatus, count: g._count._all })),
    Object.values(ITRFilingStatus)
  );

  return {
    summary: {
      totalRecords: Object.values(map).reduce((a, b) => a + b, 0),
      filed: map.FILED,
      inProgress: map.IN_PROGRESS + map.READY_TO_FILE,
      informationPending: map.INFORMATION_PENDING,
      notStarted: map.NOT_STARTED,
      notApplicable: map.NOT_APPLICABLE,
      overdue: overdueCount,
      byStatus: map,
    },
    items: items.map((r) => ({
      id: r.id,
      clientId: r.client.id,
      clientCode: r.client.clientCode,
      clientName: r.client.name,
      returnType: r.returnType,
      financialYear: r.financialYear,
      assessmentYear: r.assessmentYear,
      filingNature: r.filingNature,
      filingStatus: r.filingStatus,
      eVerificationStatus: r.eVerificationStatus,
      dueDate: r.dueDate,
      filingDate: r.filingDate,
      acknowledgementNumber: r.acknowledgementNumber,
      assignedToName: r.assignedTo?.fullName ?? null,
      isOverdue:
        r.dueDate < startOfToday &&
        (r.filingStatus === ITRFilingStatus.NOT_STARTED ||
          r.filingStatus === ITRFilingStatus.IN_PROGRESS ||
          r.filingStatus === ITRFilingStatus.INFORMATION_PENDING ||
          r.filingStatus === ITRFilingStatus.READY_TO_FILE),
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getServicesReport(
  authContext: AuthContext,
  query: ServicesReportQuery
) {
  assertCanAccessWorkReports(authContext);
  await assertCanAccessAdvancedReports(authContext.officeId);

  const dateFilter = buildDateRangeFilter(query.dateFrom, query.dateTo);
  const where: Prisma.ClientServiceWhereInput = {
    officeId: authContext.officeId,
    ...(query.category ? { officeService: { category: query.category } } : {}),
    ...(query.filingStatus ? { filingStatus: query.filingStatus } : {}),
    ...(query.financialYear ? { financialYear: query.financialYear } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.staffId ? { assignedToId: query.staffId } : {}),
    ...(dateFilter ? { receivedDate: dateFilter } : {}),
    ...(query.search
      ? {
          OR: [
            { serviceNameSnapshot: { contains: query.search } },
            { serviceReference: { contains: query.search } },
            { client: { name: { contains: query.search } } },
            { client: { clientCode: { contains: query.search } } },
          ],
        }
      : {}),
  };

  const isCsv = query.format === 'csv';
  const skip = isCsv ? 0 : (query.page - 1) * query.limit;
  const take = isCsv ? EXPORT_ROW_LIMIT : query.limit;

  const [statusGroups, assignedWorkCount, categoryRows, items, total] =
    await Promise.all([
      prisma.clientService.groupBy({
        by: ['filingStatus'],
        where,
        _count: { _all: true },
      }),
      prisma.clientService.count({
        where: { ...where, assignedToId: { not: null } },
      }),
      prisma.clientService.findMany({
        where,
        select: { officeService: { select: { category: true } } },
      }),
      prisma.clientService.findMany({
        where,
        orderBy: [{ receivedDate: 'desc' }],
        skip,
        take,
        select: {
          id: true,
          serviceReference: true,
          serviceNameSnapshot: true,
          financialYear: true,
          quarter: true,
          filingStatus: true,
          receivedDate: true,
          dueDate: true,
          completionDate: true,
          agreedFeeAmount: true,
          officeService: { select: { category: true } },
          client: { select: { id: true, clientCode: true, name: true } },
          assignedTo: { select: { id: true, fullName: true } },
        },
      }),
      prisma.clientService.count({ where }),
    ]);

  const byStatus = toCountMap(
    statusGroups.map((g) => ({ key: g.filingStatus, count: g._count._all })),
    Object.values(ClientServiceStatus)
  );

  const byCategory: Record<ServiceCategory, number> = {
    TDS: 0,
    PAN: 0,
    TAN: 0,
    BUSINESS_REGISTRATION: 0,
    MSME_UDYAM: 0,
    OTHER: 0,
  };
  for (const row of categoryRows) {
    byCategory[row.officeService.category] += 1;
  }

  return {
    summary: {
      totalServices: Object.values(byStatus).reduce((a, b) => a + b, 0),
      completedServices: byStatus.COMPLETED,
      pendingServices:
        byStatus.NOT_STARTED +
        byStatus.IN_PROGRESS +
        byStatus.INFORMATION_PENDING +
        byStatus.SUBMITTED,
      assignedWork: assignedWorkCount,
      byStatus,
      byCategory,
    },
    items: items.map((s) => ({
      id: s.id,
      serviceReference: s.serviceReference,
      serviceName: s.serviceNameSnapshot,
      category: s.officeService.category,
      clientId: s.client.id,
      clientCode: s.client.clientCode,
      clientName: s.client.name,
      financialYear: s.financialYear,
      quarter: s.quarter,
      filingStatus: s.filingStatus,
      receivedDate: s.receivedDate,
      dueDate: s.dueDate,
      completionDate: s.completionDate,
      agreedFeeAmount: paiseToNumber(decimalToPaise(s.agreedFeeAmount)),
      assignedToName: s.assignedTo?.fullName ?? null,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getPaymentsReport(
  authContext: AuthContext,
  query: PaymentsReportQuery
) {
  assertCanAccessWorkReports(authContext);
  await assertCanAccessAdvancedReports(authContext.officeId);

  const dateFilter = buildDateRangeFilter(query.dateFrom, query.dateTo);
  const baseWhere: Prisma.ClientPaymentWhereInput = {
    officeId: authContext.officeId,
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
    ...(dateFilter ? { receivedAt: dateFilter } : {}),
    ...(query.search
      ? {
          OR: [
            { receiptNumber: { contains: query.search } },
            { client: { name: { contains: query.search } } },
            { client: { clientCode: { contains: query.search } } },
          ],
        }
      : {}),
  };

  // Voided payments are ALWAYS excluded from active collection totals
  const activeWhere: Prisma.ClientPaymentWhereInput = {
    ...baseWhere,
    status: PaymentStatus.ACTIVE,
  };

  const listWhere: Prisma.ClientPaymentWhereInput = {
    ...baseWhere,
    ...(query.status ? { status: query.status } : {}),
  };

  const isCsv = query.format === 'csv';
  const skip = isCsv ? 0 : (query.page - 1) * query.limit;
  const take = isCsv ? EXPORT_ROW_LIMIT : query.limit;

  const [methodGroups, voidedCount, items, total] = await Promise.all([
    prisma.clientPayment.groupBy({
      by: ['paymentMethod'],
      where: activeWhere,
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.clientPayment.count({
      where: { ...baseWhere, status: PaymentStatus.VOIDED },
    }),
    prisma.clientPayment.findMany({
      where: listWhere,
      orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }],
      skip,
      take,
      select: {
        id: true,
        receiptNumber: true,
        amount: true,
        paymentMethod: true,
        transactionReference: true,
        receivedAt: true,
        status: true,
        voidReason: true,
        client: { select: { id: true, clientCode: true, name: true } },
        receivedBy: { select: { id: true, fullName: true } },
        allocations: { select: { allocatedAmount: true } },
      },
    }),
    prisma.clientPayment.count({ where: listWhere }),
  ]);

  const byMethodPaise: Record<PaymentMethod, { amountPaise: number; count: number }> = {
    CASH: { amountPaise: 0, count: 0 },
    UPI: { amountPaise: 0, count: 0 },
    BANK_TRANSFER: { amountPaise: 0, count: 0 },
    CHEQUE: { amountPaise: 0, count: 0 },
    OTHER: { amountPaise: 0, count: 0 },
  };

  let totalActivePaise = 0;
  let activeCount = 0;
  for (const g of methodGroups) {
    const amt = decimalToPaise(g._sum.amount ?? 0);
    byMethodPaise[g.paymentMethod] = {
      amountPaise: amt,
      count: g._count._all,
    };
    totalActivePaise += amt;
    activeCount += g._count._all;
  }

  return {
    summary: {
      currency: 'INR' as const,
      totalActiveCollections: paiseToNumber(totalActivePaise),
      totalActiveCollectionsFormatted: formatInrFromPaise(totalActivePaise),
      activePaymentCount: activeCount,
      voidedPaymentCount: voidedCount,
      byMethod: {
        CASH: {
          amount: paiseToNumber(byMethodPaise.CASH.amountPaise),
          amountFormatted: formatInrFromPaise(byMethodPaise.CASH.amountPaise),
          count: byMethodPaise.CASH.count,
        },
        UPI: {
          amount: paiseToNumber(byMethodPaise.UPI.amountPaise),
          amountFormatted: formatInrFromPaise(byMethodPaise.UPI.amountPaise),
          count: byMethodPaise.UPI.count,
        },
        BANK_TRANSFER: {
          amount: paiseToNumber(byMethodPaise.BANK_TRANSFER.amountPaise),
          amountFormatted: formatInrFromPaise(byMethodPaise.BANK_TRANSFER.amountPaise),
          count: byMethodPaise.BANK_TRANSFER.count,
        },
        CHEQUE: {
          amount: paiseToNumber(byMethodPaise.CHEQUE.amountPaise),
          amountFormatted: formatInrFromPaise(byMethodPaise.CHEQUE.amountPaise),
          count: byMethodPaise.CHEQUE.count,
        },
        OTHER: {
          amount: paiseToNumber(byMethodPaise.OTHER.amountPaise),
          amountFormatted: formatInrFromPaise(byMethodPaise.OTHER.amountPaise),
          count: byMethodPaise.OTHER.count,
        },
      },
    },
    items: items.map((p) => {
      const amountPaise = decimalToPaise(p.amount);
      const allocatedPaise = p.allocations.reduce(
        (sum, a) => sum + decimalToPaise(a.allocatedAmount),
        0
      );
      const unallocatedPaise = Math.max(0, amountPaise - allocatedPaise);
      return {
        id: p.id,
        receiptNumber: p.receiptNumber,
        clientId: p.client.id,
        clientCode: p.client.clientCode,
        clientName: p.client.name,
        amount: paiseToNumber(amountPaise),
        amountFormatted: formatInrFromPaise(amountPaise),
        allocatedAmount: paiseToNumber(allocatedPaise),
        unallocatedAmount: paiseToNumber(unallocatedPaise),
        paymentMethod: p.paymentMethod,
        transactionReference: p.transactionReference,
        receivedAt: p.receivedAt,
        status: p.status,
        voidReason: p.voidReason,
        receivedByName: p.receivedBy.fullName,
      };
    }),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getOutstandingReport(
  authContext: AuthContext,
  query: OutstandingReportQuery
) {
  assertCanAccessWorkReports(authContext);
  await assertCanAccessAdvancedReports(authContext.officeId);

  const officeId = authContext.officeId;
  const serviceWhere: Prisma.ClientServiceWhereInput = {
    officeId,
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.financialYear ? { financialYear: query.financialYear } : {}),
    ...(query.search
      ? {
          OR: [
            { serviceNameSnapshot: { contains: query.search } },
            { client: { name: { contains: query.search } } },
            { client: { clientCode: { contains: query.search } } },
          ],
        }
      : {}),
  };

  const [services, activePaymentSums, allocatedByService, allocatedByClient] =
    await Promise.all([
      prisma.clientService.findMany({
        where: serviceWhere,
        select: {
          id: true,
          clientId: true,
          serviceNameSnapshot: true,
          serviceReference: true,
          financialYear: true,
          filingStatus: true,
          agreedFeeAmount: true,
          client: {
            select: {
              id: true,
              clientCode: true,
              name: true,
              mobile: true,
            },
          },
        },
        orderBy: [{ updatedAt: 'desc' }],
      }),
      prisma.clientPayment.groupBy({
        by: ['clientId'],
        where: {
          officeId,
          status: PaymentStatus.ACTIVE,
          ...(query.clientId ? { clientId: query.clientId } : {}),
        },
        _sum: { amount: true },
      }),
      prisma.paymentAllocation.groupBy({
        by: ['clientServiceId'],
        where: {
          officeId,
          payment: { status: PaymentStatus.ACTIVE },
        },
        _sum: { allocatedAmount: true },
      }),
      prisma.clientPayment.findMany({
        where: {
          officeId,
          status: PaymentStatus.ACTIVE,
          ...(query.clientId ? { clientId: query.clientId } : {}),
        },
        select: {
          clientId: true,
          allocations: { select: { allocatedAmount: true } },
        },
      }),
    ]);

  const allocServiceMap = new Map<string, number>();
  for (const g of allocatedByService) {
    allocServiceMap.set(
      g.clientServiceId,
      decimalToPaise(g._sum.allocatedAmount ?? 0)
    );
  }

  const receivedClientMap = new Map<string, number>();
  for (const p of activePaymentSums) {
    receivedClientMap.set(p.clientId, decimalToPaise(p._sum.amount ?? 0));
  }

  const allocClientMap = new Map<string, number>();
  for (const p of allocatedByClient) {
    const alloc = p.allocations.reduce(
      (sum, a) => sum + decimalToPaise(a.allocatedAmount),
      0
    );
    allocClientMap.set(
      p.clientId,
      (allocClientMap.get(p.clientId) ?? 0) + alloc
    );
  }

  let totalAgreedPaise = 0;
  let totalAllocatedServicePaise = 0;
  let totalOutstandingPaise = 0;

  const clientAggMap = new Map<
    string,
    {
      clientId: string;
      clientCode: string;
      clientName: string;
      mobile: string;
      agreedPaise: number;
      allocatedPaise: number;
      outstandingPaise: number;
      servicesCount: number;
    }
  >();

  const serviceWiseAll = services.map((svc) => {
    const agreedPaise = decimalToPaise(svc.agreedFeeAmount);
    const allocatedPaise = allocServiceMap.get(svc.id) ?? 0;
    const outstandingPaise = Math.max(0, agreedPaise - allocatedPaise);

    totalAgreedPaise += agreedPaise;
    totalAllocatedServicePaise += allocatedPaise;
    totalOutstandingPaise += outstandingPaise;

    const existing = clientAggMap.get(svc.clientId) ?? {
      clientId: svc.client.id,
      clientCode: svc.client.clientCode,
      clientName: svc.client.name,
      mobile: svc.client.mobile,
      agreedPaise: 0,
      allocatedPaise: 0,
      outstandingPaise: 0,
      servicesCount: 0,
    };
    existing.agreedPaise += agreedPaise;
    existing.allocatedPaise += allocatedPaise;
    existing.outstandingPaise += outstandingPaise;
    existing.servicesCount += 1;
    clientAggMap.set(svc.clientId, existing);

    return {
      serviceId: svc.id,
      serviceReference: svc.serviceReference,
      serviceName: svc.serviceNameSnapshot,
      financialYear: svc.financialYear,
      filingStatus: svc.filingStatus,
      clientId: svc.client.id,
      clientCode: svc.client.clientCode,
      clientName: svc.client.name,
      agreedFee: paiseToNumber(agreedPaise),
      agreedFeeFormatted: formatInrFromPaise(agreedPaise),
      allocatedAmount: paiseToNumber(allocatedPaise),
      allocatedAmountFormatted: formatInrFromPaise(allocatedPaise),
      outstandingAmount: paiseToNumber(outstandingPaise),
      outstandingAmountFormatted: formatInrFromPaise(outstandingPaise),
      isOverAllocated: allocatedPaise > agreedPaise,
    };
  });

  const filteredServices = query.onlyWithOutstanding
    ? serviceWiseAll.filter((s) => s.outstandingAmount > 0)
    : serviceWiseAll;

  const hasServiceScopeFilter = Boolean(query.financialYear || query.search);
  const matchedClientIds = new Set(clientAggMap.keys());

  let totalUnallocatedAdvancesPaise = 0;
  for (const [cId, received] of receivedClientMap.entries()) {
    if (hasServiceScopeFilter && !matchedClientIds.has(cId)) {
      continue;
    }
    const allocated = allocClientMap.get(cId) ?? 0;
    totalUnallocatedAdvancesPaise += Math.max(0, received - allocated);
  }

  const clientWiseAll = Array.from(clientAggMap.values())
    .filter((c) => !query.onlyWithOutstanding || c.outstandingPaise > 0)
    .sort((a, b) => b.outstandingPaise - a.outstandingPaise)
    .map((c) => {
      const received = receivedClientMap.get(c.clientId) ?? 0;
      const clientAllocated = allocClientMap.get(c.clientId) ?? 0;
      const advance = Math.max(0, received - clientAllocated);
      return {
        clientId: c.clientId,
        clientCode: c.clientCode,
        clientName: c.clientName,
        mobile: c.mobile,
        servicesCount: c.servicesCount,
        agreedFees: paiseToNumber(c.agreedPaise),
        agreedFeesFormatted: formatInrFromPaise(c.agreedPaise),
        allocatedPayments: paiseToNumber(c.allocatedPaise),
        totalReceived: paiseToNumber(received),
        unallocatedAdvance: paiseToNumber(advance),
        unallocatedAdvanceFormatted: formatInrFromPaise(advance),
        outstandingAmount: paiseToNumber(c.outstandingPaise),
        outstandingAmountFormatted: formatInrFromPaise(c.outstandingPaise),
      };
    });

  const isCsv = query.format === 'csv';
  const start = isCsv ? 0 : (query.page - 1) * query.limit;
  const end = isCsv ? EXPORT_ROW_LIMIT : start + query.limit;

  return {
    summary: {
      currency: 'INR' as const,
      totalAgreedFees: paiseToNumber(totalAgreedPaise),
      totalAgreedFeesFormatted: formatInrFromPaise(totalAgreedPaise),
      totalAllocatedPayments: paiseToNumber(totalAllocatedServicePaise),
      totalAllocatedPaymentsFormatted: formatInrFromPaise(totalAllocatedServicePaise),
      totalOutstandingFees: paiseToNumber(totalOutstandingPaise),
      totalOutstandingFeesFormatted: formatInrFromPaise(totalOutstandingPaise),
      totalUnallocatedAdvances: paiseToNumber(totalUnallocatedAdvancesPaise),
      totalUnallocatedAdvancesFormatted: formatInrFromPaise(
        totalUnallocatedAdvancesPaise
      ),
      unallocatedAdvancesScope: query.financialYear
        ? ('MATCHED_CLIENTS_ALL_YEARS' as const)
        : query.clientId || query.search
          ? ('FILTERED_CLIENTS' as const)
          : ('OFFICE_WIDE' as const),
      unallocatedAdvancesNote: query.financialYear
        ? 'Payments do not store a financial year field; unallocated advances reflect client-level totals across all years for clients matching the filtered services.'
        : null,
      clientsWithOutstanding: clientWiseAll.filter(
        (c) => c.outstandingAmount > 0
      ).length,
      servicesWithOutstanding: serviceWiseAll.filter(
        (s) => s.outstandingAmount > 0
      ).length,
    },
    clientWise: clientWiseAll.slice(start, end),
    serviceWise: filteredServices.slice(start, end),
    pagination: {
      page: query.page,
      limit: query.limit,
      total: clientWiseAll.length,
      totalPages: Math.ceil(clientWiseAll.length / query.limit),
      clientWiseTotal: clientWiseAll.length,
      serviceWiseTotal: filteredServices.length,
    },
  };
}

export async function getDocumentsReport(
  authContext: AuthContext,
  query: DocumentsReportQuery
) {
  assertCanAccessWorkReports(authContext);

  const officeId = authContext.officeId;
  const now = new Date();
  const startOfToday = getStartOfDayInOfficeTz(now);
  const todayKey = getDateKeyInTimezone(now);
  const expiringEnd = zonedDateTimeToUtc(
    addCalendarDaysToDateKey(todayKey, query.expiringDays),
    23,
    59,
    59,
    999
  );
  const dateFilter = buildDateRangeFilter(query.dateFrom, query.dateTo);

  const docWhere: Prisma.ClientDocumentWhereInput = {
    officeId,
    ...(query.category ? { category: query.category } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.financialYear ? { financialYear: query.financialYear } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(dateFilter ? { createdAt: dateFilter } : {}),
    ...(query.search
      ? {
          OR: [
            { documentName: { contains: query.search } },
            { client: { name: { contains: query.search } } },
          ],
        }
      : {}),
  };

  const reqWhere: Prisma.ClientDocumentRequestWhereInput = {
    officeId,
    ...(query.category ? { category: query.category } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    status: DocumentRequestStatus.REQUESTED,
  };

  const isCsv = query.format === 'csv';
  const skip = isCsv ? 0 : (query.page - 1) * query.limit;
  const take = isCsv ? EXPORT_ROW_LIMIT : query.limit;

  const [
    statusGroups,
    categoryGroups,
    expiringCount,
    expiredCount,
    pendingRequestsCount,
    overdueRequestsCount,
    documents,
    pendingRequests,
    totalDocs,
  ] = await Promise.all([
    prisma.clientDocument.groupBy({
      by: ['status'],
      where: { officeId },
      _count: { _all: true },
    }),
    prisma.clientDocument.groupBy({
      by: ['category'],
      where: { officeId, status: DocumentStatus.ACTIVE },
      _count: { _all: true },
    }),
    prisma.clientDocument.count({
      where: {
        officeId,
        status: DocumentStatus.ACTIVE,
        expiryDate: { gte: startOfToday, lte: expiringEnd },
      },
    }),
    prisma.clientDocument.count({
      where: {
        officeId,
        status: DocumentStatus.ACTIVE,
        expiryDate: { lt: startOfToday },
      },
    }),
    prisma.clientDocumentRequest.count({ where: reqWhere }),
    prisma.clientDocumentRequest.count({
      where: { ...reqWhere, dueDate: { lt: startOfToday } },
    }),
    prisma.clientDocument.findMany({
      where: docWhere,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take,
      select: {
        id: true,
        documentName: true,
        category: true,
        financialYear: true,
        issueDate: true,
        expiryDate: true,
        status: true,
        createdAt: true,
        client: { select: { id: true, clientCode: true, name: true } },
        uploadedBy: { select: { fullName: true } },
      },
    }),
    prisma.clientDocumentRequest.findMany({
      where: reqWhere,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      take: 25,
      select: {
        id: true,
        documentName: true,
        category: true,
        dueDate: true,
        status: true,
        client: { select: { id: true, clientCode: true, name: true } },
        assignedTo: { select: { id: true, fullName: true } },
      },
    }),
    prisma.clientDocument.count({ where: docWhere }),
  ]);

  const statusMap = toCountMap(
    statusGroups.map((g) => ({ key: g.status, count: g._count._all })),
    Object.values(DocumentStatus)
  );
  const byCategory = toCountMap(
    categoryGroups.map((g) => ({ key: g.category, count: g._count._all })),
    Object.values(DocumentCategory)
  );

  return {
    summary: {
      totalActiveDocuments: statusMap.ACTIVE,
      archivedDocuments: statusMap.ARCHIVED,
      pendingDocumentRequests: pendingRequestsCount,
      overdueDocumentRequests: overdueRequestsCount,
      expiringSoonDocuments: expiringCount,
      expiredDocuments: expiredCount,
      expiringTotal: expiringCount + expiredCount,
      byCategory,
    },
    items: documents.map((d) => ({
      id: d.id,
      documentName: d.documentName,
      category: d.category,
      financialYear: d.financialYear,
      issueDate: d.issueDate,
      expiryDate: d.expiryDate,
      status: d.status,
      clientId: d.client.id,
      clientCode: d.client.clientCode,
      clientName: d.client.name,
      uploadedByName: d.uploadedBy.fullName,
      createdAt: d.createdAt,
    })),
    pendingRequests: pendingRequests.map((r) => ({
      id: r.id,
      documentName: r.documentName,
      category: r.category,
      dueDate: r.dueDate,
      status: r.status,
      clientCode: r.client.clientCode,
      clientName: r.client.name,
      assignedToName: r.assignedTo?.fullName ?? null,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total: totalDocs,
      totalPages: Math.ceil(totalDocs / query.limit),
    },
  };
}

export async function getRemindersReport(
  authContext: AuthContext,
  query: RemindersReportQuery
) {
  assertCanAccessWorkReports(authContext);

  const officeId = authContext.officeId;
  const now = new Date();
  const startOfToday = getStartOfDayInOfficeTz(now);
  const upcomingEnd = zonedDateTimeToUtc(
    addCalendarDaysToDateKey(getDateKeyInTimezone(now), query.upcomingDays),
    23,
    59,
    59,
    999
  );
  const dateFilter = buildDateRangeFilter(query.dateFrom, query.dateTo);

  const where: Prisma.ReminderWhereInput = {
    officeId,
    ...(query.reminderType ? { reminderType: query.reminderType } : {}),
    ...(query.priority ? { priority: query.priority } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.assigneeId ? { assignedToId: query.assigneeId } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(dateFilter ? { dueAt: dateFilter } : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search } },
            { client: { name: { contains: query.search } } },
          ],
        }
      : {}),
  };

  const isCsv = query.format === 'csv';
  const skip = isCsv ? 0 : (query.page - 1) * query.limit;
  const take = isCsv ? EXPORT_ROW_LIMIT : query.limit;

  const [statusGroups, upcomingCount, overdueCount, items, total] =
    await Promise.all([
      prisma.reminder.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
      prisma.reminder.count({
        where: {
          ...where,
          status: ReminderStatus.PENDING,
          dueAt: { gte: startOfToday, lte: upcomingEnd },
        },
      }),
      prisma.reminder.count({
        where: {
          ...where,
          status: ReminderStatus.PENDING,
          dueAt: { lt: now },
        },
      }),
      prisma.reminder.findMany({
        where,
        orderBy: [{ dueAt: 'asc' }],
        skip,
        take,
        select: {
          id: true,
          title: true,
          reminderType: true,
          priority: true,
          dueAt: true,
          status: true,
          completedAt: true,
          client: { select: { id: true, clientCode: true, name: true } },
          assignedTo: { select: { id: true, fullName: true } },
        },
      }),
      prisma.reminder.count({ where }),
    ]);

  const map = toCountMap(
    statusGroups.map((g) => ({ key: g.status, count: g._count._all })),
    Object.values(ReminderStatus)
  );

  return {
    summary: {
      totalReminders: map.PENDING + map.COMPLETED + map.CANCELLED,
      pending: map.PENDING,
      completed: map.COMPLETED,
      cancelled: map.CANCELLED,
      upcoming: upcomingCount,
      overdue: overdueCount,
    },
    items: items.map((r) => ({
      id: r.id,
      title: r.title,
      reminderType: r.reminderType,
      priority: r.priority,
      dueAt: r.dueAt,
      status: r.status,
      completedAt: r.completedAt,
      isOverdue: r.status === ReminderStatus.PENDING && r.dueAt < now,
      clientCode: r.client?.clientCode ?? null,
      clientName: r.client?.name ?? null,
      assignedToName: r.assignedTo?.fullName ?? null,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getStaffWorkloadReport(
  authContext: AuthContext,
  query: StaffWorkloadReportQuery
) {
  if (!isFeatureEnabled('staffWorkloadReports')) {
    throw new ForbiddenError(
      'Staff workload reports are temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }
  assertCanAccessWorkReports(authContext);
  await assertCanAccessAdvancedReports(authContext.officeId);

  const staffRole = await prisma.role.findUnique({
    where: { code: RoleCode.STAFF },
    select: { id: true },
  });

  if (!staffRole) {
    return {
      summary: {
        totalStaff: 0,
        assignedWork: 0,
        pendingWork: 0,
        inProgressWork: 0,
        completedWork: 0,
        overdueWork: 0,
      },
      staffWise: [],
    };
  }

  const users = await prisma.user.findMany({
    where: {
      officeId: authContext.officeId,
      roleId: staffRole.id,
      ...(query.staffId ? { id: query.staffId } : {}),
      ...(query.includeInactive ? {} : { isActive: true }),
    },
    orderBy: [{ fullName: 'asc' }],
    select: {
      id: true,
      fullName: true,
      employeeCode: true,
      designation: true,
      isActive: true,
    },
  });

  const staffWise = await Promise.all(
    users.map(async (u) => {
      const w = await computeUserWorkload(authContext.officeId, u.id);
      return {
        staffId: u.id,
        fullName: u.fullName,
        employeeCode: u.employeeCode,
        designation: u.designation,
        isActive: u.isActive,
        assignedWork: w.totalAssigned,
        pendingWork: w.pendingCount,
        inProgressWork: w.inProgressCount,
        completedWork: w.completedCount,
        overdueWork: w.overdueCount,
        byWorkType: w.byWorkType,
      };
    })
  );

  const summary = staffWise.reduce(
    (acc, row) => ({
      totalStaff: acc.totalStaff + 1,
      assignedWork: acc.assignedWork + row.assignedWork,
      pendingWork: acc.pendingWork + row.pendingWork,
      inProgressWork: acc.inProgressWork + row.inProgressWork,
      completedWork: acc.completedWork + row.completedWork,
      overdueWork: acc.overdueWork + row.overdueWork,
    }),
    {
      totalStaff: 0,
      assignedWork: 0,
      pendingWork: 0,
      inProgressWork: 0,
      completedWork: 0,
      overdueWork: 0,
    }
  );

  return { summary, staffWise };
}

export async function getAttendanceReport(
  authContext: AuthContext,
  query: AttendanceReportQuery
) {
  if (!isFeatureEnabled('staffAttendance') || !isFeatureEnabled('advancedReports')) {
    throw new ForbiddenError(
      'Attendance reports are temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }
  assertOwnerOnlyReport(authContext, 'Attendance');
  await assertCanAccessAdvancedReports(authContext.officeId);

  const officeId = authContext.officeId;
  const targetMonth = query.month ?? getDateKeyInTimezone(new Date()).slice(0, 7);

  const dateKeyFilter: Prisma.StringFilter = {};
  if (query.dateFrom || query.dateTo) {
    if (query.dateFrom) dateKeyFilter.gte = query.dateFrom;
    if (query.dateTo) dateKeyFilter.lte = query.dateTo;
  } else {
    dateKeyFilter.startsWith = `${targetMonth}-`;
  }

  const where: Prisma.StaffAttendanceWhereInput = {
    officeId,
    attendanceDateKey: dateKeyFilter,
    ...(query.staffId ? { staffUserId: query.staffId } : {}),
    ...(query.status ? { status: query.status } : {}),
  };

  const isCsv = query.format === 'csv';
  const skip = isCsv ? 0 : (query.page - 1) * query.limit;
  const take = isCsv ? EXPORT_ROW_LIMIT : query.limit;

  const staffRole = await prisma.role.findUnique({
    where: { code: RoleCode.STAFF },
    select: { id: true },
  });

  const [statusGroups, staffList, summaryRecords, items, total] =
    await Promise.all([
      prisma.staffAttendance.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
      staffRole
        ? prisma.user.findMany({
            where: {
              officeId,
              roleId: staffRole.id,
              ...(query.staffId ? { id: query.staffId } : {}),
            },
            orderBy: [{ fullName: 'asc' }],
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
        where,
        select: { staffUserId: true, status: true },
      }),
      prisma.staffAttendance.findMany({
        where,
        orderBy: [{ attendanceDateKey: 'desc' }, { createdAt: 'desc' }],
        skip,
        take,
        select: {
          id: true,
          attendanceDateKey: true,
          status: true,
          checkInAt: true,
          checkOutAt: true,
          notes: true,
          staffUser: {
            select: {
              id: true,
              fullName: true,
              employeeCode: true,
              designation: true,
            },
          },
          markedBy: { select: { fullName: true } },
        },
      }),
      prisma.staffAttendance.count({ where }),
    ]);

  const map = toCountMap(
    statusGroups.map((g) => ({ key: g.status, count: g._count._all })),
    Object.values(AttendanceStatus)
  );

  const staffMap = new Map<
    string,
    { present: number; absent: number; halfDay: number; leave: number }
  >();
  for (const r of summaryRecords) {
    const s = staffMap.get(r.staffUserId) ?? {
      present: 0,
      absent: 0,
      halfDay: 0,
      leave: 0,
    };
    if (r.status === AttendanceStatus.PRESENT) s.present += 1;
    else if (r.status === AttendanceStatus.ABSENT) s.absent += 1;
    else if (r.status === AttendanceStatus.HALF_DAY) s.halfDay += 1;
    else if (r.status === AttendanceStatus.LEAVE) s.leave += 1;
    staffMap.set(r.staffUserId, s);
  }

  return {
    month: targetMonth,
    summary: {
      present: map.PRESENT,
      absent: map.ABSENT,
      halfDay: map.HALF_DAY,
      leave: map.LEAVE,
      totalRecords: map.PRESENT + map.ABSENT + map.HALF_DAY + map.LEAVE,
    },
    staffBreakdown: staffList.map((member) => {
      const c = staffMap.get(member.id) ?? {
        present: 0,
        absent: 0,
        halfDay: 0,
        leave: 0,
      };
      return {
        staffId: member.id,
        fullName: member.fullName,
        employeeCode: member.employeeCode,
        designation: member.designation,
        isActive: member.isActive,
        presentDays: c.present,
        absentDays: c.absent,
        halfDays: c.halfDay,
        leaveDays: c.leave,
        totalMarkedDays: c.present + c.absent + c.halfDay + c.leave,
      };
    }),
    items: items.map((r) => ({
      id: r.id,
      attendanceDate: r.attendanceDateKey,
      status: r.status,
      checkInAt: r.checkInAt,
      checkOutAt: r.checkOutAt,
      notes: r.notes,
      staffId: r.staffUser.id,
      staffName: r.staffUser.fullName,
      employeeCode: r.staffUser.employeeCode,
      designation: r.staffUser.designation,
      markedByName: r.markedBy.fullName,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getActivityReport(
  authContext: AuthContext,
  query: ActivityReportQuery
) {
  if (!isFeatureEnabled('advancedReports')) {
    throw new ForbiddenError(
      'Advanced office activity reports are temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }
  assertOwnerOnlyReport(authContext, 'Office Activity');
  await assertCanAccessAdvancedReports(authContext.officeId);

  const dateFilter = buildDateRangeFilter(query.dateFrom, query.dateTo);
  const where: Prisma.AuditLogWhereInput = {
    officeId: authContext.officeId,
    ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
    ...(query.action ? { action: query.action } : {}),
    ...(dateFilter ? { createdAt: dateFilter } : {}),
    ...(query.search
      ? {
          OR: [
            { action: { contains: query.search } },
            { targetType: { contains: query.search } },
          ],
        }
      : {}),
  };

  const isCsv = query.format === 'csv';
  const skip = isCsv ? 0 : (query.page - 1) * query.limit;
  const take = isCsv ? EXPORT_ROW_LIMIT : query.limit;

  const [totalEvents, recentForGrouping, items] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      take: 1000,
      select: {
        createdAt: true,
        actorUserId: true,
        action: true,
        actorUser: { select: { fullName: true, role: { select: { code: true } } } },
      },
    }),
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take,
      select: {
        id: true,
        action: true,
        targetType: true,
        targetId: true,
        createdAt: true,
        actorUserId: true,
        actorUser: { select: { fullName: true, role: { select: { code: true } } } },
      },
    }),
  ]);

  const byDateMap = new Map<string, number>();
  const byUserMap = new Map<
    string,
    { userId: string; fullName: string; role: string; eventCount: number }
  >();

  for (const ev of recentForGrouping) {
    const dayKey = getDateKeyInTimezone(ev.createdAt);
    byDateMap.set(dayKey, (byDateMap.get(dayKey) ?? 0) + 1);

    const uid = ev.actorUserId ?? 'system';
    const existing = byUserMap.get(uid) ?? {
      userId: uid,
      fullName: ev.actorUser?.fullName ?? 'System',
      role: ev.actorUser?.role?.code ?? 'SYSTEM',
      eventCount: 0,
    };
    existing.eventCount += 1;
    byUserMap.set(uid, existing);
  }

  const dateWise = Array.from(byDateMap.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .slice(0, 31)
    .map(([date, eventCount]) => ({ date, eventCount }));

  const userWise = Array.from(byUserMap.values()).sort(
    (a, b) => b.eventCount - a.eventCount
  );

  // Strict sanitization: expose safe audit fields only (no metadata JSON, IP, userAgent, tokens, or binary refs)
  return {
    summary: {
      totalEvents,
      activeDaysCount: byDateMap.size,
      activeUsersCount: byUserMap.size,
    },
    dateWise,
    userWise,
    items: items.map((ev) => ({
      id: ev.id,
      date: getDateKeyInTimezone(ev.createdAt),
      action: ev.action,
      targetType: ev.targetType,
      targetId: ev.targetId,
      actorName: ev.actorUser?.fullName ?? 'System',
      actorRole: ev.actorUser?.role?.code ?? 'SYSTEM',
      createdAt: ev.createdAt,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total: totalEvents,
      totalPages: Math.ceil(totalEvents / query.limit),
    },
  };
}

export async function generateReportCsv(
  authContext: AuthContext,
  reportType: ReportType,
  data: unknown
): Promise<{ filename: string; csv: string; rowCount: number }> {
  if (reportType === 'staff-workload' && !isFeatureEnabled('staffWorkloadReports')) {
    throw new ForbiddenError(
      'Staff workload reports are temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }
  if (
    reportType === 'attendance' &&
    (!isFeatureEnabled('staffAttendance') || !isFeatureEnabled('advancedReports'))
  ) {
    throw new ForbiddenError(
      'Attendance reports are temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }
  if (reportType === 'activity' && !isFeatureEnabled('advancedReports')) {
    throw new ForbiddenError(
      'Advanced office activity reports are temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }
  await assertCanExportCsv(authContext.officeId);
  const dateTag = getDateKeyInTimezone(new Date());

  if (reportType === 'overview') {
    const d = data as Awaited<ReturnType<typeof getOverviewReport>>;
    const rows = [
      ['Total Clients', d.clients.totalClients],
      ['Active Clients', d.clients.activeClients],
      ['Inactive Clients', d.clients.inactiveClients],
      ['Total GST Returns', d.gstReturnsByStatus.total],
      ['Filed GST Returns', d.gstReturnsByStatus.FILED],
      ['Total ITR Records', d.itrReturnsByStatus.total],
      ['Filed ITR Records', d.itrReturnsByStatus.FILED],
      ['Total Client Services', d.clientServicesByStatus.total],
      ['Completed Services', d.clientServicesByStatus.COMPLETED],
      ['Payments Collected (INR)', d.payments.paymentsCollected],
      ['Outstanding Service Fees (INR)', d.payments.outstandingServiceFees],
      ['Unallocated Advances (INR)', d.payments.unallocatedAdvances],
      ['Pending Document Requests', d.documentsAndReminders.pendingDocumentRequests],
      ['Expiring Documents', d.documentsAndReminders.expiringDocuments],
      ['Upcoming Reminders', d.documentsAndReminders.upcomingReminders],
      ['Overdue Reminders', d.documentsAndReminders.overdueReminders],
      ['Pending Work Assignments', d.assignments.pendingAssignments],
    ];
    return {
      filename: `accountpro-overview-report-${dateTag}.csv`,
      csv: buildCsvContent(['Metric', 'Value'], rows),
      rowCount: rows.length,
    };
  }

  if (reportType === 'clients') {
    const d = data as Awaited<ReturnType<typeof getClientsReport>>;
    const rows = d.items.map((c) => [
      c.clientCode,
      c.name,
      c.clientType,
      c.status,
      c.mobile,
      c.email ?? '',
      c.city ?? '',
      c.state ?? '',
      c.gstReturnsCount,
      c.itrCount,
      c.servicesCount,
    ]);
    return {
      filename: `accountpro-clients-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Client Code',
          'Name',
          'Type',
          'Status',
          'Mobile',
          'Email',
          'City',
          'State',
          'GST Returns',
          'ITR Records',
          'Services',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  if (reportType === 'gst') {
    const d = data as Awaited<ReturnType<typeof getGSTReport>>;
    const rows = d.items.map((r) => [
      r.clientCode,
      r.clientName,
      r.gstin,
      r.returnType,
      r.financialYear,
      r.taxPeriod,
      r.dueDate,
      r.filingStatus,
      r.isOverdue ? 'YES' : 'NO',
      r.filingDate ?? '',
      r.arn ?? '',
      r.assignedToName ?? '',
    ]);
    return {
      filename: `accountpro-gst-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Client Code',
          'Client Name',
          'GSTIN',
          'Return Type',
          'FY',
          'Tax Period',
          'Due Date',
          'Status',
          'Overdue',
          'Filing Date',
          'ARN',
          'Assigned To',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  if (reportType === 'income-tax') {
    const d = data as Awaited<ReturnType<typeof getIncomeTaxReport>>;
    const rows = d.items.map((r) => [
      r.clientCode,
      r.clientName,
      r.returnType,
      r.financialYear,
      r.assessmentYear,
      r.filingNature,
      r.dueDate,
      r.filingStatus,
      r.eVerificationStatus,
      r.isOverdue ? 'YES' : 'NO',
      r.filingDate ?? '',
      r.acknowledgementNumber ?? '',
      r.assignedToName ?? '',
    ]);
    return {
      filename: `accountpro-income-tax-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Client Code',
          'Client Name',
          'ITR Type',
          'FY',
          'AY',
          'Nature',
          'Due Date',
          'Filing Status',
          'E-Verification',
          'Overdue',
          'Filing Date',
          'Ack Number',
          'Assigned To',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  if (reportType === 'services') {
    const d = data as Awaited<ReturnType<typeof getServicesReport>>;
    const rows = d.items.map((s) => [
      s.serviceReference ?? '',
      s.clientCode,
      s.clientName,
      s.category,
      s.serviceName,
      s.financialYear ?? '',
      s.quarter ?? '',
      s.filingStatus,
      s.receivedDate,
      s.dueDate ?? '',
      s.completionDate ?? '',
      s.agreedFeeAmount,
      s.assignedToName ?? '',
    ]);
    return {
      filename: `accountpro-services-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Reference',
          'Client Code',
          'Client Name',
          'Category',
          'Service Name',
          'FY',
          'Quarter',
          'Status',
          'Received Date',
          'Due Date',
          'Completion Date',
          'Agreed Fee (INR)',
          'Assigned To',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  if (reportType === 'payments') {
    const d = data as Awaited<ReturnType<typeof getPaymentsReport>>;
    const rows = d.items.map((p) => [
      p.receiptNumber,
      p.clientCode,
      p.clientName,
      p.amount,
      p.allocatedAmount,
      p.unallocatedAmount,
      p.paymentMethod,
      p.transactionReference ?? '',
      p.receivedAt,
      p.status,
      p.voidReason ?? '',
      p.receivedByName,
    ]);
    return {
      filename: `accountpro-payments-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Receipt Number',
          'Client Code',
          'Client Name',
          'Amount (INR)',
          'Allocated (INR)',
          'Unallocated Advance (INR)',
          'Method',
          'Reference',
          'Received At',
          'Status',
          'Void Reason',
          'Received By',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  if (reportType === 'outstanding') {
    const d = data as Awaited<ReturnType<typeof getOutstandingReport>>;
    const rows = d.clientWise.map((c) => [
      c.clientCode,
      c.clientName,
      c.mobile,
      c.servicesCount,
      c.agreedFees,
      c.allocatedPayments,
      c.outstandingAmount,
      c.unallocatedAdvance,
    ]);
    return {
      filename: `accountpro-outstanding-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Client Code',
          'Client Name',
          'Mobile',
          'Services Count',
          'Agreed Fees (INR)',
          'Allocated Payments (INR)',
          'Outstanding Fees (INR)',
          'Unallocated Advance (INR)',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  if (reportType === 'documents') {
    const d = data as Awaited<ReturnType<typeof getDocumentsReport>>;
    const rows = d.items.map((doc) => [
      doc.clientCode,
      doc.clientName,
      doc.documentName,
      doc.category,
      doc.financialYear ?? '',
      doc.issueDate ?? '',
      doc.expiryDate ?? '',
      doc.status,
      doc.uploadedByName,
      doc.createdAt,
    ]);
    return {
      filename: `accountpro-documents-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Client Code',
          'Client Name',
          'Document Name',
          'Category',
          'FY',
          'Issue Date',
          'Expiry Date',
          'Status',
          'Uploaded By',
          'Created At',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  if (reportType === 'reminders') {
    const d = data as Awaited<ReturnType<typeof getRemindersReport>>;
    const rows = d.items.map((rem) => [
      rem.title,
      rem.reminderType,
      rem.priority,
      rem.status,
      rem.dueAt,
      rem.isOverdue ? 'YES' : 'NO',
      rem.clientCode ?? '',
      rem.clientName ?? '',
      rem.assignedToName ?? '',
      rem.completedAt ?? '',
    ]);
    return {
      filename: `accountpro-reminders-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Title',
          'Type',
          'Priority',
          'Status',
          'Due At',
          'Overdue',
          'Client Code',
          'Client Name',
          'Assigned To',
          'Completed At',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  if (reportType === 'staff-workload') {
    const d = data as Awaited<ReturnType<typeof getStaffWorkloadReport>>;
    const rows = d.staffWise.map((s) => [
      s.employeeCode ?? '',
      s.fullName,
      s.designation ?? '',
      s.isActive ? 'ACTIVE' : 'INACTIVE',
      s.assignedWork,
      s.pendingWork,
      s.inProgressWork,
      s.completedWork,
      s.overdueWork,
    ]);
    return {
      filename: `accountpro-staff-workload-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Employee Code',
          'Staff Name',
          'Designation',
          'Status',
          'Total Assigned',
          'Pending',
          'In Progress',
          'Completed',
          'Overdue',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  if (reportType === 'attendance') {
    const d = data as Awaited<ReturnType<typeof getAttendanceReport>>;
    const rows = d.items.map((a) => [
      a.attendanceDate,
      a.employeeCode ?? '',
      a.staffName,
      a.designation ?? '',
      a.status,
      a.checkInAt ?? '',
      a.checkOutAt ?? '',
      a.notes ?? '',
      a.markedByName,
    ]);
    return {
      filename: `accountpro-attendance-report-${dateTag}.csv`,
      csv: buildCsvContent(
        [
          'Date',
          'Employee Code',
          'Staff Name',
          'Designation',
          'Status',
          'Check In',
          'Check Out',
          'Notes',
          'Marked By',
        ],
        rows
      ),
      rowCount: rows.length,
    };
  }

  // activity (AuditLog)
  assertOwnerOnlyReport(authContext, 'Office Activity');
  const d = data as Awaited<ReturnType<typeof getActivityReport>>;
  const rows = d.items.map((ev) => [
    ev.date,
    ev.createdAt,
    ev.action,
    ev.targetType ?? '',
    ev.actorName,
    ev.actorRole,
  ]);
  return {
    filename: `accountpro-activity-report-${dateTag}.csv`,
    csv: buildCsvContent(
      ['Date', 'Timestamp', 'Action', 'Target Type', 'Actor Name', 'Actor Role'],
      rows
    ),
    rowCount: rows.length,
  };
}
