-- ============================================================================
-- Migration: migrations/finance/0002_teacher_payments.sql
-- Database:  DB_FINANCE (sms-d1-finance)
-- Purpose:   Dedicated teacher payout/remuneration ledger (`teacher_payments`)
--            with integer paise amounts, sequential voucher numbers, and
--            soft-reversal tracking (POSTED / REVERSED).
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS teacher_payments (
  id TEXT PRIMARY KEY,
  voucher_number TEXT NOT NULL UNIQUE,
  teacher_profile_id TEXT NOT NULL,
  academic_session_id TEXT,
  billing_month INTEGER NOT NULL CHECK (billing_month BETWEEN 1 AND 12),
  billing_year INTEGER NOT NULL CHECK (billing_year >= 2000 AND billing_year <= 2100),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  payment_date TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (
    payment_method IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE')
  ),
  reference_number TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
  recorded_by_user_id TEXT NOT NULL,
  reversed_by_user_id TEXT,
  reversed_at TEXT,
  reversal_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_teacher_payments_teacher_period
  ON teacher_payments(teacher_profile_id, billing_year, billing_month);

CREATE INDEX IF NOT EXISTS idx_teacher_payments_status_date
  ON teacher_payments(status, payment_date);
