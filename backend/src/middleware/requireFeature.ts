import { NextFunction, Request, Response } from 'express';
import { FeatureFlags, isFeatureEnabled } from '../config/features';
import { ForbiddenError } from '../utils/errors';

export function requireFeature(flag: keyof FeatureFlags, label?: string) {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    if (!isFeatureEnabled(flag)) {
      throw new ForbiddenError(
        label
          ? `${label} is temporarily disabled in private office mode.`
          : 'This feature is temporarily disabled in private office mode.',
        'FEATURE_DISABLED'
      );
    }
    next();
  };
}
