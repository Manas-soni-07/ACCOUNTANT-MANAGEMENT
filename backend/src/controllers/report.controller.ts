import { Request, Response } from 'express';
import * as reportService from '../services/report.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  ActivityReportQuery,
  AttendanceReportQuery,
  ClientReportQuery,
  DocumentsReportQuery,
  GSTReportQuery,
  ITRReportQuery,
  OutstandingReportQuery,
  OverviewReportQuery,
  PaymentsReportQuery,
  RemindersReportQuery,
  ReportType,
  ServicesReportQuery,
  StaffWorkloadReportQuery,
} from '../validators/report.validator';

async function respondReport<T>(
  req: Request,
  res: Response,
  reportType: ReportType,
  format: 'json' | 'csv' | undefined,
  data: T
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  if (format === 'csv') {
    const exported = await reportService.generateReportCsv(
      req.auth,
      reportType,
      data
    );
    await reportService.logReportExportAudit(
      req.auth,
      reportType,
      exported.rowCount,
      getRequestMeta(req)
    );

    const safeFile = exported.filename.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(exported.csv);
    return;
  }

  res.status(200).json({
    success: true,
    data: { report: data },
  });
}

function withCsvOverride<T extends { format?: 'json' | 'csv' }>(
  res: Response,
  query: T
): T {
  if (res.locals.forceCsvExport) {
    return { ...query, format: 'csv' };
  }
  return query;
}

export async function getOverviewReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as OverviewReportQuery | undefined) ?? {
      format: 'json',
    }
  );
  const data = await reportService.getOverviewReport(req.auth, query);
  await respondReport(req, res, 'overview', query.format, data);
}

export async function getClientsReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as ClientReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
    }
  );
  const data = await reportService.getClientsReport(req.auth, query);
  await respondReport(req, res, 'clients', query.format, data);
}

export async function getGSTReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as GSTReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
    }
  );
  const data = await reportService.getGSTReport(req.auth, query);
  await respondReport(req, res, 'gst', query.format, data);
}

export async function getIncomeTaxReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as ITRReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
    }
  );
  const data = await reportService.getIncomeTaxReport(req.auth, query);
  await respondReport(req, res, 'income-tax', query.format, data);
}

export async function getServicesReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as ServicesReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
    }
  );
  const data = await reportService.getServicesReport(req.auth, query);
  await respondReport(req, res, 'services', query.format, data);
}

export async function getPaymentsReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as PaymentsReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
    }
  );
  const data = await reportService.getPaymentsReport(req.auth, query);
  await respondReport(req, res, 'payments', query.format, data);
}

export async function getOutstandingReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as OutstandingReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
      onlyWithOutstanding: true,
    }
  );
  const data = await reportService.getOutstandingReport(req.auth, query);
  await respondReport(req, res, 'outstanding', query.format, data);
}

export async function getDocumentsReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as DocumentsReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
      expiringDays: 30,
    }
  );
  const data = await reportService.getDocumentsReport(req.auth, query);
  await respondReport(req, res, 'documents', query.format, data);
}

export async function getRemindersReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as RemindersReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
      upcomingDays: 7,
    }
  );
  const data = await reportService.getRemindersReport(req.auth, query);
  await respondReport(req, res, 'reminders', query.format, data);
}

export async function getStaffWorkloadReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as StaffWorkloadReportQuery | undefined) ?? {
      format: 'json',
      includeInactive: false,
    }
  );
  const data = await reportService.getStaffWorkloadReport(req.auth, query);
  await respondReport(req, res, 'staff-workload', query.format, data);
}

export async function getAttendanceReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as AttendanceReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
    }
  );
  const data = await reportService.getAttendanceReport(req.auth, query);
  await respondReport(req, res, 'attendance', query.format, data);
}

export async function getActivityReportHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const query = withCsvOverride(
    res,
    (res.locals.validatedQuery as ActivityReportQuery | undefined) ?? {
      format: 'json',
      page: 1,
      limit: 20,
    }
  );
  const data = await reportService.getActivityReport(req.auth, query);
  await respondReport(req, res, 'activity', query.format, data);
}
