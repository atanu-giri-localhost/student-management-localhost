import { SessionSeedProvider } from '@/components/auth/session-seed-provider';
import { getServerInitialSession } from '@/lib/auth/server-session';

export const dynamic = 'force-dynamic';

/**
 * Server layout that seeds the authenticated session context for the Teacher portal.
 *
 * @param {{ children: import('react').ReactNode }} props
 */
export default async function TeacherLayout({ children }) {
  const initialSession = await getServerInitialSession();
  return <SessionSeedProvider initialSession={initialSession}>{children}</SessionSeedProvider>;
}
