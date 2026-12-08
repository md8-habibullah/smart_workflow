import bcrypt from 'bcryptjs';
import { reseedDatabase } from '../config/db.js';
import { SUPER_ADMIN } from '../config/demoAccounts.js';
import { removeUploadedFile, UPLOAD_KINDS } from '../middleware/upload.js';
import * as userRepository from '../repositories/userRepository.js';
import { badRequest } from '../utils/errors.js';

/** Replaces everything with fresh demo data. The caller proves who they are with their password. */
export const resetDemoData = async (user, password) => {
  const account = await userRepository.findUserWithPasswordById(user.id);
  if (!(await bcrypt.compare(password, account.password_hash))) {
    throw badRequest('Password is incorrect.', [{ field: 'password', message: 'Password is incorrect.' }]);
  }
  // Only the built-in super admin exists again afterwards; anyone else has to sign in anew.
  const staysSignedIn = user.id === SUPER_ADMIN.id && user.email === SUPER_ADMIN.email;
  // The owner may have chosen a private password: a reset must not bring the default back.
  const files = await reseedDatabase({ keepSessionOf: staysSignedIn ? user.id : null, keepPasswordOf: SUPER_ADMIN });
  files.attachments.forEach((name) => removeUploadedFile(UPLOAD_KINDS.attachments, name));
  files.avatars.forEach((name) => removeUploadedFile(UPLOAD_KINDS.avatars, name));
  console.log(`Demo data reset by ${user.email}`);
  return { staysSignedIn };
};
