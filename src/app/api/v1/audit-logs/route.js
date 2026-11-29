/**
 * Spec-path alias for the central audit log search (`GET /api/v1/audit-logs`).
 *
 * The canonical implementation lives at `/api/v1/admin/audit/logs`; this route
 * re-exports it so the path documented in SECURITY_AND_RBAC_SPEC §3.5 resolves.
 * Access remains restricted to `SUPER_ADMIN` (OD-01).
 */
export { GET } from '@/app/api/v1/admin/audit/logs/route';