import { Router } from 'express';
import adminRoutes from './admin.routes';
import attendanceRoutes from './attendance.routes';
import authRoutes from './auth.routes';
import billingRoutes from './billing.routes';
import clientRoutes from './client.routes';
import documentRoutes from './document.routes';
import gstRoutes from './gst.routes';
import healthRoutes from './health.routes';
import incomeTaxRoutes from './incomeTax.routes';
import officeRoutes from './office.routes';
import paymentRoutes from './payment.routes';
import reminderRoutes from './reminder.routes';
import reportRoutes from './report.routes';
import servicesRoutes from './services.routes';
import staffRoutes from './staff.routes';
import userRoutes from './user.routes';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/office', officeRoutes);
router.use('/clients', clientRoutes);
router.use('/gst', gstRoutes);
router.use('/income-tax', incomeTaxRoutes);
router.use('/services', servicesRoutes);
router.use('/payments', paymentRoutes);
router.use('/documents', documentRoutes);
router.use('/reminders', reminderRoutes);
router.use('/staff', staffRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/reports', reportRoutes);
router.use('/billing', billingRoutes);
router.use('/admin', adminRoutes);

export default router;
