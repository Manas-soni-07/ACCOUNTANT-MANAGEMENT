import { Request, Response } from 'express';
import * as paymentService from '../services/payment.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  ClientPaymentHistoryQuery,
  ListPaymentsQuery,
  OutstandingClientsQuery,
  PaymentStatsQuery,
  RecentPaymentsQuery,
} from '../validators/payment.validator';

export async function createPaymentHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const payment = await paymentService.createPayment(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { payment },
  });
}

export async function listPaymentsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as ListPaymentsQuery | undefined) ?? {
    page: 1,
    limit: 20,
  };
  const result = await paymentService.listPayments(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getPaymentByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const payment = await paymentService.getPaymentById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { payment },
  });
}

export async function voidPaymentHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const payment = await paymentService.voidPayment(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { payment },
  });
}

export async function getClientPaymentSummaryHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const summary = await paymentService.getClientPaymentSummary(
    req.auth,
    String(req.params.clientId)
  );
  res.status(200).json({
    success: true,
    data: summary,
  });
}

export async function getClientPaymentHistoryHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | ClientPaymentHistoryQuery
    | undefined) ?? {
    page: 1,
    limit: 20,
  };
  const result = await paymentService.getClientPaymentHistory(
    req.auth,
    String(req.params.clientId),
    query
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function updateClientServiceFeeHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const serviceFee = await paymentService.updateClientServiceFee(
    req.auth,
    String(req.params.serviceId),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { serviceFee },
  });
}

export async function getPaymentStatsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as PaymentStatsQuery | undefined) ?? {};
  const stats = await paymentService.getPaymentStats(req.auth, query);
  res.status(200).json({
    success: true,
    data: { stats },
  });
}

export async function getOutstandingClientsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | OutstandingClientsQuery
    | undefined) ?? {
    limit: 20,
  };
  const clients = await paymentService.getOutstandingClients(req.auth, query);
  res.status(200).json({
    success: true,
    data: { clients },
  });
}

export async function getRecentPaymentsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | RecentPaymentsQuery
    | undefined) ?? {
    limit: 10,
  };
  const payments = await paymentService.getRecentPayments(req.auth, query);
  res.status(200).json({
    success: true,
    data: { payments },
  });
}

export async function getPaymentReceiptHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const receipt = await paymentService.getPaymentReceipt(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { receipt },
  });
}
