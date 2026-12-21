import { Request, Response } from 'express';
import * as attendanceService from '../services/attendance.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  ListAttendanceQuery,
  MonthlyAttendanceQuery,
  TodayAttendanceQuery,
} from '../validators/attendance.validator';

export async function markAttendanceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const attendance = await attendanceService.markAttendance(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { attendance },
  });
}

export async function updateAttendanceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const attendance = await attendanceService.updateAttendance(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { attendance },
  });
}

export async function listAttendanceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as ListAttendanceQuery | undefined) ?? {
      page: 1,
      limit: 20,
    };
  const result = await attendanceService.listAttendance(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getTodayAttendanceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as TodayAttendanceQuery | undefined) ?? {};
  const result = await attendanceService.getTodayAttendance(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getAttendanceStatsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const stats = await attendanceService.getAttendanceStats(req.auth);
  res.status(200).json({
    success: true,
    data: { stats },
  });
}

export async function getMonthlyAttendanceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as MonthlyAttendanceQuery | undefined) ?? {};
  const result = await attendanceService.getMonthlyAttendanceSummary(
    req.auth,
    query
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getAttendanceByStaffIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const validated = res.locals.validatedQuery as { month?: string } | undefined;
  const month =
    validated?.month ??
    (typeof req.query.month === 'string' ? req.query.month : undefined);
  const result = await attendanceService.getAttendanceByStaffId(
    req.auth,
    String(req.params.staffId),
    month
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}
