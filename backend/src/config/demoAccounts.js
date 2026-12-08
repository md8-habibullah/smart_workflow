import './env.js'; // loads the root .env first

/*
 * Passwords of the built-in accounts: used by the seed, migration 8 and the data reset.
 * frontend/src/lib/demo.js repeats DEMO_PASSWORD for the one-click sign-in.
 */
export const DEMO_PASSWORD = 'password@123';

/** The owner's account: its own password, and not offered on the login page. */
export const SUPER_ADMIN = { id: 1, email: 'superadmin@allocate.habibullah.dev' };

export const superAdminPassword = () => process.env.SUPER_ADMIN_PASSWORD || 'habibullah';
