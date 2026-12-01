# Operations: Backup & Restore Runbook

This runbook defines the backup and restore procedure for the Student Management System
Cloudflare stack (8 × D1 databases + private R2 bucket). It is an operational reference;
it does not change application code or schema.

## Scope

- **D1 (SQLite)**: `DB_IDENTITY`, `DB_STUDENTS`, `DB_ACADEMICS`, `DB_ATTENDANCE`,
  `DB_PERFORMANCE`, `DB_FINANCE`, `DB_TIMETABLE`, `DB_AUDIT`.
- **R2 (private)**: `env.STORAGE` bucket holding uploaded files (metadata in
  `DB_STUDENTS.file_objects`).

## Backup cadence

| Target | Frequency | Retention | Owner |
| --- | --- | --- | --- |
| D1 (all 8) | Daily | 30 days | On-call admin |
| R2 bucket | Weekly | 90 days | On-call admin |
| Pre-migration snapshot | Every production migration | 30 days | Releasing admin |

Backups are stored outside the Cloudflare account (e.g. encrypted object storage) and are
encrypted at rest. Never commit backups or secrets to the repository.

## Prerequisites

- Wrangler authenticated with an account that has D1 read/export and R2 read permissions.
- `CONFIRM_REMOTE_D1_MIGRATE` is **not** required for backup/export operations.
- A destination bucket/prefix with write access for the exported artifacts.

## Backup procedure (D1)

Export each database to SQL from the remote (production) instance:

```bash
for db in sms-d1-identity sms-d1-students sms-d1-academics sms-d1-attendance \
          sms-d1-performance sms-d1-finance sms-d1-timetable sms-d1-audit; do
  npx wrangler d1 export "$db" --remote --output "backups/${db}-$(date +%Y%m%d).sql" || exit 1
done
```

Then upload the `backups/` directory to the off-account destination and verify each file is
non-empty. Record the export timestamp and operator in the operations log.

## Backup procedure (R2)

```bash
npx wrangler r2 object get "<bucket>/<key>" --remote --file "<local-artifact>"
```

For a full bucket copy, use `r2 object` sync tooling or the Cloudflare dashboard export to
mirror the bucket into the off-account destination. R2 objects are immutable content; the D1
`file_objects` metadata is backed up with `DB_STUDENTS` above.

## Restore procedure (D1)

Restoring overwrites data. Confirm the target database and obtain explicit approval before
running against production.

```bash
# Restore a single database from a verified SQL export
npx wrangler d1 execute sms-d1-finance --remote --file "backups/sms-d1-finance-YYYYMMDD.sql"
```

Restore order when rebuilding from empty (respect soft cross-D1 references):

1. `sms-d1-identity`
2. `sms-d1-academics`
3. `sms-d1-students`
4. `sms-d1-attendance`
5. `sms-d1-performance`
6. `sms-d1-finance`
7. `sms-d1-timetable`
8. `sms-d1-audit`

After restoring into isolated staging bindings, verify `PRAGMA quick_check`,
`PRAGMA foreign_key_check`, and row counts against the backup manifest for all eight
databases. Compare posted payment totals and invoice balances, confirm a private
R2 document opens through its authorized file route, and check Worker readiness.
Run `POST /api/v1/admin/audit/reconcile` as Super Admin to reconcile the outboxes.
Include `{"retryFailed":true}` to retry events after resolving a delivery outage.
The Worker also reconciles pending events every five minutes.

## Restore procedure (R2)

Re-upload objects from the off-account copy into the R2 bucket under the same keys recorded
in `DB_STUDENTS.file_objects`. Object keys must match exactly or file links will break.

## Verification checklist

- [ ] All 8 D1 exports exist, are non-empty, and are dated.
- [ ] R2 backup artifact present for the retention window.
- [ ] Off-account copy confirmed (not only in the Cloudflare account).
- [ ] Restore rehearsed in a non-production environment within the last quarter.
- [ ] Secrets excluded from all artifacts.

## Notes

- [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) can restore an individual production-backed D1 to a prior point in time. Coordinate a recovery point across the eight databases and the R2 export. Use SQL exports when rehearsing a restore into separate staging resources.
- Production migrations must be preceded by a fresh D1 export (see `db:migrate:prod` guard
  requiring `CONFIRM_REMOTE_D1_MIGRATE=true`).
- Historical academic and financial records are never cascade-deleted; restores must
  preserve `enrollments`, attendance registers, `exam_marks`, invoices, payments,
  allocations, adjustments, reversals, and receipts.