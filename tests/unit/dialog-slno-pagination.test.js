import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Dialog } from '@/components/ui/dialog';
import { MAX_TABLE_PAGE_SIZE } from '@/lib/auth/use-paginated-list';

const ROOT = process.cwd();

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function extractFirstTableHeads(source) {
  const matches = [...source.matchAll(/<TableHeader>[\s\S]*?<TableHead[^>]*>\s*([^<]+?)\s*<\/TableHead>/g)];
  return matches.map((m) => m[1].trim());
}

describe('Dialog backdrop/portal fix', () => {
  it('renders Dialog SSR markup with div[role=dialog], aria-labelledby, and scroll containment', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        Dialog,
        { open: true, title: 'Register Teacher', onClose: () => {} },
        React.createElement('p', null, 'Form body')
      )
    );

    expect(html).toContain('<div role="dialog" aria-modal="true" aria-labelledby="');
    expect(html).toContain('overscroll-contain');
    expect(html).toContain('touch-none');
    expect(html).toContain('bg-navy/55');
    expect(html).toContain('max-h-[90dvh]');
    expect(html).toContain('Register Teacher');
  });

  it('portals Dialog into document.body in the browser and uses backwards fill-mode in globals.css', () => {
    const dialogSrc = readProjectFile('src/components/ui/dialog.jsx');
    const cssSrc = readProjectFile('src/app/globals.css');

    expect(dialogSrc).toContain('createPortal');
    expect(dialogSrc).toContain('document.body');
    expect(cssSrc).toMatch(/sms-fade-rise-page[^;]*backwards;/);
    expect(cssSrc).toMatch(/sms-fade-rise-tab[^;]*backwards;/);
    expect(cssSrc).not.toMatch(/sms-fade-rise-page[^;]*both;/);
    expect(cssSrc).not.toMatch(/sms-fade-rise-tab[^;]*both;/);
  });
});

describe('Sl No as column 1 across updated tables', () => {
  const singleTableFiles = [
    'src/components/reports/StudentsReportTab.jsx',
    'src/components/reports/AttendanceReportTab.jsx',
    'src/components/reports/ExaminationsReportTab.jsx',
    'src/components/reports/FeeCollectionReportTab.jsx',
    'src/components/reports/FeeOutstandingReportTab.jsx',
    'src/components/finance/teacher-payments-panel.jsx',
    'src/app/teacher/payments/page.jsx',
    'src/app/admin/admission-queries/page.jsx',
    'src/app/admin/notices/page.jsx',
    'src/components/finance/InvoicesTab.jsx',
  ];

  for (const relPath of singleTableFiles) {
    it(`${relPath} starts desktop table with Sl No`, () => {
      const heads = extractFirstTableHeads(readProjectFile(relPath));
      expect(heads.length).toBeGreaterThanOrEqual(1);
      expect(heads[0]).toBe('Sl No');
    });
  }

  it('PaymentsTab starts all 3 sub-tab desktop tables (Payments, Receipts, Reversals) with Sl No', () => {
    const heads = extractFirstTableHeads(readProjectFile('src/components/finance/PaymentsTab.jsx'));
    expect(heads).toEqual(['Sl No', 'Sl No', 'Sl No']);
  });
});

describe('InvoiceDetailDialog redesign and 25-row pagination cap', () => {
  it('uses responsive tabs, progressbar summary, and lazy R2 Files mount in InvoiceDetailDialog', () => {
    const src = readProjectFile('src/components/finance/InvoiceDetailDialog.jsx');

    expect(src).toContain('max-w-3xl');
    expect(src).toContain('role="progressbar"');
    expect(src).toContain('role="tablist"');
    expect(src).toContain('Items');
    expect(src).toContain('Payments');
    expect(src).toContain('Discounts & Fines');
    expect(src).toContain('Files');
    expect(src).toContain('EntityFilesPanel');
    expect(src).toContain('ownerEntityType="INVOICE"');
    expect(extractFirstTableHeads(src)).toEqual(['Sl No', 'Sl No', 'Sl No']);
  });

  it('exports MAX_TABLE_PAGE_SIZE = 25 and clamps pageSize inside usePaginatedList', () => {
    const hookSrc = readProjectFile('src/lib/auth/use-paginated-list.js');
    const teacherPaymentsSrc = readProjectFile('src/app/teacher/payments/page.jsx');

    expect(MAX_TABLE_PAGE_SIZE).toBe(25);
    expect(hookSrc).toContain('MAX_TABLE_PAGE_SIZE');
    expect(hookSrc).toContain('Math.min(');
    expect(teacherPaymentsSrc).toContain('usePaginatedList');
    expect(teacherPaymentsSrc).toContain('ListPagination');
    expect(teacherPaymentsSrc).not.toContain('pageSize=100');
  });
});
