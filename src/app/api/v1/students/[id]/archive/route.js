/**
 * Spec-path alias for student archival (`POST /api/v1/students/[id]/archive`).
 *
 * The canonical implementation is `POST /api/v1/students/[id]/lifecycle`
 * (sets `lifecycleStatus` to `ALUMNI`/`LEFT`/`INACTIVE` without deleting history);
 * this route re-exports it so the path documented in the roadmap resolves.
 */
export { POST } from '@/app/api/v1/students/[id]/lifecycle/route';