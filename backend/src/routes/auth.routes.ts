import { Router } from 'express';
import {
  loginHandler,
  logoutHandler,
  meHandler,
  refreshHandler,
  registerOfficeHandler,
  requestOtpHandler,
  updateMeHandler,
  verifyOtpHandler,
} from '../controllers/auth.controller';
import { authenticate, optionalAuthenticate } from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimit';
import { requireFeature } from '../middleware/requireFeature';
import { validate } from '../middleware/validate';
import {
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerOfficeSchema,
  requestOtpSchema,
  updateOwnProfileSchema,
  verifyOtpSchema,
} from '../validators/auth.validator';

const router = Router();

router.post(
  '/register-office',
  requireFeature('publicOfficeRegistration', 'Public office registration'),
  authRateLimiter,
  validate({ body: registerOfficeSchema }),
  registerOfficeHandler
);

router.post(
  '/login',
  authRateLimiter,
  validate({ body: loginSchema }),
  loginHandler
);

router.post(
  '/otp/request',
  authRateLimiter,
  validate({ body: requestOtpSchema }),
  requestOtpHandler
);

router.post(
  '/otp/verify',
  authRateLimiter,
  validate({ body: verifyOtpSchema }),
  verifyOtpHandler
);

router.post(
  '/refresh',
  authRateLimiter,
  validate({ body: refreshSchema }),
  refreshHandler
);

router.post(
  '/logout',
  optionalAuthenticate,
  validate({ body: logoutSchema }),
  logoutHandler
);

router.get('/me', authenticate, meHandler);
router.patch(
  '/me',
  authenticate,
  validate({ body: updateOwnProfileSchema }),
  updateMeHandler
);

export default router;
