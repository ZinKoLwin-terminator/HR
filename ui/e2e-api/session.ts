/**
 * The signed-in session cookie of the real-system tests. It is kept between runs (sign in once)
 * in a git-ignored folder; delete the folder to sign in again or to drop the session.
 */
export const SESSION_FILE = 'playwright/.auth/real-system.json';
