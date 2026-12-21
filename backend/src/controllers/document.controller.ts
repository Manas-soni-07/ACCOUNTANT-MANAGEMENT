import { Request, Response } from 'express';
import * as documentService from '../services/document.service';
import { BadRequestError, UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  DownloadDocumentQuery,
  ExpiringDocumentsQuery,
  ListDocumentRequestsQuery,
  ListDocumentsQuery,
} from '../validators/document.validator';

export async function uploadDocumentHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  if (!req.file) {
    throw new BadRequestError('A document file (PDF, JPG, JPEG, or PNG) is required');
  }

  const document = await documentService.uploadDocument(
    req.auth,
    req.body,
    {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      buffer: req.file.buffer,
    },
    getRequestMeta(req)
  );

  res.status(201).json({
    success: true,
    data: { document },
  });
}

export async function listDocumentsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as ListDocumentsQuery | undefined) ?? {
    page: 1,
    limit: 20,
  };
  const result = await documentService.listDocuments(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getClientDocumentsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as Partial<ListDocumentsQuery> | undefined) ??
    {};
  const result = await documentService.getClientDocuments(
    req.auth,
    String(req.params.clientId),
    query
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getDocumentByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const document = await documentService.getDocumentById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { document },
  });
}

export async function downloadDocumentHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | DownloadDocumentQuery
    | undefined) ?? {
    mode: 'download',
  };

  const file = await documentService.downloadDocument(
    req.auth,
    String(req.params.id),
    query.mode,
    getRequestMeta(req)
  );

  const safeHeaderFileName = file.fileName.replace(/["\r\n]/g, '_');
  const disposition = query.mode === 'preview' ? 'inline' : 'attachment';

  res.setHeader('Content-Type', file.mimeType);
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${safeHeaderFileName}"`
  );
  res.setHeader('Content-Length', String(file.buffer.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');

  res.status(200).send(file.buffer);
}

export async function updateDocumentMetadataHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const document = await documentService.updateDocumentMetadata(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { document },
  });
}

export async function archiveDocumentHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const document = await documentService.archiveDocument(
    req.auth,
    String(req.params.id),
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { document },
  });
}

export async function getDocumentStatsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const stats = await documentService.getDocumentStats(req.auth);
  res.status(200).json({
    success: true,
    data: { stats },
  });
}

export async function getExpiringDocumentsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | ExpiringDocumentsQuery
    | undefined) ?? {
    days: 30,
    includeExpired: true,
    limit: 20,
  };
  const documents = await documentService.getExpiringDocuments(req.auth, query);
  res.status(200).json({
    success: true,
    data: { documents },
  });
}

// ---------- Document Requests ----------

export async function createDocumentRequestHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const requestRecord = await documentService.createDocumentRequest(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { request: requestRecord },
  });
}

export async function listDocumentRequestsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | ListDocumentRequestsQuery
    | undefined) ?? {
    page: 1,
    limit: 20,
    overdueOnly: false,
  };
  const result = await documentService.listDocumentRequests(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getDocumentRequestByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const requestRecord = await documentService.getDocumentRequestById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { request: requestRecord },
  });
}

export async function updateDocumentRequestHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const requestRecord = await documentService.updateDocumentRequest(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { request: requestRecord },
  });
}

export async function updateDocumentRequestStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const requestRecord = await documentService.updateDocumentRequestStatus(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { request: requestRecord },
  });
}

// ---------- Document Requirement Checklist ----------

export async function listChecklistTemplatesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const templates = documentService.listChecklistTemplates(req.auth);
  res.status(200).json({
    success: true,
    data: { templates },
  });
}

export async function getChecklistClientsOverviewHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as { search?: string } | undefined) ?? {};
  const result = await documentService.getChecklistClientsOverview(
    req.auth,
    query
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getClientChecklistHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const result = await documentService.getClientChecklist(
    req.auth,
    String(req.params.clientId)
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function applyChecklistTemplateHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const result = await documentService.applyChecklistTemplate(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: result,
  });
}
