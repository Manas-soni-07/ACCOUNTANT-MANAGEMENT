import { NextFunction, Request, Response } from 'express';
import { ZodType } from 'zod';
import { ValidationError } from '../utils/errors';

interface ValidationSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

export function validate(schemas: ValidationSchemas) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const issues: Array<{ location: string; path: string; message: string }> = [];

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            location: 'body',
            path: issue.path.join('.') || 'body',
            message: issue.message,
          });
        }
      } else {
        req.body = result.data;
      }
    }

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            location: 'params',
            path: issue.path.join('.') || 'params',
            message: issue.message,
          });
        }
      } else {
        Object.assign(req.params, result.data);
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            location: 'query',
            path: issue.path.join('.') || 'query',
            message: issue.message,
          });
        }
      } else {
        res.locals.validatedQuery = result.data;
      }
    }

    if (issues.length > 0) {
      throw new ValidationError('Invalid request data', issues);
    }

    next();
  };
}
