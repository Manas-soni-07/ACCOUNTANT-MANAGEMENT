import { Router } from 'express';
import { getOwnOfficeHandler } from '../controllers/office.controller';
import { authenticate } from '../middleware/auth';

const router = Router();

router.use(authenticate);

// Derives officeId strictly from authenticated user context
router.get('/me', getOwnOfficeHandler);

export default router;
