import { resetDatabase } from './db.js';
import { env, IS_REMOTE_DB } from './env.js';
import { DEMO_PASSWORD } from './demoAccounts.js';

const CONFIRM_FLAG = '--yes-erase-remote';

/**
 * Wipes the database and re-creates the schema with fresh demo data.
 * Usage: npm run db:reset   (alias: npm run seed)
 */
export const seedDatabase = async () => {
  if (IS_REMOTE_DB && !process.argv.includes(CONFIRM_FLAG)) {
    console.error(`Refusing to erase the remote database ${env.TURSO_DATABASE_URL}.`);
    console.error(`Everything in it would be permanently deleted. To do that anyway:\n  npm run db:reset -- ${CONFIRM_FLAG}`);
    process.exitCode = 1;
    return;
  }
  await resetDatabase();
  console.log("Database reset: schema created and demo data seeded with today's dates.");
  console.log(`Passwords: super admin has its own (SUPER_ADMIN_PASSWORD); every other account uses ${DEMO_PASSWORD}.`);
};

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('src/config/seed.js')) {
  await seedDatabase();
}
