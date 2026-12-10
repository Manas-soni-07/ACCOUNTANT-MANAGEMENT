import { Router } from 'express';
import authRoutes from './auth.routes';
import healthRoutes from './health.routes';
import officeRoutes from './office.routes';
import userRoutes from './user.routes';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/office', officeRoutes);

export default router;
