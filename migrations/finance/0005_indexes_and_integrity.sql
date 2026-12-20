-- ============================================================================
-- Migration: migrations/finance/0005_indexes_and_integrity.sql
-- Database:  DB_FINANCE (sms-d1-finance)
-- Purpose:   Add missing composite sort/lookup indexes for finance queries and
--            add non-destructive SQLite integrity triggers for receipts,
--            full-only payment reversals, and fee adjustments (no table
--            recreation so existing foreign keys remain untouched).
-- ============================================================================

PRAGMA foreign_keys = ON;

-- ----------------------------------------------------------------------------
-- 1. Missing Sort & Lookup Indexes
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_invoices_student_period_desc
  ON invoices (student_id, billing_year DESC, billing_month DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_invoices_period_type_student
  ON invoices (billing_year, billing_month, invoice_type, student_id);

CREATE INDEX IF NOT EXISTS idx_payments_date_created_desc
  ON payments (payment_date DESC, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_payments_student_date_desc
  ON payments (student_id, payment_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fee_adjustments_created_desc
  ON fee_adjustments (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_reversals_created_desc
  ON payment_reversals (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_receipts_issued_created_desc
  ON receipts (issued_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_teacher_payments_date_created_desc
  ON teacher_payments (payment_date DESC, created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Receipt Voided Timestamp Integrity Triggers
-- ----------------------------------------------------------------------------

CREATE TRIGGER IF NOT EXISTS validate_receipt_voided_insert
BEFORE INSERT ON receipts
WHEN NEW.status = 'VOIDED' AND NEW.voided_at IS NULL
BEGIN
  SELECT RAISE(ABORT, 'RECEIPT_VOIDED_AT_REQUIRED');
END;

CREATE TRIGGER IF NOT EXISTS validate_receipt_voided_update
BEFORE UPDATE ON receipts
WHEN NEW.status = 'VOIDED' AND NEW.voided_at IS NULL
BEGIN
  SELECT RAISE(ABORT, 'RECEIPT_VOIDED_AT_REQUIRED');
END;

-- ----------------------------------------------------------------------------
-- 3. Full-Only Payment Reversal Amount Integrity Trigger
-- ----------------------------------------------------------------------------

CREATE TRIGGER IF NOT EXISTS validate_payment_reversal_amount
BEFORE INSERT ON payment_reversals
WHEN NEW.reversed_amount_paise != (
  SELECT p.amount_paid_paise FROM payments p WHERE p.id = NEW.payment_id
)
BEGIN
  SELECT RAISE(ABORT, 'PAYMENT_REVERSAL_AMOUNT_MISMATCH');
END;

-- ----------------------------------------------------------------------------
-- 4. Fee Adjustment Ownership & Immutability Triggers
-- ----------------------------------------------------------------------------

CREATE TRIGGER IF NOT EXISTS validate_fee_adjustment_student_match
BEFORE INSERT ON fee_adjustments
WHEN NEW.student_id != (SELECT i.student_id FROM invoices i WHERE i.id = NEW.invoice_id)
  OR NEW.enrollment_id != (SELECT i.enrollment_id FROM invoices i WHERE i.id = NEW.invoice_id)
BEGIN
  SELECT RAISE(ABORT, 'ADJUSTMENT_INVOICE_MISMATCH');
END;

CREATE TRIGGER IF NOT EXISTS validate_fee_adjustment_immutable_fields
BEFORE UPDATE ON fee_adjustments
WHEN (OLD.status = 'VOIDED' AND NEW.status != 'VOIDED')
  OR NEW.amount_paise != OLD.amount_paise
  OR NEW.invoice_id != OLD.invoice_id
  OR NEW.student_id != OLD.student_id
  OR NEW.enrollment_id != OLD.enrollment_id
BEGIN
  SELECT RAISE(ABORT, 'ADJUSTMENT_IMMUTABLE_FIELD_CHANGED');
END;
