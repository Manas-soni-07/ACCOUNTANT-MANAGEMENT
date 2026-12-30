import crypto from 'crypto';
import {
  ClientStatus,
  ClientType,
  Prisma,
  RoleCode,
} from '../generated/prisma';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import {
  CreateClientInput,
  ListClientsQuery,
  UpdateClientInput,
} from '../validators/client.validator';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import {
  assertCanCreateClient,
  assertSubscriptionAllowsWrite,
} from './subscription.service';

interface ClientWithCreator {
  id: string;
  officeId: string;
  clientCode: string;
  name: string;
  mobile: string;
  alternateMobile: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  panNumber: string | null;
  gstin: string | null;
  clientType: ClientType;
  notes: string | null;
  status: ClientStatus;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
  createdBy?: {
    id: string;
    fullName: string;
  } | null;
}

function assertCanAccessClients(authContext: AuthContext): void {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(
      'Only office owners and accountants can manage clients'
    );
  }
}

function sanitizeClient(client: ClientWithCreator) {
  return {
    id: client.id,
    officeId: client.officeId,
    clientCode: client.clientCode,
    name: client.name,
    mobile: client.mobile,
    alternateMobile: client.alternateMobile,
    email: client.email,
    address: client.address,
    city: client.city,
    state: client.state,
    pincode: client.pincode,
    panNumber: client.panNumber,
    gstin: client.gstin,
    clientType: client.clientType,
    notes: client.notes,
    status: client.status,
    createdById: client.createdById,
    createdByName: client.createdBy?.fullName ?? null,
    createdAt: client.createdAt,
    updatedAt: client.updatedAt,
  };
}

const MAX_AUTO_CODE_ATTEMPTS = 8;

async function generateNextClientCode(
  tx: Prisma.TransactionClient,
  officeId: string,
  attempt = 0
): Promise<string> {
  const existingClients = await tx.client.findMany({
    where: { officeId },
    select: { clientCode: true },
  });

  const existingCodes = new Set(existingClients.map((c) => c.clientCode));
  let maxNumber = existingClients.length;
  for (const code of existingCodes) {
    const match = /^CL-(\d+)$/.exec(code);
    if (match && match[1]) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxNumber) {
        maxNumber = parsed;
      }
    }
  }

  let sequence = maxNumber + 1 + attempt;

  while (true) {
    const base = `CL-${String(sequence).padStart(4, '0')}`;
    const candidate =
      attempt >= 5
        ? `${base}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
        : base;
    if (!existingCodes.has(candidate)) {
      return candidate;
    }
    sequence += 1;
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

function normalizeTaxIdentifier(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(/\s+/g, '').toUpperCase();
  return cleaned.length === 0 ? null : cleaned;
}

async function assertNoDuplicatePanOrGstin(
  officeId: string,
  identifiers: { panNumber?: string | null; gstin?: string | null },
  excludeClientId?: string
): Promise<void> {
  const normalizedPan = normalizeTaxIdentifier(identifiers.panNumber);
  const normalizedGstin = normalizeTaxIdentifier(identifiers.gstin);

  if (normalizedPan) {
    const duplicatePan = await prisma.client.findFirst({
      where: {
        officeId,
        panNumber: normalizedPan,
        ...(excludeClientId ? { id: { not: excludeClientId } } : {}),
      },
      select: { id: true, name: true, clientCode: true },
    });
    if (duplicatePan) {
      throw new ConflictError(
        `A client with PAN ${normalizedPan} already exists in your office (${duplicatePan.name} - ${duplicatePan.clientCode})`
      );
    }
  }

  if (normalizedGstin) {
    const duplicateGstin = await prisma.client.findFirst({
      where: {
        officeId,
        gstin: normalizedGstin,
        ...(excludeClientId ? { id: { not: excludeClientId } } : {}),
      },
      select: { id: true, name: true, clientCode: true },
    });
    if (duplicateGstin) {
      throw new ConflictError(
        `A client with GSTIN ${normalizedGstin} already exists in your office (${duplicateGstin.name} - ${duplicateGstin.clientCode})`
      );
    }
  }
}

export async function createClient(
  authContext: AuthContext,
  input: CreateClientInput,
  meta: RequestMeta
) {
  assertCanAccessClients(authContext);
  await assertCanCreateClient(authContext.officeId);

  if (input.clientCode) {
    const duplicate = await prisma.client.findFirst({
      where: {
        officeId: authContext.officeId,
        clientCode: input.clientCode,
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictError(
        'A client with this client code already exists in your office'
      );
    }
  }

  const normalizedPan = normalizeTaxIdentifier(input.panNumber);
  const normalizedGstin = normalizeTaxIdentifier(input.gstin);
  await assertNoDuplicatePanOrGstin(authContext.officeId, {
    panNumber: normalizedPan,
    gstin: normalizedGstin,
  });

  const maxAttempts = input.clientCode ? 1 : MAX_AUTO_CODE_ATTEMPTS;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const clientCode =
          input.clientCode ??
          (await generateNextClientCode(tx, authContext.officeId, attempt));

        const client = await tx.client.create({
          data: {
            officeId: authContext.officeId,
            createdById: authContext.userId,
            clientCode,
            name: input.name,
            mobile: input.mobile,
            alternateMobile: input.alternateMobile ?? null,
            email: input.email ?? null,
            address: input.address ?? null,
            city: input.city ?? null,
            state: input.state ?? null,
            pincode: input.pincode ?? null,
            panNumber: normalizedPan,
            gstin: normalizedGstin,
            clientType: input.clientType as ClientType,
            notes: input.notes ?? null,
            status: ClientStatus.ACTIVE,
          },
          include: {
            createdBy: {
              select: {
                id: true,
                fullName: true,
              },
            },
          },
        });

        await recordAuditLog(tx, {
          officeId: authContext.officeId,
          actorUserId: authContext.userId,
          action: 'CLIENT_CREATED',
          targetType: 'Client',
          targetId: client.id,
          metadata: {
            clientCode: client.clientCode,
            clientType: client.clientType,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return client;
      });

      return sanitizeClient(created);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        if (!input.clientCode && attempt < maxAttempts - 1) {
          continue;
        }
        throw new ConflictError(
          'A client with this client code already exists in your office'
        );
      }
      throw err;
    }
  }

  throw new ConflictError(
    'Unable to generate a unique client code, please try again'
  );
}

export async function listClients(
  authContext: AuthContext,
  query: ListClientsQuery
) {
  assertCanAccessClients(authContext);

  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const skip = (page - 1) * limit;

  const where: Prisma.ClientWhereInput = {
    officeId: authContext.officeId,
    ...(query.status ? { status: query.status as ClientStatus } : {}),
    ...(query.clientType ? { clientType: query.clientType as ClientType } : {}),
  };

  if (query.search) {
    const searchUpper = query.search.toUpperCase();
    where.OR = [
      { name: { contains: query.search } },
      { mobile: { contains: query.search } },
      { panNumber: { contains: searchUpper } },
      { gstin: { contains: searchUpper } },
      { clientCode: { contains: searchUpper } },
    ];
  }

  const [total, clients] = await Promise.all([
    prisma.client.count({ where }),
    prisma.client.findMany({
      where,
      include: {
        createdBy: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { name: 'asc' }],
      skip,
      take: limit,
    }),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    clients: clients.map(sanitizeClient),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}

export async function getClientStats(authContext: AuthContext) {
  assertCanAccessClients(authContext);

  const [
    totalClients,
    activeClients,
    inactiveClients,
    individualClients,
    businessClients,
  ] = await Promise.all([
    prisma.client.count({
      where: { officeId: authContext.officeId },
    }),
    prisma.client.count({
      where: { officeId: authContext.officeId, status: ClientStatus.ACTIVE },
    }),
    prisma.client.count({
      where: { officeId: authContext.officeId, status: ClientStatus.INACTIVE },
    }),
    prisma.client.count({
      where: { officeId: authContext.officeId, clientType: ClientType.INDIVIDUAL },
    }),
    prisma.client.count({
      where: { officeId: authContext.officeId, clientType: ClientType.BUSINESS },
    }),
  ]);

  return {
    totalClients,
    activeClients,
    inactiveClients,
    individualClients,
    businessClients,
  };
}

export async function getClientById(
  authContext: AuthContext,
  clientId: string
) {
  assertCanAccessClients(authContext);

  const client = await prisma.client.findFirst({
    where: {
      id: clientId,
      officeId: authContext.officeId,
    },
    include: {
      createdBy: {
        select: {
          id: true,
          fullName: true,
        },
      },
    },
  });

  if (!client) {
    throw new NotFoundError('Client not found in your office');
  }

  return sanitizeClient(client);
}

export async function updateClient(
  authContext: AuthContext,
  clientId: string,
  input: UpdateClientInput,
  meta: RequestMeta
) {
  assertCanAccessClients(authContext);
  await assertSubscriptionAllowsWrite(authContext.officeId, 'updating clients');

  const existing = await prisma.client.findFirst({
    where: {
      id: clientId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('Client not found in your office');
  }

  if (input.clientCode && input.clientCode !== existing.clientCode) {
    const duplicate = await prisma.client.findFirst({
      where: {
        officeId: authContext.officeId,
        clientCode: input.clientCode,
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictError(
        'A client with this client code already exists in your office'
      );
    }
  }

  const nextPan =
    input.panNumber !== undefined
      ? normalizeTaxIdentifier(input.panNumber)
      : undefined;
  const nextGstin =
    input.gstin !== undefined
      ? normalizeTaxIdentifier(input.gstin)
      : undefined;

  await assertNoDuplicatePanOrGstin(
    authContext.officeId,
    {
      panNumber: nextPan,
      gstin: nextGstin,
    },
    existing.id
  );

  const updateData: Prisma.ClientUncheckedUpdateManyInput = {};
  if (input.clientCode !== undefined) updateData.clientCode = input.clientCode;
  if (input.name !== undefined) updateData.name = input.name;
  if (input.mobile !== undefined) updateData.mobile = input.mobile;
  if (input.alternateMobile !== undefined)
    updateData.alternateMobile = input.alternateMobile;
  if (input.email !== undefined) updateData.email = input.email;
  if (input.address !== undefined) updateData.address = input.address;
  if (input.city !== undefined) updateData.city = input.city;
  if (input.state !== undefined) updateData.state = input.state;
  if (input.pincode !== undefined) updateData.pincode = input.pincode;
  if (input.panNumber !== undefined) updateData.panNumber = nextPan;
  if (input.gstin !== undefined) updateData.gstin = nextGstin;
  if (input.clientType !== undefined)
    updateData.clientType = input.clientType as ClientType;
  if (input.notes !== undefined) updateData.notes = input.notes;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.client.updateMany({
        where: {
          id: existing.id,
          officeId: authContext.officeId,
        },
        data: updateData,
      });

      if (result.count === 0) {
        throw new NotFoundError('Client not found in your office');
      }

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'CLIENT_UPDATED',
        targetType: 'Client',
        targetId: existing.id,
        metadata: {
          updatedFields: Object.keys(updateData),
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return tx.client.findFirstOrThrow({
        where: {
          id: existing.id,
          officeId: authContext.officeId,
        },
        include: {
          createdBy: {
            select: {
              id: true,
              fullName: true,
            },
          },
        },
      });
    });

    return sanitizeClient(updated);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ConflictError(
        'A client with this client code already exists in your office'
      );
    }
    throw err;
  }
}

export async function updateClientStatus(
  authContext: AuthContext,
  clientId: string,
  status: 'ACTIVE' | 'INACTIVE',
  meta: RequestMeta
) {
  assertCanAccessClients(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating client status'
  );

  const existing = await prisma.client.findFirst({
    where: {
      id: clientId,
      officeId: authContext.officeId,
    },
  });

  if (!existing) {
    throw new NotFoundError('Client not found in your office');
  }

  const nextStatus = status as ClientStatus;

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.client.updateMany({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      data: {
        status: nextStatus,
      },
    });

    if (result.count === 0) {
      throw new NotFoundError('Client not found in your office');
    }

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'CLIENT_STATUS_UPDATED',
      targetType: 'Client',
      targetId: existing.id,
      metadata: {
        previousStatus: existing.status,
        newStatus: nextStatus,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return tx.client.findFirstOrThrow({
      where: {
        id: existing.id,
        officeId: authContext.officeId,
      },
      include: {
        createdBy: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
    });
  });

  return sanitizeClient(updated);
}
