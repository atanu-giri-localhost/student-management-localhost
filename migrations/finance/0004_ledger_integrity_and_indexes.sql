-- ============================================================================
-- Migration: migrations/finance/0004_ledger_integrity_and_indexes.sql
-- Database:  DB_FINANCE (sms-d1-finance)
-- Purpose:   Enforce net_paise >= paid_paise and net_paise >= 0 on fee_adjustments
--            via SQLite BEFORE triggers, add teacher_payments idempotency_key
--            and reversal field guards, and add composite query/sort indexes.
-- ============================================================================

PRAGMA foreign_keys = ON;

-- ----------------------------------------------------------------------------
-- 1. Fee Adjustment Ledger Integrity Triggers (OD-10: no negative net or overpayment)
-- ----------------------------------------------------------------------------

CREATE TRIGGER IF NOT EXISTS validate_fee_adjustment_insert
BEFORE INSERT ON fee_adjustments
WHEN NEW.status = 'POSTED'
BEGIN
  SELECT RAISE(ABORT, 'ADJUSTMENT_EXCEEDS_INVOICE_TOTAL')
  WHERE (
    (SELECT i.total_amount_paise FROM invoices i WHERE i.id = NEW.invoice_id)
    + COALESCE((
        SELECT SUM(a.amount_paise)
        FROM fee_adjustments a
        WHERE a.invoice_id = NEW.invoice_id AND a.status = 'POSTED'
      ), 0)
    + NEW.amount_paise
  ) < 0;

  SELECT RAISE(ABORT, 'ADJUSTMENT_BELOW_PAID_AMOUNT')
  WHERE (
    (SELECT i.total_amount_paise FROM invoices i WHERE i.id = NEW.invoice_id)
    + COALESCE((
        SELECT SUM(a.amount_paise)
        FROM fee_adjustments a
        WHERE a.invoice_id = NEW.invoice_id AND a.status = 'POSTED'
      ), 0)
    + NEW.amount_paise
  ) < COALESCE((
    SELECT SUM(pa.allocated_amount_paise)
    FROM payment_allocations pa
    INNER JOIN payments p ON p.id = pa.payment_id
    WHERE pa.invoice_id = NEW.invoice_id AND p.status = 'POSTED'
  ), 0);
END;

CREATE TRIGGER IF NOT EXISTS validate_fee_adjustment_update
BEFORE UPDATE ON fee_adjustments
BEGIN
  SELECT RAISE(ABORT, 'ADJUSTMENT_EXCEEDS_INVOICE_TOTAL')
  WHERE (
    (SELECT i.total_amount_paise FROM invoices i WHERE i.id = NEW.invoice_id)
    + COALESCE((
        SELECT SUM(a.amount_paise)
        FROM fee_adjustments a
        WHERE a.invoice_id = NEW.invoice_id
          AND a.status = 'POSTED'
          AND a.id != OLD.id
      ), 0)
    + (CASE WHEN NEW.status = 'POSTED' THEN NEW.amount_paise ELSE 0 END)
  ) < 0;

  SELECT RAISE(ABORT, 'ADJUSTMENT_BELOW_PAID_AMOUNT')
  WHERE (
    (SELECT i.total_amount_paise FROM invoices i WHERE i.id = NEW.invoice_id)
    + COALESCE((
        SELECT SUM(a.amount_paise)
        FROM fee_adjustments a
        WHERE a.invoice_id = NEW.invoice_id
          AND a.status = 'POSTED'
          AND a.id != OLD.id
      ), 0)
    + (CASE WHEN NEW.status = 'POSTED' THEN NEW.amount_paise ELSE 0 END)
  ) < COALESCE((
    SELECT SUM(pa.allocated_amount_paise)
    FROM payment_allocations pa
    INNER JOIN payments p ON p.id = pa.payment_id
    WHERE pa.invoice_id = NEW.invoice_id AND p.status = 'POSTED'
  ), 0);
END;

-- ----------------------------------------------------------------------------
-- 2. Teacher Payments Idempotency Key & Reversal Field Integrity
-- ----------------------------------------------------------------------------

ALTER TABLE teacher_payments ADD COLUMN idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_teacher_payments_idempotency
  ON teacher_payments(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS validate_teacher_payment_reversal_insert
BEFORE INSERT ON teacher_payments
WHEN NEW.status = 'REVERSED'
  AND (
    NEW.reversed_by_user_id IS NULL
    OR NEW.reversed_at IS NULL
    OR NEW.reversal_reason IS NULL
    OR length(trim(NEW.reversal_reason)) = 0
  )
BEGIN
  SELECT RAISE(ABORT, 'TEACHER_PAYMENT_REVERSAL_FIELDS_REQUIRED');
END;

CREATE TRIGGER IF NOT EXISTS validate_teacher_payment_reversal_update
BEFORE UPDATE ON teacher_payments
WHEN NEW.status = 'REVERSED'
  AND (
    NEW.reversed_by_user_id IS NULL
    OR NEW.reversed_at IS NULL
    OR NEW.reversal_reason IS NULL
    OR length(trim(NEW.reversal_reason)) = 0
  )
BEGIN
  SELECT RAISE(ABORT, 'TEACHER_PAYMENT_REVERSAL_FIELDS_REQUIRED');
END;

-- ----------------------------------------------------------------------------
-- 3. Composite & Sort Indexes for Hot Ledger Queries
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_invoices_period_created
  ON invoices(billing_year DESC, billing_month DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_invoices_status_period_created
  ON invoices(status, billing_year DESC, billing_month DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_status_date_created
  ON payments(status, payment_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fee_adjustments_status_created
  ON fee_adjustments(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fee_adjustments_student_status
  ON fee_adjustments(student_id, status);

CREATE INDEX IF NOT EXISTS idx_receipts_status_issued_created
  ON receipts(status, issued_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_teacher_payments_teacher_date_created
  ON teacher_payments(teacher_profile_id, payment_date DESC, created_at DESC);
