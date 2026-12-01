import { requireAuth } from '@/lib/auth/session';
import { createRequestId, jsonOk } from '@/lib/http/response';

/**
 * Return the authenticated user session context (`GET /api/v1/auth/session`).
 *
 * @param {Request} request
 */
export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) {
    // Treat "not signed in" as a successful empty result so client session
    // probes do not surface noisy 401 network errors. Real failures (e.g. DB
    // unavailable) still return their original status.
    if (auth.response?.status === 401) {
      return jsonOk(null, { requestId });
    }
    return auth.response;
  }

  const { session } = auth;
  const profiles = session.profiles ?? {};
  const fullName =
    session.activeRole === 'TEACHER'
      ? profiles.teacherFullName ?? null
      : session.activeRole === 'PARENT'
        ? profiles.parentFullName ?? null
        : session.activeRole === 'STUDENT'
          ? profiles.studentFullName ?? null
          : profiles.teacherFullName ?? profiles.parentFullName ?? profiles.studentFullName ?? null;

  return jsonOk(
    {
      user: {
        id: session.userId,
        phoneNormalized: session.phoneNormalized,
        fullName,
        email: session.email,
        isActive: session.isActive,
      },
      activeRole: session.activeRole,
      assignedRoles: session.assignedRoles,
      roles: session.roles,
      profiles: session.profiles,
      session: {
        id: session.sessionId,
        expiresAt: session.expiresAt,
      },
    },
    { requestId }
  );
}
