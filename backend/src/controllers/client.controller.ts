import { Request, Response } from 'express';
import * as clientService from '../services/client.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import { ListClientsQuery } from '../validators/client.validator';

export async function createClientHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const client = await clientService.createClient(
    req.auth,
    req.body,
    getRequestMeta(req)
  );

  res.status(201).json({
    success: true,
    data: { client },
  });
}

export async function listClientsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const query = (res.locals.validatedQuery as ListClientsQuery | undefined) ?? {
    page: 1,
    limit: 20,
  };

  const result = await clientService.listClients(req.auth, query);

  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getClientStatsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const stats = await clientService.getClientStats(req.auth);

  res.status(200).json({
    success: true,
    data: { stats },
  });
}

export async function getClientByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const clientId = String(req.params.id);
  const client = await clientService.getClientById(req.auth, clientId);

  res.status(200).json({
    success: true,
    data: { client },
  });
}

export async function updateClientHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const clientId = String(req.params.id);
  const client = await clientService.updateClient(
    req.auth,
    clientId,
    req.body,
    getRequestMeta(req)
  );

  res.status(200).json({
    success: true,
    data: { client },
  });
}

export async function updateClientStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const clientId = String(req.params.id);
  const client = await clientService.updateClientStatus(
    req.auth,
    clientId,
    req.body.status,
    getRequestMeta(req)
  );

  res.status(200).json({
    success: true,
    data: { client },
  });
}
