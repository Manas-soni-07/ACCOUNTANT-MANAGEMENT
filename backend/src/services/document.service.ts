import {
  DocumentCategory,
  DocumentRequestStatus,
  DocumentStatus,
  Prisma,
  RoleCode,
} from '../generated/prisma';
import { prisma } from '../config/prisma';
import { getStorageAdapter } from '../storage/storageAdapter';
import { AuthContext } from '../types/express';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import { validateUploadedDocumentFile } from '../utils/fileValidation';
import {
  addCalendarDaysToDateKey,
  getDateKeyInTimezone,
  getEndOfDayInOfficeTz,
  getStartOfDayInOfficeTz,
} from '../utils/timezone';
import {
  ApplyChecklistTemplateInput,
  ChecklistClientsQuery,
  CreateDocumentRequestInput,
  ExpiringDocumentsQuery,
  ListDocumentRequestsQuery,
  ListDocumentsQuery,
  UpdateDocumentMetadataInput,
  UpdateDocumentRequestInput,
  UpdateDocumentRequestStatusInput,
  UploadDocumentMetadataInput,
} from '../validators/document.validator';
import {
  CHECKLIST_TEMPLATES,
  getChecklistTemplate,
} from '../utils/checklistTemplates';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import {
  assertCanUploadDocument,
  assertSubscriptionAllowsWrite,
} from './subscription.service';

function assertCanAccessDocuments(authContext: AuthContext): void {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(
      'Only office owners and accountants can access Client Documents management'
    );
  }
}

interface DocumentWithRelations {
  id: string;
  officeId: string;
  clientId: string;
  documentName: string;
  category: DocumentCategory;
  originalFileName: string;
  storageKey: string;
  mimeType: string;
  fileSize: number;
  financialYear: string | null;
  issueDate: Date | null;
  expiryDate: Date | null;
  description: string | null;
  status: DocumentStatus;
  uploadedById: string;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  client?: {
    id: string;
    clientCode: string;
    name: string;
    mobile: string;
    clientType: string;
  } | null;
  uploadedBy?: {
    id: string;
    fullName: string;
  } | null;
}

const documentInclude = {
  client: {
    select: {
      id: true,
      clientCode: true,
      name: true,
      mobile: true,
      clientType: true,
    },
  },
  uploadedBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
} as const;

function sanitizeDocument(record: DocumentWithRelations) {
  const todayKey = getDateKeyInTimezone(new Date());
  const expiryKey = record.expiryDate
    ? record.expiryDate.toISOString().slice(0, 10)
    : null;
  const soonKey = addCalendarDaysToDateKey(todayKey, 30);

  const isExpired = Boolean(
    record.status === DocumentStatus.ACTIVE && expiryKey && expiryKey < todayKey
  );
  const isExpiringSoon = Boolean(
    record.status === DocumentStatus.ACTIVE &&
      expiryKey &&
      expiryKey >= todayKey &&
      expiryKey <= soonKey
  );

  // Never expose storageKey or internal storage paths
  return {
    id: record.id,
    clientId: record.clientId,
    documentName: record.documentName,
    category: record.category,
    originalFileName: record.originalFileName,
    mimeType: record.mimeType,
    fileSize: record.fileSize,
    financialYear: record.financialYear,
    issueDate: record.issueDate,
    expiryDate: record.expiryDate,
    description: record.description,
    status: record.status,
    isExpired,
    isExpiringSoon,
    uploadedByName: record.uploadedBy?.fullName ?? null,
    archivedAt: record.archivedAt,
    client: record.client
      ? {
          id: record.client.id,
          clientCode: record.client.clientCode,
          name: record.client.name,
          mobile: record.client.mobile,
          clientType: record.client.clientType,
        }
      : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

interface DocumentRequestWithRelations {
  id: string;
  officeId: string;
  clientId: string;
  documentName: string;
  category: DocumentCategory;
  description: string | null;
  templateType?: string | null;
  requestedById: string;
  dueDate: Date | null;
  status: DocumentRequestStatus;
  receivedDocumentId: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  client?: {
    id: string;
    clientCode: string;
    name: string;
    mobile: string;
    clientType: string;
  } | null;
  requestedBy?: {
    id: string;
    fullName: string;
  } | null;
  receivedDocument?: {
    id: string;
    documentName: string;
    originalFileName: string;
    status: DocumentStatus;
  } | null;
}

const documentRequestInclude = {
  client: {
    select: {
      id: true,
      clientCode: true,
      name: true,
      mobile: true,
      clientType: true,
    },
  },
  requestedBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
  receivedDocument: {
    select: {
      id: true,
      documentName: true,
      originalFileName: true,
      status: true,
    },
  },
} as const;

function sanitizeDocumentRequest(record: DocumentRequestWithRelations) {
  const todayKey = getDateKeyInTimezone(new Date());
  const dueKey = record.dueDate ? record.dueDate.toISOString().slice(0, 10) : null;
  const isOverdue = Boolean(
    record.status === DocumentRequestStatus.REQUESTED &&
      dueKey &&
      dueKey < todayKey
  );

  return {
    id: record.id,
    clientId: record.clientId,
    documentName: record.documentName,
    category: record.category,
    description: record.description,
    templateType: record.templateType ?? null,
    dueDate: record.dueDate,
    status: record.status,
    isOverdue,
    requestedByName: record.requestedBy?.fullName ?? null,
    receivedDocumentId: record.receivedDocumentId,
    receivedDocument: record.receivedDocument
      ? {
          id: record.receivedDocument.id,
          documentName: record.receivedDocument.documentName,
          originalFileName: record.receivedDocument.originalFileName,
          status: record.receivedDocument.status,
        }
      : null,
    completedAt: record.completedAt,
    client: record.client
      ? {
          id: record.client.id,
          clientCode: record.client.clientCode,
          name: record.client.name,
          mobile: record.client.mobile,
          clientType: record.client.clientType,
        }
      : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export async function uploadDocument(
  authContext: AuthContext,
  input: UploadDocumentMetadataInput,
  file: {
    originalname: string;
    mimetype?: string;
    buffer: Buffer;
  },
  meta: RequestMeta
) {
  assertCanAccessDocuments(authContext);
  await assertCanUploadDocument(authContext.officeId, file.buffer.length);

  const client = await prisma.client.findFirst({
    where: {
      id: input.clientId,
      officeId: authContext.officeId,
    },
    select: {
      id: true,
      clientCode: true,
    },
  });

  if (!client) {
    throw new NotFoundError('Client not found in your office');
  }

  if (input.documentRequestId) {
    const reqRecord = await prisma.clientDocumentRequest.findFirst({
      where: {
        id: input.documentRequestId,
        officeId: authContext.officeId,
      },
      select: {
        id: true,
        clientId: true,
        status: true,
      },
    });
    if (!reqRecord) {
      throw new NotFoundError('Document request not found in your office');
    }
    if (reqRecord.clientId !== client.id) {
      throw new BadRequestError(
        'Linked document request does not belong to the selected client'
      );
    }
    if (reqRecord.status === DocumentRequestStatus.CANCELLED) {
      throw new BadRequestError(
        'Cannot fulfill a cancelled document request'
      );
    }
    if (reqRecord.status === DocumentRequestStatus.RECEIVED) {
      throw new BadRequestError(
        'This document request has already been marked as received'
      );
    }
  }

  const validatedFile = validateUploadedDocumentFile({
    officeId: authContext.officeId,
    clientId: client.id,
    originalName: file.originalname,
    declaredMimeType: file.mimetype,
    buffer: file.buffer,
  });

  const storage = getStorageAdapter();
  await storage.putObject({
    storageKey: validatedFile.storageKey,
    buffer: file.buffer,
    mimeType: validatedFile.mimeType,
  });

  try {
    const created = await prisma.$transaction(async (tx) => {
      const doc = await tx.clientDocument.create({
        data: {
          officeId: authContext.officeId,
          clientId: client.id,
          documentName: input.documentName,
          category: input.category,
          originalFileName: validatedFile.safeOriginalFileName,
          storageKey: validatedFile.storageKey,
          mimeType: validatedFile.mimeType,
          fileSize: validatedFile.fileSize,
          financialYear: input.financialYear ?? null,
          issueDate: input.issueDate ?? null,
          expiryDate: input.expiryDate ?? null,
          description: input.description ?? null,
          status: DocumentStatus.ACTIVE,
          uploadedById: authContext.userId,
        },
        include: documentInclude,
      });

      if (input.documentRequestId) {
        const completedAt = new Date();
        await tx.clientDocumentRequest.updateMany({
          where: {
            id: input.documentRequestId,
            officeId: authContext.officeId,
            clientId: client.id,
          },
          data: {
            status: DocumentRequestStatus.RECEIVED,
            receivedDocumentId: doc.id,
            completedAt,
          },
        });

        await recordAuditLog(tx, {
          officeId: authContext.officeId,
          actorUserId: authContext.userId,
          action: 'DOCUMENT_REQUEST_FULFILLED',
          targetType: 'ClientDocumentRequest',
          targetId: input.documentRequestId,
          metadata: {
            receivedDocumentId: doc.id,
            clientId: client.id,
            category: input.category,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'DOCUMENT_UPLOADED',
        targetType: 'ClientDocument',
        targetId: doc.id,
        metadata: {
          clientId: client.id,
          category: input.category,
          mimeType: validatedFile.mimeType,
          fileSize: validatedFile.fileSize,
          financialYear: input.financialYear ?? null,
          storageProvider: storage.provider,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return doc;
    });

    return sanitizeDocument(created as unknown as DocumentWithRelations);
  } catch (err) {
    await storage.deleteObject(validatedFile.storageKey).catch(() => {});
    throw err;
  }
}

export async function listDocuments(
  authContext: AuthContext,
  query: ListDocumentsQuery
) {
  assertCanAccessDocuments(authContext);

  const where: Prisma.ClientDocumentWhereInput = {
    officeId: authContext.officeId,
  };

  if (query.clientId) where.clientId = query.clientId;
  if (query.category) where.category = query.category;
  if (query.financialYear) where.financialYear = query.financialYear;
  if (query.status) where.status = query.status;

  if (query.expiringWithinDays !== undefined) {
    const todayKey = getDateKeyInTimezone(new Date());
    const cutoffKey = addCalendarDaysToDateKey(todayKey, query.expiringWithinDays);
    where.status = DocumentStatus.ACTIVE;
    where.expiryDate = {
      gte: new Date(`${todayKey}T00:00:00.000Z`),
      lte: new Date(`${cutoffKey}T23:59:59.999Z`),
    };
  }

  if (query.search) {
    where.OR = [
      { documentName: { contains: query.search } },
      { originalFileName: { contains: query.search } },
      { client: { name: { contains: query.search } } },
      { client: { clientCode: { contains: query.search } } },
    ];
  }

  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    prisma.clientDocument.findMany({
      where,
      include: documentInclude,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.clientDocument.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    documents: items.map((d) =>
      sanitizeDocument(d as unknown as DocumentWithRelations)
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

export async function getClientDocuments(
  authContext: AuthContext,
  clientId: string,
  query: Partial<ListDocumentsQuery>
) {
  assertCanAccessDocuments(authContext);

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
    },
  });

  if (!client) {
    throw new NotFoundError('Client not found in your office');
  }

  const docsRes = await listDocuments(authContext, {
    page: query.page ?? 1,
    limit: query.limit ?? 50,
    clientId,
    category: query.category,
    financialYear: query.financialYear,
    status: query.status,
    search: query.search,
  });

  return {
    client,
    ...docsRes,
  };
}

export async function getDocumentById(
  authContext: AuthContext,
  documentId: string
) {
  assertCanAccessDocuments(authContext);

  const doc = await prisma.clientDocument.findFirst({
    where: {
      id: documentId,
      officeId: authContext.officeId,
    },
    include: documentInclude,
  });

  if (!doc) {
    throw new NotFoundError('Document not found');
  }

  return sanitizeDocument(doc as unknown as DocumentWithRelations);
}

export async function downloadDocument(
  authContext: AuthContext,
  documentId: string,
  mode: 'download' | 'preview',
  meta: RequestMeta
) {
  assertCanAccessDocuments(authContext);

  const doc = await prisma.clientDocument.findFirst({
    where: {
      id: documentId,
      officeId: authContext.officeId,
    },
    select: {
      id: true,
      clientId: true,
      storageKey: true,
      originalFileName: true,
      mimeType: true,
      fileSize: true,
      category: true,
    },
  });

  if (!doc) {
    throw new NotFoundError('Document not found');
  }

  const storage = getStorageAdapter();
  const buffer = await storage.getObjectBuffer(doc.storageKey);

  await recordAuditLog(prisma, {
    officeId: authContext.officeId,
    actorUserId: authContext.userId,
    action: 'DOCUMENT_DOWNLOADED',
    targetType: 'ClientDocument',
    targetId: doc.id,
    metadata: {
      clientId: doc.clientId,
      category: doc.category,
      mode,
      mimeType: doc.mimeType,
      fileSize: doc.fileSize,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    buffer,
    mimeType: doc.mimeType,
    fileName: doc.originalFileName,
    fileSize: doc.fileSize,
  };
}

export async function updateDocumentMetadata(
  authContext: AuthContext,
  documentId: string,
  input: UpdateDocumentMetadataInput,
  meta: RequestMeta
) {
  assertCanAccessDocuments(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating document metadata'
  );

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.clientDocument.findFirst({
      where: {
        id: documentId,
        officeId: authContext.officeId,
      },
    });

    if (!existing) {
      throw new NotFoundError('Document not found');
    }

    const nextIssueDate =
      input.issueDate !== undefined ? input.issueDate : existing.issueDate;
    const nextExpiryDate =
      input.expiryDate !== undefined ? input.expiryDate : existing.expiryDate;

    if (nextIssueDate && nextExpiryDate && nextExpiryDate < nextIssueDate) {
      throw new BadRequestError('Expiry date cannot be earlier than issue date');
    }

    await tx.clientDocument.updateMany({
      where: {
        id: documentId,
        officeId: authContext.officeId,
      },
      data: {
        ...(input.documentName !== undefined
          ? { documentName: input.documentName }
          : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.financialYear !== undefined
          ? { financialYear: input.financialYear }
          : {}),
        ...(input.issueDate !== undefined ? { issueDate: input.issueDate } : {}),
        ...(input.expiryDate !== undefined
          ? { expiryDate: input.expiryDate }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
      },
    });

    const refreshed = await tx.clientDocument.findFirstOrThrow({
      where: {
        id: documentId,
        officeId: authContext.officeId,
      },
      include: documentInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'DOCUMENT_METADATA_UPDATED',
      targetType: 'ClientDocument',
      targetId: documentId,
      metadata: {
        clientId: existing.clientId,
        updatedFields: Object.keys(input),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return refreshed;
  });

  return sanitizeDocument(updated as unknown as DocumentWithRelations);
}

export async function archiveDocument(
  authContext: AuthContext,
  documentId: string,
  meta: RequestMeta
) {
  assertCanAccessDocuments(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'archiving documents'
  );

  const archived = await prisma.$transaction(async (tx) => {
    const existing = await tx.clientDocument.findFirst({
      where: {
        id: documentId,
        officeId: authContext.officeId,
      },
    });

    if (!existing) {
      throw new NotFoundError('Document not found');
    }

    if (existing.status === DocumentStatus.ARCHIVED) {
      throw new ConflictError('Document is already archived');
    }

    const archivedAt = new Date();
    await tx.clientDocument.updateMany({
      where: {
        id: documentId,
        officeId: authContext.officeId,
        status: DocumentStatus.ACTIVE,
      },
      data: {
        status: DocumentStatus.ARCHIVED,
        archivedAt,
      },
    });

    const refreshed = await tx.clientDocument.findFirstOrThrow({
      where: {
        id: documentId,
        officeId: authContext.officeId,
      },
      include: documentInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'DOCUMENT_ARCHIVED',
      targetType: 'ClientDocument',
      targetId: documentId,
      metadata: {
        clientId: existing.clientId,
        category: existing.category,
        archivedAt: archivedAt.toISOString(),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return refreshed;
  });

  return sanitizeDocument(archived as unknown as DocumentWithRelations);
}

export async function getDocumentStats(authContext: AuthContext) {
  assertCanAccessDocuments(authContext);

  const todayKey = getDateKeyInTimezone(new Date());
  const soonKey = addCalendarDaysToDateKey(todayKey, 30);
  const startOfToday = getStartOfDayInOfficeTz(new Date());
  const endOfSoon = getEndOfDayInOfficeTz(
    new Date(`${soonKey}T12:00:00.000Z`)
  );

  const [docs, requests] = await Promise.all([
    prisma.clientDocument.findMany({
      where: { officeId: authContext.officeId },
      select: {
        id: true,
        category: true,
        status: true,
        expiryDate: true,
      },
    }),
    prisma.clientDocumentRequest.findMany({
      where: { officeId: authContext.officeId },
      select: {
        id: true,
        status: true,
        dueDate: true,
      },
    }),
  ]);

  const byCategory: Record<DocumentCategory, number> = {
    PAN_CARD: 0,
    AADHAAR: 0,
    GST_CERTIFICATE: 0,
    ITR_ACKNOWLEDGEMENT: 0,
    BANK_STATEMENT: 0,
    FORM_16: 0,
    TDS_CERTIFICATE: 0,
    BUSINESS_REGISTRATION: 0,
    ADDRESS_PROOF: 0,
    OTHER: 0,
  };

  let activeDocuments = 0;
  let archivedDocuments = 0;
  let expiringSoonCount = 0;
  let expiredCount = 0;

  for (const doc of docs) {
    if (doc.status === DocumentStatus.ARCHIVED) {
      archivedDocuments += 1;
      continue;
    }
    activeDocuments += 1;
    byCategory[doc.category] += 1;
    if (doc.expiryDate) {
      const expKey = doc.expiryDate.toISOString().slice(0, 10);
      if (expKey < todayKey) {
        expiredCount += 1;
      } else if (expKey <= soonKey) {
        expiringSoonCount += 1;
      }
    }
  }

  let pendingRequestsCount = 0;
  let receivedRequestsCount = 0;
  let notApplicableRequestsCount = 0;
  let cancelledRequestsCount = 0;
  let overdueRequestsCount = 0;

  for (const req of requests) {
    if (req.status === DocumentRequestStatus.REQUESTED) {
      pendingRequestsCount += 1;
      if (req.dueDate && req.dueDate.toISOString().slice(0, 10) < todayKey) {
        overdueRequestsCount += 1;
      }
    } else if (req.status === DocumentRequestStatus.RECEIVED) {
      receivedRequestsCount += 1;
    } else if (req.status === DocumentRequestStatus.NOT_APPLICABLE) {
      notApplicableRequestsCount += 1;
    } else {
      cancelledRequestsCount += 1;
    }
  }

  void startOfToday;
  void endOfSoon;

  return {
    totalDocuments: activeDocuments,
    archivedDocuments,
    expiringSoonCount,
    expiredCount,
    pendingRequestsCount,
    receivedRequestsCount,
    notApplicableRequestsCount,
    cancelledRequestsCount,
    overdueRequestsCount,
    byCategory,
  };
}

export async function getExpiringDocuments(
  authContext: AuthContext,
  query: ExpiringDocumentsQuery
) {
  assertCanAccessDocuments(authContext);

  const todayKey = getDateKeyInTimezone(new Date());
  const cutoffKey = addCalendarDaysToDateKey(todayKey, query.days);

  const docs = await prisma.clientDocument.findMany({
    where: {
      officeId: authContext.officeId,
      status: DocumentStatus.ACTIVE,
      expiryDate: {
        ...(query.includeExpired
          ? {}
          : { gte: new Date(`${todayKey}T00:00:00.000Z`) }),
        lte: new Date(`${cutoffKey}T23:59:59.999Z`),
      },
    },
    include: documentInclude,
    orderBy: [{ expiryDate: 'asc' }, { createdAt: 'desc' }],
    take: query.limit,
  });

  return docs.map((d) => sanitizeDocument(d as unknown as DocumentWithRelations));
}

// ---------- Document Requests ----------

export async function createDocumentRequest(
  authContext: AuthContext,
  input: CreateDocumentRequestInput,
  meta: RequestMeta
) {
  assertCanAccessDocuments(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'creating document requests'
  );

  const created = await prisma.$transaction(async (tx) => {
    const client = await tx.client.findFirst({
      where: {
        id: input.clientId,
        officeId: authContext.officeId,
      },
      select: { id: true },
    });

    if (!client) {
      throw new NotFoundError('Client not found in your office');
    }

    const reqRecord = await tx.clientDocumentRequest.create({
      data: {
        officeId: authContext.officeId,
        clientId: client.id,
        documentName: input.documentName,
        category: input.category,
        description: input.description ?? null,
        templateType: input.templateType ?? null,
        dueDate: input.dueDate ?? null,
        status: DocumentRequestStatus.REQUESTED,
        requestedById: authContext.userId,
      },
      include: documentRequestInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'DOCUMENT_REQUEST_CREATED',
      targetType: 'ClientDocumentRequest',
      targetId: reqRecord.id,
      metadata: {
        clientId: client.id,
        category: input.category,
        dueDate: input.dueDate ? input.dueDate.toISOString() : null,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return reqRecord;
  });

  return sanitizeDocumentRequest(created as unknown as DocumentRequestWithRelations);
}

export async function listDocumentRequests(
  authContext: AuthContext,
  query: ListDocumentRequestsQuery
) {
  assertCanAccessDocuments(authContext);

  const todayKey = getDateKeyInTimezone(new Date());
  const where: Prisma.ClientDocumentRequestWhereInput = {
    officeId: authContext.officeId,
  };

  if (query.clientId) where.clientId = query.clientId;
  if (query.category) where.category = query.category;
  if (query.templateType) where.templateType = query.templateType;
  if (query.status) where.status = query.status;

  if (query.overdueOnly) {
    where.status = DocumentRequestStatus.REQUESTED;
    where.dueDate = { lt: new Date(`${todayKey}T00:00:00.000Z`) };
  }

  if (query.search) {
    where.OR = [
      { documentName: { contains: query.search } },
      { client: { name: { contains: query.search } } },
      { client: { clientCode: { contains: query.search } } },
    ];
  }

  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    prisma.clientDocumentRequest.findMany({
      where,
      include: documentRequestInclude,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.clientDocumentRequest.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    requests: items.map((r) =>
      sanitizeDocumentRequest(r as unknown as DocumentRequestWithRelations)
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

export async function getDocumentRequestById(
  authContext: AuthContext,
  requestId: string
) {
  assertCanAccessDocuments(authContext);

  const reqRecord = await prisma.clientDocumentRequest.findFirst({
    where: {
      id: requestId,
      officeId: authContext.officeId,
    },
    include: documentRequestInclude,
  });

  if (!reqRecord) {
    throw new NotFoundError('Document request not found');
  }

  return sanitizeDocumentRequest(
    reqRecord as unknown as DocumentRequestWithRelations
  );
}

export async function updateDocumentRequest(
  authContext: AuthContext,
  requestId: string,
  input: UpdateDocumentRequestInput,
  meta: RequestMeta
) {
  assertCanAccessDocuments(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating document requests'
  );

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.clientDocumentRequest.findFirst({
      where: {
        id: requestId,
        officeId: authContext.officeId,
      },
    });

    if (!existing) {
      throw new NotFoundError('Document request not found');
    }

    await tx.clientDocumentRequest.updateMany({
      where: {
        id: requestId,
        officeId: authContext.officeId,
      },
      data: {
        ...(input.documentName !== undefined
          ? { documentName: input.documentName }
          : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.templateType !== undefined
          ? { templateType: input.templateType }
          : {}),
        ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
      },
    });

    const refreshed = await tx.clientDocumentRequest.findFirstOrThrow({
      where: {
        id: requestId,
        officeId: authContext.officeId,
      },
      include: documentRequestInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'DOCUMENT_REQUEST_UPDATED',
      targetType: 'ClientDocumentRequest',
      targetId: requestId,
      metadata: {
        clientId: existing.clientId,
        updatedFields: Object.keys(input),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return refreshed;
  });

  return sanitizeDocumentRequest(
    updated as unknown as DocumentRequestWithRelations
  );
}

export async function updateDocumentRequestStatus(
  authContext: AuthContext,
  requestId: string,
  input: UpdateDocumentRequestStatusInput,
  meta: RequestMeta
) {
  assertCanAccessDocuments(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'updating document requests'
  );

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.clientDocumentRequest.findFirst({
      where: {
        id: requestId,
        officeId: authContext.officeId,
      },
    });

    if (!existing) {
      throw new NotFoundError('Document request not found');
    }

    let linkedDocId: string | null = existing.receivedDocumentId;

    if (input.receivedDocumentId) {
      const doc = await tx.clientDocument.findFirst({
        where: {
          id: input.receivedDocumentId,
          officeId: authContext.officeId,
        },
        select: {
          id: true,
          clientId: true,
          status: true,
        },
      });
      if (!doc) {
        throw new NotFoundError('Linked document not found in your office');
      }
      if (doc.clientId !== existing.clientId) {
        throw new BadRequestError(
          'Linked document must belong to the same client as the request'
        );
      }
      if (doc.status === DocumentStatus.ARCHIVED) {
        throw new BadRequestError('Cannot link an archived document');
      }
      linkedDocId = doc.id;
    }

    const nextCompletedAt =
      input.status === DocumentRequestStatus.RECEIVED
        ? existing.completedAt ?? new Date()
        : null;

    await tx.clientDocumentRequest.updateMany({
      where: {
        id: requestId,
        officeId: authContext.officeId,
      },
      data: {
        status: input.status,
        receivedDocumentId:
          input.status === DocumentRequestStatus.RECEIVED ? linkedDocId : null,
        completedAt: nextCompletedAt,
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
      },
    });

    const refreshed = await tx.clientDocumentRequest.findFirstOrThrow({
      where: {
        id: requestId,
        officeId: authContext.officeId,
      },
      include: documentRequestInclude,
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'DOCUMENT_REQUEST_STATUS_UPDATED',
      targetType: 'ClientDocumentRequest',
      targetId: requestId,
      metadata: {
        clientId: existing.clientId,
        previousStatus: existing.status,
        newStatus: input.status,
        receivedDocumentId:
          input.status === DocumentRequestStatus.RECEIVED ? linkedDocId : null,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return refreshed;
  });

  return sanitizeDocumentRequest(
    updated as unknown as DocumentRequestWithRelations
  );
}

// ---------- Document Requirement Checklist (No file upload required) ----------

function computeChecklistStats(
  items: Array<{ status: DocumentRequestStatus; dueDate: Date | null }>
) {
  const todayKey = getDateKeyInTimezone(new Date());
  let receivedCount = 0;
  let pendingCount = 0;
  let notApplicableCount = 0;
  let cancelledCount = 0;
  let overdueCount = 0;

  for (const item of items) {
    if (item.status === DocumentRequestStatus.RECEIVED) {
      receivedCount += 1;
    } else if (item.status === DocumentRequestStatus.REQUESTED) {
      pendingCount += 1;
      if (item.dueDate && item.dueDate.toISOString().slice(0, 10) < todayKey) {
        overdueCount += 1;
      }
    } else if (item.status === DocumentRequestStatus.NOT_APPLICABLE) {
      notApplicableCount += 1;
    } else {
      cancelledCount += 1;
    }
  }

  const applicableCount = receivedCount + pendingCount;
  const completionPercent =
    applicableCount === 0
      ? 0
      : Math.round((receivedCount / applicableCount) * 100);

  return {
    totalItems: items.length,
    applicableCount,
    receivedCount,
    pendingCount,
    notApplicableCount,
    cancelledCount,
    overdueCount,
    completionPercent,
  };
}

export function listChecklistTemplates(authContext: AuthContext) {
  assertCanAccessDocuments(authContext);
  return CHECKLIST_TEMPLATES;
}

export async function getChecklistClientsOverview(
  authContext: AuthContext,
  query: ChecklistClientsQuery
) {
  assertCanAccessDocuments(authContext);

  const clientWhere: Prisma.ClientWhereInput = {
    officeId: authContext.officeId,
    status: 'ACTIVE',
  };

  if (query.search) {
    clientWhere.OR = [
      { name: { contains: query.search } },
      { clientCode: { contains: query.search } },
      { mobile: { contains: query.search } },
    ];
  }

  const [clients, allItems] = await Promise.all([
    prisma.client.findMany({
      where: clientWhere,
      select: {
        id: true,
        clientCode: true,
        name: true,
        mobile: true,
        clientType: true,
      },
      orderBy: [{ name: 'asc' }],
    }),
    prisma.clientDocumentRequest.findMany({
      where: { officeId: authContext.officeId },
      select: {
        clientId: true,
        status: true,
        dueDate: true,
        templateType: true,
      },
    }),
  ]);

  const itemsByClient = new Map<
    string,
    Array<{
      status: DocumentRequestStatus;
      dueDate: Date | null;
      templateType: string | null;
    }>
  >();

  for (const item of allItems) {
    const bucket = itemsByClient.get(item.clientId) ?? [];
    bucket.push(item);
    itemsByClient.set(item.clientId, bucket);
  }

  const summaries = clients.map((client) => {
    const items = itemsByClient.get(client.id) ?? [];
    const templates = Array.from(
      new Set(
        items
          .map((i) => i.templateType)
          .filter((t): t is string => Boolean(t))
      )
    );
    return {
      client,
      templates,
      ...computeChecklistStats(items),
    };
  });

  const officeTotals = computeChecklistStats(allItems);

  return {
    officeTotals,
    clients: summaries,
  };
}

export async function getClientChecklist(
  authContext: AuthContext,
  clientId: string
) {
  assertCanAccessDocuments(authContext);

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

  const items = await prisma.clientDocumentRequest.findMany({
    where: {
      officeId: authContext.officeId,
      clientId: client.id,
    },
    include: documentRequestInclude,
    orderBy: [{ createdAt: 'asc' }],
  });

  return {
    client,
    summary: computeChecklistStats(items),
    items: items.map((r) =>
      sanitizeDocumentRequest(r as unknown as DocumentRequestWithRelations)
    ),
  };
}

export async function applyChecklistTemplate(
  authContext: AuthContext,
  input: ApplyChecklistTemplateInput,
  meta: RequestMeta
) {
  assertCanAccessDocuments(authContext);
  await assertSubscriptionAllowsWrite(
    authContext.officeId,
    'applying document checklist template'
  );

  const template = getChecklistTemplate(input.templateType);

  const result = await prisma.$transaction(async (tx) => {
    const client = await tx.client.findFirst({
      where: {
        id: input.clientId,
        officeId: authContext.officeId,
      },
      select: { id: true, name: true },
    });

    if (!client) {
      throw new NotFoundError('Client not found in your office');
    }

    const existing = await tx.clientDocumentRequest.findMany({
      where: {
        officeId: authContext.officeId,
        clientId: client.id,
      },
      select: { documentName: true },
    });

    const existingNames = new Set(
      existing.map((e) => e.documentName.trim().toLowerCase())
    );

    const createdItems = [];
    let skippedCount = 0;

    for (const item of template.items) {
      const normalized = item.documentName.trim().toLowerCase();
      if (existingNames.has(normalized)) {
        skippedCount += 1;
        continue;
      }
      const created = await tx.clientDocumentRequest.create({
        data: {
          officeId: authContext.officeId,
          clientId: client.id,
          documentName: item.documentName,
          category: item.category,
          templateType: template.type,
          description: null,
          dueDate: input.dueDate ?? null,
          status: DocumentRequestStatus.REQUESTED,
          requestedById: authContext.userId,
        },
        include: documentRequestInclude,
      });
      existingNames.add(normalized);
      createdItems.push(created);
    }

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'DOCUMENT_CHECKLIST_TEMPLATE_APPLIED',
      targetType: 'Client',
      targetId: client.id,
      metadata: {
        templateType: template.type,
        addedCount: createdItems.length,
        skippedCount,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { createdItems, skippedCount };
  });

  return {
    templateType: template.type,
    templateLabel: template.label,
    addedCount: result.createdItems.length,
    skippedCount: result.skippedCount,
    items: result.createdItems.map((r) =>
      sanitizeDocumentRequest(r as unknown as DocumentRequestWithRelations)
    ),
  };
}
