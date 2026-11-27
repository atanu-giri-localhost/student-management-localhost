'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { formatINR } from '@/lib/money/format';

const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE'];

/**
 * Payment capture modal. Collects an amount (rupees), method, and optional reference,
 * then emits a normalized `{ amountPaise, method, reference }` payload.
 *
 * @param {{
 *   open: boolean,
 *   onClose?: () => void,
 *   onSubmit?: (payload: { amountPaise: number, method: string, reference: string | null }) => void,
 *   studentName?: string,
 *   outstandingPaise?: number,
 *   submitting?: boolean,
 * }} props
 */
export function PaymentModal({ open, onClose, onSubmit, studentName, outstandingPaise, submitting = false }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState(PAYMENT_METHODS[0]);
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');

  function reset() {
    setAmount('');
    setMethod(PAYMENT_METHODS[0]);
    setReference('');
    setError('');
  }

  function handleClose() {
    reset();
    onClose?.();
  }

  function handleSubmit(event) {
    event.preventDefault();
    const rupees = Number.parseFloat(amount);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError('Enter a valid amount greater than zero.');
      return;
    }
    const amountPaise = Math.round(rupees * 100);
    if (outstandingPaise && amountPaise > outstandingPaise) {
      setError(`Amount exceeds the outstanding balance of ${formatINR(outstandingPaise)}.`);
      return;
    }
    setError('');
    onSubmit?.({ amountPaise, method, reference: reference.trim() || null });
    reset();
  }

  return (
    <Dialog open={open} onClose={handleClose} title="Record Payment" description={studentName ? `Payment for ${studentName}` : 'Capture a fee payment.'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p> : null}
        {typeof outstandingPaise === 'number' ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">Outstanding: {formatINR(outstandingPaise)}</p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pay-amount">Amount (₹)</Label>
            <Input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-method">Method</Label>
            <Select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>{m.replace(/_/g, ' ')}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pay-ref">Reference (optional)</Label>
            <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Transaction / cheque number" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={handleClose}>Cancel</Button>
          <Button type="submit" disabled={submitting}>{submitting ? 'Recording…' : 'Record Payment'}</Button>
        </div>
      </form>
    </Dialog>
  );
}