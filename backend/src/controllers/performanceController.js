import * as performanceService from '../services/performanceService.js';
import { performanceQuerySchema } from '../validators/schemas.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { forbidden, notFound, parseId } from '../utils/errors.js';

const send = (res, data) => res.status(200).json({ success: true, data });

export const getTeamPerformance = asyncHandler(async (req, res) => {
  send(res, await performanceService.getTeamPerformance(performanceQuerySchema.parse(req.query)));
});

export const getMyPerformance = asyncHandler(async (req, res) => {
  const query = performanceQuerySchema.parse(req.query);
  if (!req.user.employeeId) throw notFound('No employee profile');
  send(res, await performanceService.getEmployeePerformance(req.user.employeeId, query));
});

/** Admins may read anyone; everyone else only themselves. */
export const getEmployeePerformance = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'employee id');
  if (!req.user.isAdmin && req.user.employeeId !== id) throw forbidden('You can only view your own performance.');
  send(res, await performanceService.getEmployeePerformance(id, performanceQuerySchema.parse(req.query)));
});
