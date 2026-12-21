import { Request, Response } from 'express';
import * as reminderService from '../services/reminder.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  ListRemindersQuery,
  OverdueRemindersQuery,
  UpcomingRemindersQuery,
} from '../validators/reminder.validator';

export async function listReminderAssigneesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const assignees = await reminderService.listReminderAssignees(req.auth);
  res.status(200).json({
    success: true,
    data: { assignees },
  });
}

export async function createReminderHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const reminder = await reminderService.createReminder(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { reminder },
  });
}

export async function listRemindersHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as ListRemindersQuery | undefined) ?? {
    page: 1,
    limit: 20,
  };
  const result = await reminderService.listReminders(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getReminderByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const reminder = await reminderService.getReminderById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { reminder },
  });
}

export async function updateReminderHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const reminder = await reminderService.updateReminder(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { reminder },
  });
}

export async function updateReminderStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const reminder = await reminderService.updateReminderStatus(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { reminder },
  });
}

export async function getReminderStatsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const stats = await reminderService.getReminderStats(req.auth);
  res.status(200).json({
    success: true,
    data: { stats },
  });
}

export async function getUpcomingRemindersHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | UpcomingRemindersQuery
    | undefined) ?? {
    days: 7,
    limit: 20,
  };
  const reminders = await reminderService.getUpcomingReminders(req.auth, query);
  res.status(200).json({
    success: true,
    data: { reminders },
  });
}

export async function getOverdueRemindersHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | OverdueRemindersQuery
    | undefined) ?? {
    limit: 20,
  };
  const reminders = await reminderService.getOverdueReminders(req.auth, query);
  res.status(200).json({
    success: true,
    data: { reminders },
  });
}

export async function getDerivedDeadlinesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | UpcomingRemindersQuery
    | undefined) ?? {
    days: 14,
    limit: 20,
  };
  const deadlines = await reminderService.getDerivedDeadlines(
    req.auth,
    query.days
  );
  res.status(200).json({
    success: true,
    data: deadlines,
  });
}
