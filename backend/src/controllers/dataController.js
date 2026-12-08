import { asyncHandler } from '../utils/asyncHandler.js';
import * as dataResetService from '../services/dataResetService.js';
import { resetDataSchema } from '../validators/schemas.js';

export const resetData = asyncHandler(async (req, res) => {
  const { password } = resetDataSchema.parse(req.body);
  const data = await dataResetService.resetDemoData(req.user, password);
  res.status(200).json({ success: true, message: 'All data was reset to fresh demo data.', data });
});
