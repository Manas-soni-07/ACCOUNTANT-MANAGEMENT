import { Request, Response } from 'express';
import * as staffService from '../services/staff.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  ListStaffQuery,
  ListWorkAssignmentsQuery,
  StaffAttendanceQuery,
} from '../validators/staff.validator';

export async function listStaffHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as ListStaffQuery | undefined) ?? {
    page: 1,
    limit: 20,
  };
  const result = await staffService.listStaff(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function createStaffHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const staff = await staffService.createStaffMember(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { staff },
  });
}

export async function getOwnStaffPortalHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const result = await staffService.getOwnStaffPortalProfile(req.auth);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getStaffByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const result = await staffService.getStaffById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function updateStaffHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const staff = await staffService.updateStaffMember(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { staff },
  });
}

export async function updateStaffStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const staff = await staffService.updateStaffMemberStatus(
    req.auth,
    String(req.params.id),
    Boolean(req.body.isActive),
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { staff },
  });
}

export async function getStaffWorkloadHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const result = await staffService.getStaffWorkload(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function listWorkAssignmentsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as ListWorkAssignmentsQuery | undefined) ?? {
      page: 1,
      limit: 20,
    };
  const result = await staffService.listWorkAssignments(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function createWorkAssignmentHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const assignment = await staffService.createWorkAssignment(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { assignment },
  });
}

export async function reassignWorkAssignmentHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const assignment = await staffService.reassignWorkAssignment(
    req.auth,
    String(req.params.assignmentId),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { assignment },
  });
}

export async function updateWorkAssignmentStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const assignment = await staffService.updateWorkAssignmentStatus(
    req.auth,
    String(req.params.assignmentId),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { assignment },
  });
}

export async function getStaffAssignmentsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as ListWorkAssignmentsQuery | undefined) ?? {
      page: 1,
      limit: 20,
    };
  const result = await staffService.getStaffAssignments(
    req.auth,
    String(req.params.id),
    query
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getStaffAttendanceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as StaffAttendanceQuery | undefined) ?? {
      page: 1,
      limit: 31,
    };
  const result = await staffService.getStaffAttendance(
    req.auth,
    String(req.params.id),
    query
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}
