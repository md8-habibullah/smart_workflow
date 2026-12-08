import express from 'express';
import * as performanceController from '../controllers/performanceController.js';
import { authenticate, requireAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(authenticate);

router.get('/', requireAdmin, performanceController.getTeamPerformance);
router.get('/me', performanceController.getMyPerformance);
router.get('/employees/:id', performanceController.getEmployeePerformance);

export default router;
