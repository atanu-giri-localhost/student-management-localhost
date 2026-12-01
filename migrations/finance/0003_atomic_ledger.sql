-- Check allocation ceilings in the writing transaction and derive invoice status from
-- committed ledger entries whenever an allocation, adjustment, or reversal changes it.
PRAGMA foreign_keys = ON;

CREATE VIEW invoice_ledger_amounts AS
SELECT i.id,
       MAX(0, i.total_amount_paise + COALESCE((
         SELECT SUM(a.amount_paise) FROM fee_adjustments a
         WHERE a.invoice_id = i.id AND a.status = 'POSTED'
       ), 0)) AS net_paise,
       COALESCE((
         SELECT SUM(pa.allocated_amount_paise)
         FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
         WHERE pa.invoice_id = i.id AND p.status = 'POSTED'
       ), 0) AS paid_paise
FROM invoices i;

CREATE VIEW invoice_ledger_status AS
SELECT id, CASE WHEN paid_paise >= net_paise THEN 'PAID'
                WHEN paid_paise > 0 THEN 'PARTIALLY_PAID'
                ELSE 'UNPAID' END AS status
FROM invoice_ledger_amounts;

CREATE TRIGGER validate_payment_allocation
BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS (
  SELECT 1 FROM payment_allocations
  WHERE payment_id = NEW.payment_id AND invoice_id = NEW.invoice_id
)
BEGIN
  SELECT RAISE(ABORT, 'ALLOCATION_PAYMENT_UNAVAILABLE')
  WHERE NOT EXISTS (
    SELECT 1 FROM payments p JOIN invoices i ON i.id = NEW.invoice_id
    WHERE p.id = NEW.payment_id AND p.status = 'POSTED' AND p.student_id = i.student_id
  );

  SELECT RAISE(ABORT, 'ALLOCATION_EXCEEDS_PAYMENT')
  WHERE NEW.allocated_amount_paise > (
    SELECT p.amount_paid_paise - COALESCE((
      SELECT SUM(allocated_amount_paise) FROM payment_allocations WHERE payment_id = p.id
    ), 0) FROM payments p WHERE p.id = NEW.payment_id
  );

  SELECT RAISE(ABORT, 'ALLOCATION_EXCEEDS_INVOICE')
  WHERE NEW.allocated_amount_paise > (
    SELECT net_paise - paid_paise FROM invoice_ledger_amounts WHERE id = NEW.invoice_id
  );
END;

CREATE TRIGGER update_invoice_after_allocation
AFTER INSERT ON payment_allocations
BEGIN
  UPDATE invoices SET status = (SELECT status FROM invoice_ledger_status WHERE id = NEW.invoice_id)
  WHERE id = NEW.invoice_id;
END;

CREATE TRIGGER update_invoice_after_adjustment
AFTER INSERT ON fee_adjustments
BEGIN
  UPDATE invoices SET status = (SELECT status FROM invoice_ledger_status WHERE id = NEW.invoice_id)
  WHERE id = NEW.invoice_id;
END;

CREATE TRIGGER update_invoice_after_adjustment_status
AFTER UPDATE OF status ON fee_adjustments
WHEN NEW.status <> OLD.status
BEGIN
  UPDATE invoices SET status = (SELECT status FROM invoice_ledger_status WHERE id = NEW.invoice_id)
  WHERE id = NEW.invoice_id;
END;

CREATE TRIGGER update_invoices_after_payment_status
AFTER UPDATE OF status ON payments
WHEN NEW.status <> OLD.status
BEGIN
  UPDATE invoices SET status = (
    SELECT ledger.status FROM invoice_ledger_status ledger WHERE ledger.id = invoices.id
  ) WHERE id IN (SELECT invoice_id FROM payment_allocations WHERE payment_id = NEW.id);
END;
