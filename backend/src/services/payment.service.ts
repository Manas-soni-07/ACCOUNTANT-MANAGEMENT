import crypto from 'crypto';
import {
  PaymentMethod,
  PaymentStatus,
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
import {
  decimalToPaise,
  formatInrFromPaise,
  paiseToDecimalString,
  paiseToNumber,
  paiseToPrismaDecimal,
} from '../utils/money';
import {
  ClientPaymentHistoryQuery,
  CreatePaymentInput,
  ListPaymentsQuery,
  OutstandingClientsQuery,
  PaymentStatsQuery,
  RecentPaymentsQuery,
  UpdateServiceFeeInput,
  VoidPaymentInput,
} from '../validators/payment.validator';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import { assertSubscriptionAllowsWrite } from './subscription.service';

const MAX_RECEIPT_ATTEMPTS = 12;

function assertCanAccessPayments(authContext: AuthContext): void {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(
      'Only office owners and accountants can access Client Payments management'
    );
  }
}

function assertCanVoidPayment(authContext: AuthContext): void {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError(
      'Only office owners can void recorded client payments'
    );
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

function startOfDayUTC(dt: Date): Date {
  return new Date(
    Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), 0, 0, 0, 0)
  );
}

function endOfDayUTC(dt: Date): Date {
  return new Date(
    Date.UTC(
      dt.getUTCFullYear(),
      dt.getUTCMonth(),
      dt.getUTCDate(),
      23,
      59,
      59,
      999
    )
  );
}

async function generateNextReceiptNumber(
  tx: Prisma.TransactionClient,
  officeId: string,
  receivedAt: Date,
  attempt = 0
): Promise<string> {
  const year = receivedAt.getUTCFullYear();
  const prefix = `RCPT-${year}-`;

  const existingPayments = await tx.clientPayment.findMany({
    where: {
      officeId,
      receiptNumber: { startsWith: prefix },
    },
    select: { receiptNumber: true },
  });

  const existingNumbers = new Set(existingPayments.map((p) => p.receiptNumber));
  let maxSeq = 0;

  for (const num of existingNumbers) {
    const match = /^RCPT-\d{4}-(\d+)$/.exec(num);
    if (match && match[1]) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }

  let sequence = maxSeq + 1 + attempt;

  while (true) {
    const base = `${prefix}${String(sequence).padStart(4, '0')}`;
    const candidate =
      attempt >= 5
        ? `${base}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
        : base;
    if (!existingNumbers.has(candidate)) {
      return candidate;
    }
    sequence += 1;
  }
}

interface PaymentWithRelations {
  id: string;
  officeId: string;
  clientId: string;
  receiptNumber: string;
  amount: Prisma.Decimal | string | number;
  paymentMethod: PaymentMethod;
  transactionReference: string | null;
  receivedAt: Date;
  notes: string | null;
  status: PaymentStatus;
  voidReason: string | null;
  voidedAt: Date | null;
  voidedById: string | null;
  receivedById: string;
  createdAt: Date;
  updatedAt: Date;
  client?: {
    id: string;
    clientCode: string;
    name: string;
    mobile: string;
    clientType: string;
  } | null;
  receivedBy?: {
    id: string;
    fullName: string;
  } | null;
  voidedBy?: {
    id: string;
    fullName: string;
  } | null;
  allocations?: Array<{
    id: string;
    clientServiceId: string;
    allocatedAmount: Prisma.Decimal | string | number;
    createdAt: Date;
    clientService?: {
      id: string;
      serviceNameSnapshot: string;
      serviceReference: string | null;
      financialYear: string | null;
      quarter: ServiceQuarter | null;
      agreedFeeAmount: Prisma.Decimal | string | number;
      officeService?: {
        category: ServiceCategory;
      } | null;
    } | null;
  }>;
}

const paymentInclude = {
  client: {
    select: {
      id: true,
      clientCode: true,
      name: true,
      mobile: true,
      clientType: true,
    },
  },
  receivedBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
  voidedBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
  allocations: {
    include: {
      clientService: {
        select: {
          id: true,
          serviceNameSnapshot: true,
          serviceReference: true,
          financialYear: true,
          quarter: true,
          agreedFeeAmount: true,
          officeService: {
            select: {
              category: true,
            },
          },
        },
      },
    },
  },
} as const;

function sanitizePayment(record: PaymentWithRelations) {
  const amountPaise = decimalToPaise(record.amount);
  const allocations = (record.allocations ?? []).map((alloc) => {
    const allocatedPaise = decimalToPaise(alloc.allocatedAmount);
    return {
      id: alloc.id,
      clientServiceId: alloc.clientServiceId,
      allocatedAmount: paiseToNumber(allocatedPaise),
      allocatedAmountFormatted: formatInrFromPaise(allocatedPaise),
      serviceName: alloc.clientService?.serviceNameSnapshot ?? 'Client Service',
      serviceReference: alloc.clientService?.serviceReference ?? null,
      category: alloc.clientService?.officeService?.category ?? ServiceCategory.OTHER,
      financialYear: alloc.clientService?.financialYear ?? null,
      quarter: alloc.clientService?.quarter ?? null,
      agreedFeeAmount: alloc.clientService
        ? paiseToNumber(decimalToPaise(alloc.clientService.agreedFeeAmount))
        : 0,
      createdAt: alloc.createdAt,
    };
  });

  const allocatedTotalPaise = allocations.reduce(
    (sum, a) => sum + decimalToPaise(a.allocatedAmount),
    0
  );
  const unallocatedPaise = Math.max(0, amountPaise - allocatedTotalPaise);

  return {
    id: record.id,
    clientId: record.clientId,
    receiptNumber: record.receiptNumber,
    amount: paiseToNumber(amountPaise),
    amountDecimal: paiseToDecimalString(amountPaise),
    amountFormatted: formatInrFromPaise(amountPaise),
    currency: 'INR' as const,
    allocatedTotal: paiseToNumber(allocatedTotalPaise),
    allocatedTotalFormatted: formatInrFromPaise(allocatedTotalPaise),
    unallocatedAmount: paiseToNumber(unallocatedPaise),
    unallocatedAmountFormatted: formatInrFromPaise(unallocatedPaise),
    paymentMethod: record.paymentMethod,
    transactionReference: record.transactionReference,
    receivedAt: record.receivedAt,
    notes: record.notes,
    status: record.status,
    voidReason: record.voidReason,
    voidedAt: record.voidedAt,
    voidedByName: record.voidedBy?.fullName ?? null,
    receivedByName: record.receivedBy?.fullName ?? null,
    client: record.client
      ? {
          id: record.client.id,
          clientCode: record.client.clientCode,
          name: record.client.name,
          mobile: record.client.mobile,
          clientType: record.client.clientType,
        }
      : null,
    allocations,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export async function createPayment(
  authContext: AuthContext,
  input: CreatePaymentInput,
  meta: RequestMeta
) {
  assertCanAccessPayments(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'recording client payments'
  );

  for (let attempt = 0; attempt < MAX_RECEIPT_ATTEMPTS; attempt += 1) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const client = await tx.client.findFirst({
          where: {
            id: input.clientId,
            officeId: authContext.officeId,
          },
          select: {
            id: true,
            name: true,
            clientCode: true,
          },
        });

        if (!client) {
          throw new NotFoundError('Client not found in your office');
        }

        const requestedAllocations = input.allocations ?? [];
        if (requestedAllocations.length > 0) {
          const serviceIds = requestedAllocations.map((a) => a.clientServiceId);
          const services = await tx.clientService.findMany({
            where: {
              id: { in: serviceIds },
              officeId: authContext.officeId,
            },
            select: {
              id: true,
              clientId: true,
              serviceNameSnapshot: true,
              agreedFeeAmount: true,
            },
          });

          const serviceMap = new Map(services.map((s) => [s.id, s]));

          for (const alloc of requestedAllocations) {
            const svc = serviceMap.get(alloc.clientServiceId);
            if (!svc) {
              throw new NotFoundError(
                'One or more allocated services were not found in your office'
              );
            }
            if (svc.clientId !== client.id) {
              throw new BadRequestError(
                'All allocated services must belong to the selected client'
              );
            }
          }

          const existingAllocations = await tx.paymentAllocation.findMany({
            where: {
              officeId: authContext.officeId,
              clientServiceId: { in: serviceIds },
              payment: {
                status: PaymentStatus.ACTIVE,
              },
            },
            select: {
              clientServiceId: true,
              allocatedAmount: true,
            },
          });

          const allocatedByServicePaise = new Map<string, number>();
          for (const row of existingAllocations) {
            const prev = allocatedByServicePaise.get(row.clientServiceId) ?? 0;
            allocatedByServicePaise.set(
              row.clientServiceId,
              prev + decimalToPaise(row.allocatedAmount)
            );
          }

          for (const alloc of requestedAllocations) {
            const svc = serviceMap.get(alloc.clientServiceId)!;
            const agreedPaise = decimalToPaise(svc.agreedFeeAmount);
            const alreadyAllocatedPaise =
              allocatedByServicePaise.get(svc.id) ?? 0;
            const remainingPaise = Math.max(0, agreedPaise - alreadyAllocatedPaise);

            if (alloc.allocatedAmount.paise > remainingPaise) {
              throw new BadRequestError(
                `Allocation for "${svc.serviceNameSnapshot}" (${formatInrFromPaise(
                  alloc.allocatedAmount.paise
                )}) exceeds its remaining outstanding fee of ${formatInrFromPaise(
                  remainingPaise
                )}`
              );
            }
          }
        }

        const receiptNumber = await generateNextReceiptNumber(
          tx,
          authContext.officeId,
          input.receivedAt,
          attempt
        );

        const payment = await tx.clientPayment.create({
          data: {
            officeId: authContext.officeId,
            clientId: client.id,
            receiptNumber,
            amount: paiseToPrismaDecimal(input.amount.paise),
            paymentMethod: input.paymentMethod,
            transactionReference: input.transactionReference ?? null,
            receivedAt: input.receivedAt,
            notes: input.notes ?? null,
            status: PaymentStatus.ACTIVE,
            receivedById: authContext.userId,
          },
        });

        for (const alloc of requestedAllocations) {
          await tx.paymentAllocation.create({
            data: {
              officeId: authContext.officeId,
              paymentId: payment.id,
              clientServiceId: alloc.clientServiceId,
              allocatedAmount: paiseToPrismaDecimal(alloc.allocatedAmount.paise),
            },
          });
        }

        const fullRecord = await tx.clientPayment.findFirstOrThrow({
          where: {
            id: payment.id,
            officeId: authContext.officeId,
          },
          include: paymentInclude,
        });

        const totalAllocatedPaise = requestedAllocations.reduce(
          (sum, a) => sum + a.allocatedAmount.paise,
          0
        );
        const unallocatedAdvancePaise = Math.max(
          0,
          input.amount.paise - totalAllocatedPaise
        );

        await recordAuditLog(tx, {
          officeId: authContext.officeId,
          actorUserId: authContext.userId,
          action: 'PAYMENT_CREATED',
          targetType: 'ClientPayment',
          targetId: payment.id,
          metadata: {
            receiptNumber,
            clientId: client.id,
            clientCode: client.clientCode,
            amount: paiseToDecimalString(input.amount.paise),
            paymentMethod: input.paymentMethod,
            allocatedTotal: paiseToDecimalString(totalAllocatedPaise),
            unallocatedAdvance: paiseToDecimalString(unallocatedAdvancePaise),
            allocationCount: requestedAllocations.length,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return fullRecord;
      });

      return sanitizePayment(created as unknown as PaymentWithRelations);
    } catch (err) {
      if (isUniqueConstraintError(err) && attempt < MAX_RECEIPT_ATTEMPTS - 1) {
        continue;
      }
      if (isUniqueConstraintError(err)) {
        throw new ConflictError(
          'Unable to generate a unique receipt number due to concurrent requests; please retry'
        );
      }
      throw err;
    }
  }

  throw new ConflictError('Unable to create payment; please try again');
}

function buildPaymentsWhereClause(
  officeId: string,
  query: ListPaymentsQuery
): Prisma.ClientPaymentWhereInput {
  const where: Prisma.ClientPaymentWhereInput = {
    officeId,
  };

  if (query.clientId) {
    where.clientId = query.clientId;
  }
  if (query.paymentMethod) {
    where.paymentMethod = query.paymentMethod;
  }
  if (query.status) {
    where.status = query.status;
  }
  if (query.dateFrom || query.dateTo) {
    where.receivedAt = {
      ...(query.dateFrom ? { gte: startOfDayUTC(query.dateFrom) } : {}),
      ...(query.dateTo ? { lte: endOfDayUTC(query.dateTo) } : {}),
    };
  }
  if (query.search) {
    where.OR = [
      { receiptNumber: { contains: query.search } },
      { transactionReference: { contains: query.search } },
      { client: { name: { contains: query.search } } },
      { client: { clientCode: { contains: query.search } } },
    ];
  }

  return where;
}

export async function listPayments(
  authContext: AuthContext,
  query: ListPaymentsQuery
) {
  assertCanAccessPayments(authContext);

  const where = buildPaymentsWhereClause(authContext.officeId, query);
  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    prisma.clientPayment.findMany({
      where,
      include: paymentInclude,
      orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.clientPayment.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    payments: items.map((item) =>
      sanitizePayment(item as unknown as PaymentWithRelations)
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

export async function getPaymentById(
  authContext: AuthContext,
  paymentId: string
) {
  assertCanAccessPayments(authContext);

  const payment = await prisma.clientPayment.findFirst({
    where: {
      id: paymentId,
      officeId: authContext.officeId,
    },
    include: paymentInclude,
  });

  if (!payment) {
    throw new NotFoundError('Payment record not found');
  }

  return sanitizePayment(payment as unknown as PaymentWithRelations);
}

export async function voidPayment(
  authContext: AuthContext,
  paymentId: string,
  input: VoidPaymentInput,
  meta: RequestMeta
) {
  assertCanVoidPayment(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'voiding client payments'
  );

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.clientPayment.findFirst({
      where: {
        id: paymentId,
        officeId: authContext.officeId,
      },
      include: paymentInclude,
    });

    if (!existing) {
      throw new NotFoundError('Payment record not found');
    }

    if (existing.status === PaymentStatus.VOIDED) {
      throw new ConflictError('This payment has already been voided');
    }

    const voidedAt = new Date();
    const res = await tx.clientPayment.updateMany({
      where: {
        id: paymentId,
        officeId: authContext.officeId,
        status: PaymentStatus.ACTIVE,
      },
      data: {
        status: PaymentStatus.VOIDED,
        voidReason: input.voidReason,
        voidedAt,
        voidedById: authContext.userId,
      },
    });

    if (res.count === 0) {
      throw new ConflictError('This payment has already been voided');
    }

    const refreshed = await tx.clientPayment.findFirstOrThrow({
      where: {
        id: paymentId,
        officeId: authContext.officeId,
      },
      include: paymentInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'PAYMENT_VOIDED',
      targetType: 'ClientPayment',
      targetId: paymentId,
      metadata: {
        receiptNumber: existing.receiptNumber,
        clientId: existing.clientId,
        amount: paiseToDecimalString(decimalToPaise(existing.amount)),
        voidReason: input.voidReason,
        voidedAt: voidedAt.toISOString(),
        reversedAllocationCount: existing.allocations.length,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return refreshed;
  });

  return sanitizePayment(updated as unknown as PaymentWithRelations);
}

export async function updateClientServiceFee(
  authContext: AuthContext,
  serviceId: string,
  input: UpdateServiceFeeInput,
  meta: RequestMeta
) {
  assertCanAccessPayments(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating service fees'
  );

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.clientService.findFirst({
      where: {
        id: serviceId,
        officeId: authContext.officeId,
      },
      include: {
        client: {
          select: {
            id: true,
            clientCode: true,
            name: true,
          },
        },
        officeService: {
          select: {
            id: true,
            category: true,
            serviceName: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundError('Client service record not found');
    }

    const previousFeePaise = decimalToPaise(existing.agreedFeeAmount);
    const newFeePaise = input.agreedFeeAmount.paise;

    const activeAllocations = await tx.paymentAllocation.findMany({
      where: {
        officeId: authContext.officeId,
        clientServiceId: serviceId,
        payment: {
          status: PaymentStatus.ACTIVE,
        },
      },
      select: {
        allocatedAmount: true,
      },
    });

    const allocatedPaise = activeAllocations.reduce(
      (sum, row) => sum + decimalToPaise(row.allocatedAmount),
      0
    );

    const feeUpdatedAt = new Date();
    await tx.clientService.updateMany({
      where: {
        id: serviceId,
        officeId: authContext.officeId,
      },
      data: {
        agreedFeeAmount: paiseToPrismaDecimal(newFeePaise),
        feeUpdatedAt,
        feeUpdatedById: authContext.userId,
      },
    });

    const outstandingPaise = Math.max(0, newFeePaise - allocatedPaise);
    const isFeeBelowAllocated = newFeePaise < allocatedPaise;
    const overAllocatedPaise = Math.max(0, allocatedPaise - newFeePaise);

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'SERVICE_FEE_UPDATED',
      targetType: 'ClientService',
      targetId: serviceId,
      metadata: {
        clientId: existing.clientId,
        serviceName: existing.serviceNameSnapshot,
        previousFee: paiseToDecimalString(previousFeePaise),
        newFee: paiseToDecimalString(newFeePaise),
        activeAllocatedAmount: paiseToDecimalString(allocatedPaise),
        outstandingAmount: paiseToDecimalString(outstandingPaise),
        isFeeBelowAllocated,
        overAllocatedAmount: paiseToDecimalString(overAllocatedPaise),
        notes: input.notes ?? null,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      serviceId: existing.id,
      clientId: existing.clientId,
      clientName: existing.client.name,
      clientCode: existing.client.clientCode,
      serviceName: existing.serviceNameSnapshot,
      serviceReference: existing.serviceReference,
      category: existing.officeService.category,
      financialYear: existing.financialYear,
      quarter: existing.quarter,
      filingStatus: existing.filingStatus,
      agreedFeeAmount: paiseToNumber(newFeePaise),
      agreedFeeAmountFormatted: formatInrFromPaise(newFeePaise),
      allocatedAmount: paiseToNumber(allocatedPaise),
      allocatedAmountFormatted: formatInrFromPaise(allocatedPaise),
      outstandingAmount: paiseToNumber(outstandingPaise),
      outstandingAmountFormatted: formatInrFromPaise(outstandingPaise),
      isFeeBelowAllocated,
      overAllocatedAmount: paiseToNumber(overAllocatedPaise),
      overAllocatedAmountFormatted: formatInrFromPaise(overAllocatedPaise),
      feeUpdatedAt,
    };
  });

  return result;
}

export async function getClientPaymentSummary(
  authContext: AuthContext,
  clientId: string
) {
  assertCanAccessPayments(authContext);

  const client = await prisma.client.findFirst({
    where: {
      id: clientId,
      officeId: authContext.officeId,
    },
    select: {
      id: true,
      clientCode: true,
      name: true,
      mobile: true,
      clientType: true,
      status: true,
    },
  });

  if (!client) {
    throw new NotFoundError('Client not found in your office');
  }

  const [services, payments] = await Promise.all([
    prisma.clientService.findMany({
      where: {
        officeId: authContext.officeId,
        clientId,
      },
      include: {
        officeService: {
          select: {
            category: true,
          },
        },
        feeUpdatedBy: {
          select: {
            fullName: true,
          },
        },
      },
      orderBy: [{ receivedDate: 'desc' }, { createdAt: 'desc' }],
    }),
    prisma.clientPayment.findMany({
      where: {
        officeId: authContext.officeId,
        clientId,
      },
      include: {
        allocations: {
          select: {
            clientServiceId: true,
            allocatedAmount: true,
          },
        },
      },
      orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }],
    }),
  ]);

  const activeAllocatedByServicePaise = new Map<string, number>();
  let totalReceivedPaise = 0;
  let totalAllocatedPaise = 0;
  let activePaymentCount = 0;
  let voidedPaymentCount = 0;

  for (const payment of payments) {
    if (payment.status !== PaymentStatus.ACTIVE) {
      voidedPaymentCount += 1;
      continue;
    }
    activePaymentCount += 1;
    totalReceivedPaise += decimalToPaise(payment.amount);
    for (const alloc of payment.allocations) {
      const amtPaise = decimalToPaise(alloc.allocatedAmount);
      totalAllocatedPaise += amtPaise;
      const prev = activeAllocatedByServicePaise.get(alloc.clientServiceId) ?? 0;
      activeAllocatedByServicePaise.set(alloc.clientServiceId, prev + amtPaise);
    }
  }

  let totalServiceFeesPaise = 0;
  let totalOutstandingPaise = 0;
  let servicesNeedingReviewCount = 0;

  const serviceBreakdown = services.map((svc) => {
    const agreedPaise = decimalToPaise(svc.agreedFeeAmount);
    const allocatedPaise = activeAllocatedByServicePaise.get(svc.id) ?? 0;
    const outstandingPaise = Math.max(0, agreedPaise - allocatedPaise);
    const isFeeBelowAllocated = agreedPaise < allocatedPaise;
    const overAllocatedPaise = Math.max(0, allocatedPaise - agreedPaise);

    if (isFeeBelowAllocated) {
      servicesNeedingReviewCount += 1;
    }

    totalServiceFeesPaise += agreedPaise;
    totalOutstandingPaise += outstandingPaise;

    return {
      id: svc.id,
      serviceName: svc.serviceNameSnapshot,
      serviceReference: svc.serviceReference,
      category: svc.officeService?.category ?? ServiceCategory.OTHER,
      financialYear: svc.financialYear,
      quarter: svc.quarter,
      filingStatus: svc.filingStatus,
      receivedDate: svc.receivedDate,
      dueDate: svc.dueDate,
      agreedFeeAmount: paiseToNumber(agreedPaise),
      agreedFeeAmountFormatted: formatInrFromPaise(agreedPaise),
      allocatedAmount: paiseToNumber(allocatedPaise),
      allocatedAmountFormatted: formatInrFromPaise(allocatedPaise),
      outstandingAmount: paiseToNumber(outstandingPaise),
      outstandingAmountFormatted: formatInrFromPaise(outstandingPaise),
      isFeeBelowAllocated,
      overAllocatedAmount: paiseToNumber(overAllocatedPaise),
      overAllocatedAmountFormatted: formatInrFromPaise(overAllocatedPaise),
      feeUpdatedAt: svc.feeUpdatedAt,
      feeUpdatedByName: svc.feeUpdatedBy?.fullName ?? null,
    };
  });

  const totalUnallocatedAdvancePaise = Math.max(
    0,
    totalReceivedPaise - totalAllocatedPaise
  );

  return {
    client,
    summary: {
      currency: 'INR' as const,
      totalServiceFees: paiseToNumber(totalServiceFeesPaise),
      totalServiceFeesFormatted: formatInrFromPaise(totalServiceFeesPaise),
      totalReceived: paiseToNumber(totalReceivedPaise),
      totalReceivedFormatted: formatInrFromPaise(totalReceivedPaise),
      totalAllocated: paiseToNumber(totalAllocatedPaise),
      totalAllocatedFormatted: formatInrFromPaise(totalAllocatedPaise),
      totalUnallocatedAdvance: paiseToNumber(totalUnallocatedAdvancePaise),
      totalUnallocatedAdvanceFormatted: formatInrFromPaise(
        totalUnallocatedAdvancePaise
      ),
      outstandingAmount: paiseToNumber(totalOutstandingPaise),
      outstandingAmountFormatted: formatInrFromPaise(totalOutstandingPaise),
      activePaymentCount,
      voidedPaymentCount,
      servicesCount: services.length,
      servicesNeedingReviewCount,
    },
    services: serviceBreakdown,
  };
}

export async function getClientPaymentHistory(
  authContext: AuthContext,
  clientId: string,
  query: ClientPaymentHistoryQuery
) {
  assertCanAccessPayments(authContext);

  const client = await prisma.client.findFirst({
    where: {
      id: clientId,
      officeId: authContext.officeId,
    },
    select: { id: true },
  });

  if (!client) {
    throw new NotFoundError('Client not found in your office');
  }

  const where: Prisma.ClientPaymentWhereInput = {
    officeId: authContext.officeId,
    clientId,
    ...(query.status ? { status: query.status } : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    prisma.clientPayment.findMany({
      where,
      include: paymentInclude,
      orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.clientPayment.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    payments: items.map((item) =>
      sanitizePayment(item as unknown as PaymentWithRelations)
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

export async function getPaymentStats(
  authContext: AuthContext,
  query: PaymentStatsQuery
) {
  assertCanAccessPayments(authContext);

  const dateWhere: Prisma.ClientPaymentWhereInput =
    query.dateFrom || query.dateTo
      ? {
          receivedAt: {
            ...(query.dateFrom ? { gte: startOfDayUTC(query.dateFrom) } : {}),
            ...(query.dateTo ? { lte: endOfDayUTC(query.dateTo) } : {}),
          },
        }
      : {};

  const [allOfficePayments, rangePayments, allOfficeServices] = await Promise.all([
    prisma.clientPayment.findMany({
      where: {
        officeId: authContext.officeId,
        status: PaymentStatus.ACTIVE,
      },
      select: {
        id: true,
        amount: true,
        allocations: {
          select: {
            clientServiceId: true,
            allocatedAmount: true,
          },
        },
      },
    }),
    prisma.clientPayment.findMany({
      where: {
        officeId: authContext.officeId,
        ...dateWhere,
      },
      select: {
        id: true,
        amount: true,
        paymentMethod: true,
        status: true,
        allocations: {
          select: {
            allocatedAmount: true,
          },
        },
      },
    }),
    prisma.clientService.findMany({
      where: {
        officeId: authContext.officeId,
      },
      select: {
        id: true,
        agreedFeeAmount: true,
      },
    }),
  ]);

  // All-time active service allocations & total unallocated advances across office
  const activeAllocatedByServicePaise = new Map<string, number>();
  let totalOfficeActiveReceivedPaise = 0;
  let totalOfficeActiveAllocatedPaise = 0;

  for (const p of allOfficePayments) {
    totalOfficeActiveReceivedPaise += decimalToPaise(p.amount);
    for (const a of p.allocations) {
      const amtPaise = decimalToPaise(a.allocatedAmount);
      totalOfficeActiveAllocatedPaise += amtPaise;
      activeAllocatedByServicePaise.set(
        a.clientServiceId,
        (activeAllocatedByServicePaise.get(a.clientServiceId) ?? 0) + amtPaise
      );
    }
  }

  let totalAgreedFeesPaise = 0;
  let totalOutstandingFeesPaise = 0;

  for (const svc of allOfficeServices) {
    const feePaise = decimalToPaise(svc.agreedFeeAmount);
    const allocatedPaise = activeAllocatedByServicePaise.get(svc.id) ?? 0;
    totalAgreedFeesPaise += feePaise;
    totalOutstandingFeesPaise += Math.max(0, feePaise - allocatedPaise);
  }

  const totalUnallocatedAdvancesPaise = Math.max(
    0,
    totalOfficeActiveReceivedPaise - totalOfficeActiveAllocatedPaise
  );

  // Selected date-range stats
  let rangeReceivedPaise = 0;
  let rangeAllocatedPaise = 0;
  let activePaymentCount = 0;
  let voidedPaymentCount = 0;

  const byMethodPaise: Record<PaymentMethod, number> = {
    CASH: 0,
    UPI: 0,
    BANK_TRANSFER: 0,
    CHEQUE: 0,
    OTHER: 0,
  };

  for (const p of rangePayments) {
    if (p.status !== PaymentStatus.ACTIVE) {
      voidedPaymentCount += 1;
      continue;
    }
    activePaymentCount += 1;
    const amtPaise = decimalToPaise(p.amount);
    rangeReceivedPaise += amtPaise;
    byMethodPaise[p.paymentMethod] += amtPaise;

    for (const a of p.allocations) {
      rangeAllocatedPaise += decimalToPaise(a.allocatedAmount);
    }
  }

  const rangeUnallocatedAdvancesPaise = Math.max(
    0,
    rangeReceivedPaise - rangeAllocatedPaise
  );

  return {
    currency: 'INR' as const,
    totalReceived: paiseToNumber(rangeReceivedPaise),
    totalReceivedFormatted: formatInrFromPaise(rangeReceivedPaise),
    totalAgreedFees: paiseToNumber(totalAgreedFeesPaise),
    totalAgreedFeesFormatted: formatInrFromPaise(totalAgreedFeesPaise),
    totalOutstandingFees: paiseToNumber(totalOutstandingFeesPaise),
    totalOutstandingFeesFormatted: formatInrFromPaise(totalOutstandingFeesPaise),
    totalUnallocatedAdvances: paiseToNumber(totalUnallocatedAdvancesPaise),
    totalUnallocatedAdvancesFormatted: formatInrFromPaise(
      totalUnallocatedAdvancesPaise
    ),
    unallocatedAdvancesInRange: paiseToNumber(rangeUnallocatedAdvancesPaise),
    paymentCount: activePaymentCount,
    voidedPaymentCount,
    byMethod: {
      CASH: paiseToNumber(byMethodPaise.CASH),
      UPI: paiseToNumber(byMethodPaise.UPI),
      BANK_TRANSFER: paiseToNumber(byMethodPaise.BANK_TRANSFER),
      CHEQUE: paiseToNumber(byMethodPaise.CHEQUE),
      OTHER: paiseToNumber(byMethodPaise.OTHER),
    },
    cashReceived: paiseToNumber(byMethodPaise.CASH),
    upiReceived: paiseToNumber(byMethodPaise.UPI),
    bankTransferReceived: paiseToNumber(byMethodPaise.BANK_TRANSFER),
    chequeReceived: paiseToNumber(byMethodPaise.CHEQUE),
    otherReceived: paiseToNumber(byMethodPaise.OTHER),
  };
}

export async function getOutstandingClients(
  authContext: AuthContext,
  query: OutstandingClientsQuery
) {
  assertCanAccessPayments(authContext);

  const [services, activePayments] = await Promise.all([
    prisma.clientService.findMany({
      where: {
        officeId: authContext.officeId,
        ...(query.search
          ? {
              client: {
                OR: [
                  { name: { contains: query.search } },
                  { clientCode: { contains: query.search } },
                ],
              },
            }
          : {}),
      },
      select: {
        id: true,
        clientId: true,
        agreedFeeAmount: true,
        client: {
          select: {
            id: true,
            clientCode: true,
            name: true,
            mobile: true,
            clientType: true,
          },
        },
      },
    }),
    prisma.clientPayment.findMany({
      where: {
        officeId: authContext.officeId,
        status: PaymentStatus.ACTIVE,
      },
      select: {
        clientId: true,
        amount: true,
        allocations: {
          select: {
            clientServiceId: true,
            allocatedAmount: true,
          },
        },
      },
    }),
  ]);

  const allocatedByServicePaise = new Map<string, number>();
  const receivedByClientPaise = new Map<string, number>();
  const allocatedByClientPaise = new Map<string, number>();

  for (const p of activePayments) {
    receivedByClientPaise.set(
      p.clientId,
      (receivedByClientPaise.get(p.clientId) ?? 0) + decimalToPaise(p.amount)
    );
    for (const a of p.allocations) {
      const amtPaise = decimalToPaise(a.allocatedAmount);
      allocatedByServicePaise.set(
        a.clientServiceId,
        (allocatedByServicePaise.get(a.clientServiceId) ?? 0) + amtPaise
      );
      allocatedByClientPaise.set(
        p.clientId,
        (allocatedByClientPaise.get(p.clientId) ?? 0) + amtPaise
      );
    }
  }

  const clientAgg = new Map<
    string,
    {
      clientId: string;
      clientCode: string;
      clientName: string;
      mobile: string;
      clientType: string;
      totalAgreedFeesPaise: number;
      outstandingPaise: number;
      servicesCount: number;
    }
  >();

  for (const svc of services) {
    const feePaise = decimalToPaise(svc.agreedFeeAmount);
    const allocatedPaise = allocatedByServicePaise.get(svc.id) ?? 0;
    const svcOutstandingPaise = Math.max(0, feePaise - allocatedPaise);

    const existing = clientAgg.get(svc.clientId) ?? {
      clientId: svc.client.id,
      clientCode: svc.client.clientCode,
      clientName: svc.client.name,
      mobile: svc.client.mobile,
      clientType: svc.client.clientType,
      totalAgreedFeesPaise: 0,
      outstandingPaise: 0,
      servicesCount: 0,
    };
    existing.totalAgreedFeesPaise += feePaise;
    existing.outstandingPaise += svcOutstandingPaise;
    existing.servicesCount += 1;
    clientAgg.set(svc.clientId, existing);
  }

  const outstandingClients = Array.from(clientAgg.values())
    .filter((item) => item.outstandingPaise > 0)
    .sort((a, b) => b.outstandingPaise - a.outstandingPaise)
    .slice(0, query.limit)
    .map((item) => {
      const receivedPaise = receivedByClientPaise.get(item.clientId) ?? 0;
      const allocatedPaise = allocatedByClientPaise.get(item.clientId) ?? 0;
      const unallocatedAdvancePaise = Math.max(0, receivedPaise - allocatedPaise);
      return {
        clientId: item.clientId,
        clientCode: item.clientCode,
        clientName: item.clientName,
        mobile: item.mobile,
        clientType: item.clientType,
        totalAgreedFees: paiseToNumber(item.totalAgreedFeesPaise),
        totalAgreedFeesFormatted: formatInrFromPaise(item.totalAgreedFeesPaise),
        totalReceived: paiseToNumber(receivedPaise),
        totalReceivedFormatted: formatInrFromPaise(receivedPaise),
        unallocatedAdvance: paiseToNumber(unallocatedAdvancePaise),
        unallocatedAdvanceFormatted: formatInrFromPaise(unallocatedAdvancePaise),
        outstandingAmount: paiseToNumber(item.outstandingPaise),
        outstandingAmountFormatted: formatInrFromPaise(item.outstandingPaise),
        servicesCount: item.servicesCount,
      };
    });

  return outstandingClients;
}

export async function getRecentPayments(
  authContext: AuthContext,
  query: RecentPaymentsQuery
) {
  assertCanAccessPayments(authContext);

  const items = await prisma.clientPayment.findMany({
    where: {
      officeId: authContext.officeId,
    },
    include: paymentInclude,
    orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }],
    take: query.limit,
  });

  return items.map((item) =>
    sanitizePayment(item as unknown as PaymentWithRelations)
  );
}

export async function getPaymentReceipt(
  authContext: AuthContext,
  paymentId: string
) {
  assertCanAccessPayments(authContext);

  const payment = await prisma.clientPayment.findFirst({
    where: {
      id: paymentId,
      officeId: authContext.officeId,
    },
    include: {
      office: {
        select: {
          name: true,
          email: true,
          phone: true,
          address: true,
        },
      },
      client: {
        select: {
          clientCode: true,
          name: true,
          mobile: true,
        },
      },
      receivedBy: {
        select: {
          fullName: true,
        },
      },
      voidedBy: {
        select: {
          fullName: true,
        },
      },
      allocations: {
        include: {
          clientService: {
            select: {
              serviceNameSnapshot: true,
              serviceReference: true,
              financialYear: true,
              quarter: true,
            },
          },
        },
      },
    },
  });

  if (!payment) {
    throw new NotFoundError('Payment receipt not found');
  }

  const amountPaise = decimalToPaise(payment.amount);
  const allocations = payment.allocations.map((alloc) => {
    const amtPaise = decimalToPaise(alloc.allocatedAmount);
    return {
      serviceName: alloc.clientService.serviceNameSnapshot,
      serviceReference: alloc.clientService.serviceReference,
      financialYear: alloc.clientService.financialYear,
      quarter: alloc.clientService.quarter,
      allocatedAmount: paiseToNumber(amtPaise),
      allocatedAmountFormatted: formatInrFromPaise(amtPaise),
    };
  });

  const allocatedTotalPaise = payment.allocations.reduce(
    (sum, a) => sum + decimalToPaise(a.allocatedAmount),
    0
  );
  const unallocatedAdvancePaise = Math.max(0, amountPaise - allocatedTotalPaise);

  return {
    receiptNumber: payment.receiptNumber,
    status: payment.status,
    currency: 'INR' as const,
    office: {
      name: payment.office.name,
      email: payment.office.email,
      phone: payment.office.phone,
      address: payment.office.address,
    },
    client: {
      name: payment.client.name,
      clientCode: payment.client.clientCode,
      mobile: payment.client.mobile,
    },
    amount: paiseToNumber(amountPaise),
    amountDecimal: paiseToDecimalString(amountPaise),
    amountFormatted: formatInrFromPaise(amountPaise),
    paymentMethod: payment.paymentMethod,
    transactionReference: payment.transactionReference,
    receivedAt: payment.receivedAt,
    receivedByName: payment.receivedBy.fullName,
    notes: payment.notes,
    allocations,
    allocatedTotal: paiseToNumber(allocatedTotalPaise),
    allocatedTotalFormatted: formatInrFromPaise(allocatedTotalPaise),
    unallocatedAdvance: paiseToNumber(unallocatedAdvancePaise),
    unallocatedAdvanceFormatted: formatInrFromPaise(unallocatedAdvancePaise),
    voidedAt: payment.voidedAt,
    voidReason: payment.voidReason,
    voidedByName: payment.voidedBy?.fullName ?? null,
    acknowledgementNotice:
      'Manual fee acknowledgement issued by the office for internal fee tracking. This receipt is not a bank, UPI, or payment gateway transaction confirmation.',
  };
}
