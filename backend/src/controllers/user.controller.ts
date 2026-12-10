import { Request, Response } from 'express';
import * as userService from '../services/user.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import { ListUsersQuery } from '../validators/user.validator';

export async function createUserHandler(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const user = await userService.createOfficeUser(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { user },
  });
}

export async function listUsersHandler(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as ListUsersQuery | undefined) ?? {};
  const users = await userService.listOfficeUsers(req.auth, query);
  res.status(200).json({
    success: true,
    data: { users },
  });
}

export async function updateUserStatusHandler(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const targetUserId = String(req.params.id);
  const user = await userService.updateOfficeUserStatus(
    req.auth,
    targetUserId,
    req.body.isActive,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { user },
  });
}
