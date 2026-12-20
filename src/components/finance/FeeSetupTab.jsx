'use client';

import { useId, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { FinanceSetupStepper } from '@/components/finance/FinanceSetupStepper';
import {
  formatDateShort,
  formatFinanceLabel,
  lookupClassLabel,
  lookupSessionLabel,
  lookupStudentLabel,
  resolveStudentDisplay,
} from '@/components/finance/finance-helpers';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatINR } from '@/lib/money/format';

const VALID_SETUP_SUB_TABS = new Set(['balances', 'components', 'structures', 'overrides']);

const COMPONENT_CODE_VARIANTS = {
  COACHING: 'primary',
  MESS: 'warning',
  OTHER: 'default',
};

function getLookupEntry(lookup, id) {
  if (!lookup || !id) return undefined;
  return lookup instanceof Map ? lookup.get(id) : lookup[id];
}

/**
 * Fee Rates (`setup`) tab for `/admin/finance`, guided by a 3-step setup stepper
 * (Fee Types, Monthly Class Rates, Custom Student Rates) plus a one-click
 * Check Student Balance lookup alongside it.
 *
 * Uses `<StatStrip variant="plain" />` and `<Table variant="plain" />` to avoid nested cards.
 *
 * @param {{
 *   sessions: { data: Array<{ id: string, name: string, isActive?: boolean }> },
 *   classes: { data: Array<{ id: string, name: string, section?: string | null }> },
 *   students: { data: Array<{ id: string, fullName: string, admissionNumber: string }> },
 *   components: {
 *     data: Array<{ id: string, code: string, name: string, description?: string | null }>,
 *     loading: boolean,
 *     errorMsg: string,
 *     reload: () => void,
 *   },
 *   structures: {
 *     data: Array<{
 *       id: string,
 *       academicSessionId: string,
 *       classId: string,
 *       feeComponentId: string,
 *       componentCode?: string,
 *       componentName?: string,
 *       defaultAmountPaise: number,
 *       effectiveFrom?: string,
 *     }>,
 *     loading: boolean,
 *     errorMsg: string,
 *     reload: () => void,
 *     page: number,
 *     totalPages: number,
 *     total: number,
 *     pageSize: number,
 *     setPage: (page: number) => void,
 *   },
 *   structureFilter: { academicSessionId: string, classId: string },
 *   setStructureFilter: import('react').Dispatch<import('react').SetStateAction<{ academicSessionId: string, classId: string }>>,
 *   overrides: {
 *     data: Array<{
 *       id: string,
 *       studentId?: string | null,
 *       enrollmentId: string,
 *       feeComponentId: string,
 *       componentCode?: string,
 *       componentName?: string,
 *       customAmountPaise: number,
 *       reason?: string | null,
 *       effectiveFrom?: string,
 *     }>,
 *     loading: boolean,
 *     errorMsg: string,
 *     reload: () => void,
 *     page: number,
 *     totalPages: number,
 *     total: number,
 *     pageSize: number,
 *     setPage: (page: number) => void,
 *   },
 *   overrideFilter: { enrollmentId: string },
 *   setOverrideFilter: (next: { enrollmentId: string }) => void,
 *   overrideFilterStudentId: string,
 *   overrideFilterEnrollments: Array<{
 *     id: string,
 *     academicSessionId: string,
 *     classId: string,
 *     enrollmentStatus: string,
 *   }>,
 *   onOverrideFilterStudentChange: (studentId: string) => void,
 *   balanceSearch: string,
 *   balanceSessionId?: string,
 *   onBalanceSessionChange?: (academicSessionId: string) => void,
 *   studentChoices: Array<{ id: string, fullName: string, admissionNumber: string }>,
 *   balanceStudentId: string,
 *   balanceSummary: {
 *     totalBilledPaise: number,
 *     totalAdjustmentsPaise: number,
 *     netPayablePaise: number,
 *     totalPaidPaise: number,
 *     outstandingPaise: number,
 *     unallocatedCreditPaise?: number,
 *   } | null,
 *   balanceLoading: boolean,
 *   balanceError: string,
 *   onSearchBalanceStudents: (query: string, academicSessionId?: string) => void,
 *   onSelectBalanceStudent: (studentId: string) => void,
 *   onRecordPayment: (ctx: { studentId: string, studentName: string, outstandingPaise: number }) => void,
 *   onGenerateInvoice?: (ctx: { studentId: string, studentName: string, academicSessionId?: string }) => void,
 *   onOpenComponentDialog: (dialog: { mode: 'create' | 'edit', component?: object }) => void,
 *   onOpenStructureDialog: (dialog: { mode: 'create' | 'edit', structure?: object }) => void,
 *   onOpenOverrideDialog: (dialog: { mode: 'create' | 'edit', override?: object }) => void,
 *   studentMap: Map<string, object> | Record<string, object>,
 *   sessionMap: Map<string, object> | Record<string, object>,
 *   classMap: Map<string, object> | Record<string, object>,
 *   enrollmentMap: Map<string, object> | Record<string, object>,
 *   defaultSubTab?: 'balances' | 'components' | 'structures' | 'overrides',
 * }} props
 */
export function FeeSetupTab({
  sessions,
  classes,
  students,
  components,
  structures,
  structureFilter,
  setStructureFilter,
  overrides,
  overrideFilter,
  setOverrideFilter,
  overrideFilterStudentId,
  overrideFilterEnrollments = [],
  onOverrideFilterStudentChange,
  balanceSearch,
  balanceSessionId,
  onBalanceSessionChange,
  studentChoices = [],
  balanceStudentId,
  balanceSummary,
  balanceLoading,
  balanceError,
  onSearchBalanceStudents,
  onSelectBalanceStudent,
  onRecordPayment,
  onGenerateInvoice,
  onOpenComponentDialog,
  onOpenStructureDialog,
  onOpenOverrideDialog,
  studentMap,
  sessionMap,
  classMap,
  enrollmentMap,
  defaultSubTab,
}) {
  const [selectedSubTab, setSelectedSubTab] = useState(() =>
    VALID_SETUP_SUB_TABS.has(defaultSubTab) ? defaultSubTab : null
  );
  const [localBalanceSessionId, setLocalBalanceSessionId] = useState('');

  const componentsCount = Array.isArray(components?.data) ? components.data.length : 0;
  const structuresCount =
    typeof structures?.total === 'number'
      ? structures.total
      : Array.isArray(structures?.data)
        ? structures.data.length
        : 0;
  const overridesCount =
    typeof overrides?.total === 'number'
      ? overrides.total
      : Array.isArray(overrides?.data)
        ? overrides.data.length
        : 0;
  const awaitingInitialDefault =
    selectedSubTab === null &&
    Boolean(components?.loading) &&
    componentsCount === 0 &&
    !components?.errorMsg;
  const smartDefaultSubTab = componentsCount > 0 ? 'structures' : 'components';
  const activeSubTab = selectedSubTab ?? (awaitingInitialDefault ? null : smartDefaultSubTab);
  const loadingSummary = Boolean(components?.loading || structures?.loading || overrides?.loading);

  const balanceSessionFieldId = useId();
  const balanceSearchFieldId = useId();
  const balanceStudentFieldId = useId();

  const resolvedBalanceSessionId =
    balanceSessionId !== undefined ? balanceSessionId : localBalanceSessionId;

  const structureActiveFilterCount =
    (structureFilter?.academicSessionId ? 1 : 0) + (structureFilter?.classId ? 1 : 0);
  const overrideActiveFilterCount =
    (overrideFilterStudentId ? 1 : 0) + (overrideFilter?.enrollmentId ? 1 : 0);

  const selectedStudentLabel = useMemo(
    () => lookupStudentLabel(studentMap, balanceStudentId),
    [studentMap, balanceStudentId]
  );

  const hasBalanceControls = Boolean(
    balanceSearch || resolvedBalanceSessionId || balanceStudentId
  );

  function handleBalanceSessionSelect(nextSessionId) {
    if (typeof onBalanceSessionChange === 'function') {
      onBalanceSessionChange(nextSessionId);
    } else {
      setLocalBalanceSessionId(nextSessionId);
      onSearchBalanceStudents?.(balanceSearch, nextSessionId);
    }
  }

  function handleClearBalanceLookup() {
    if (typeof onBalanceSessionChange === 'function') {
      onBalanceSessionChange('');
    } else {
      setLocalBalanceSessionId('');
    }
    onSearchBalanceStudents?.('', '');
    onSelectBalanceStudent?.('');
  }

  function handleClearStructureFilters() {
    setStructureFilter({ academicSessionId: '', classId: '' });
  }

  function handleClearOverrideFilters() {
    onOverrideFilterStudentChange?.('');
    setOverrideFilter({ enrollmentId: '' });
  }

  return (
    <div className="space-y-4">
      <FinanceSetupStepper
        activeSubTab={activeSubTab}
        onSelectSubTab={setSelectedSubTab}
        componentsCount={componentsCount}
        structuresCount={structuresCount}
        overridesCount={overridesCount}
        loadingSummary={loadingSummary}
      />

      {activeSubTab === null ? (
        <Card>
          <CardContent className="p-4">
            <LoadingSkeleton rows={4} />
          </CardContent>
        </Card>
      ) : null}

      {activeSubTab === 'balances' ? (
        <div
          id="setup-panel-balances"
          role="region"
          aria-labelledby="setup-subtab-balances"
        >
          <Card>
            <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="min-w-0">
                <CardTitle>Check Student Balance</CardTitle>
                <CardDescription className="text-xs sm:text-sm">
                  Check total billed, discounts or fines, amount due, paid, and balance left for any student.
                </CardDescription>
              </div>
              {hasBalanceControls ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleClearBalanceLookup}
                  className="shrink-0 self-start text-fk-muted hover:text-fk-ink sm:self-auto"
                >
                  Clear
                </Button>
              ) : null}
            </CardHeader>

            <CardContent className="space-y-4 px-3.5 py-3 sm:px-5 sm:py-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor={balanceSessionFieldId}>Academic Session</Label>
                  <Select
                    id={balanceSessionFieldId}
                    value={resolvedBalanceSessionId}
                    onChange={(e) => handleBalanceSessionSelect(e.target.value)}
                    className="h-9 w-full"
                  >
                    <option value="">All sessions</option>
                    {sessions.data.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.isActive ? ' (Active)' : ''}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={balanceSearchFieldId}>Search Student</Label>
                  <Input
                    id={balanceSearchFieldId}
                    type="search"
                    value={balanceSearch}
                    onChange={(e) =>
                      onSearchBalanceStudents?.(e.target.value, resolvedBalanceSessionId)
                    }
                    placeholder="Name or admission #…"
                    className="h-9 w-full border-fk-blue/30 bg-fk-tint"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={balanceStudentFieldId}>Select Student</Label>
                  <Select
                    id={balanceStudentFieldId}
                    value={balanceStudentId}
                    onChange={(e) => onSelectBalanceStudent?.(e.target.value)}
                    className="h-9 w-full"
                  >
                    <option value="">Choose a student…</option>
                    {studentChoices.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.fullName} ({st.admissionNumber})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {balanceLoading ? (
                <LoadingSkeleton rows={2} />
              ) : balanceError ? (
                <ErrorBanner
                  title="Could not load student balance"
                  message={balanceError}
                  onRetry={balanceStudentId ? () => onSelectBalanceStudent?.(balanceStudentId) : undefined}
                />
              ) : balanceSummary ? (
                <div className="space-y-3">
                  <StatStrip
                    variant="plain"
                    items={[
                      {
                        label: 'Total Billed',
                        value: formatINR(balanceSummary.totalBilledPaise),
                        color: 'ink',
                      },
                      {
                        label: 'Discounts / Fines',
                        value: formatINR(balanceSummary.totalAdjustmentsPaise),
                        color: 'orange',
                      },
                      {
                        label: 'Amount Due',
                        value: formatINR(balanceSummary.netPayablePaise),
                        color: 'blue',
                      },
                      {
                        label: 'Total Paid',
                        value: formatINR(balanceSummary.totalPaidPaise),
                        color: 'green',
                      },
                      {
                        label: 'Balance Left',
                        value: formatINR(balanceSummary.outstandingPaise),
                        color: 'danger',
                      },
                    ]}
                  />
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-0.5 text-xs text-fk-muted">
                      {selectedStudentLabel !== '—' ? (
                        <p>
                          Showing balance for{' '}
                          <span className="font-medium text-fk-ink">{selectedStudentLabel}</span>
                        </p>
                      ) : null}
                      {balanceSummary.unallocatedCreditPaise > 0 ? (
                        <p className="tabular-nums">
                          Unallocated credit:{' '}
                          <span className="font-medium text-fk-green">
                            {formatINR(balanceSummary.unallocatedCreditPaise)}
                          </span>
                        </p>
                      ) : null}
                      {resolvedBalanceSessionId ? (
                        <p>Ledger totals reflect the student&apos;s cumulative balance across all sessions.</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {typeof onGenerateInvoice === 'function' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            onGenerateInvoice({
                              studentId: balanceStudentId,
                              studentName: selectedStudentLabel,
                              academicSessionId: resolvedBalanceSessionId || undefined,
                            })
                          }
                        >
                          Make Monthly Bill
                        </Button>
                      ) : null}
                      {balanceSummary.outstandingPaise > 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            onRecordPayment?.({
                              studentId: balanceStudentId,
                              studentName: selectedStudentLabel,
                              outstandingPaise: balanceSummary.outstandingPaise,
                            })
                          }
                        >
                          Collect Fee
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : (
                <EmptyState
                  variant="plain"
                  title="No student selected"
                  description="Search by name or admission number, optionally narrow by academic session, and select a student to inspect their fee ledger."
                />
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeSubTab === 'components' ? (
        <div
          id="setup-panel-components"
          role="region"
          aria-labelledby="setup-subtab-components"
        >
          <Card>
            <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="min-w-0">
                <CardTitle>Fee Types</CardTitle>
                <CardDescription className="text-xs sm:text-sm">
                  Standard fee heads such as Coaching, Mess, or Other.
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                className="shrink-0"
                onClick={() => onOpenComponentDialog?.({ mode: 'create' })}
              >
                + Add Fee Type
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {components.loading ? (
                <div className="p-4">
                  <LoadingSkeleton rows={3} />
                </div>
              ) : components.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner
                    title="Could not load fee types"
                    message={components.errorMsg}
                    onRetry={components.reload}
                  />
                </div>
              ) : components.data.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="No fee types yet"
                    description="Create Coaching, Mess, or Other fee types before setting monthly class rates."
                    action={
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onOpenComponentDialog?.({ mode: 'create' })}
                      >
                        + Add Fee Type
                      </Button>
                    }
                  />
                </div>
              ) : (
                <Table variant="plain">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Sl No</TableHead>
                      <TableHead>Code</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {components.data.map((c, i) => (
                      <TableRow key={c.id}>
                        <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                          {i + 1}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge variant={COMPONENT_CODE_VARIANTS[c.code] || 'default'}>
                            {formatFinanceLabel(c.code)}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-medium text-fk-ink">{c.name}</TableCell>
                        <TableCell className="text-fk-muted">{c.description || '—'}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              onOpenComponentDialog?.({ mode: 'edit', component: c })
                            }
                          >
                            Edit
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeSubTab === 'structures' ? (
        <div
          id="setup-panel-structures"
          role="region"
          aria-labelledby="setup-subtab-structures"
        >
          <Card>
            <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="min-w-0">
                <CardTitle>Monthly Class Rates</CardTitle>
                <CardDescription className="text-xs sm:text-sm">
                  Default monthly fee rates per academic year and class.
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                className="shrink-0"
                onClick={() => onOpenStructureDialog?.({ mode: 'create' })}
              >
                + Add Class Rate
              </Button>
            </CardHeader>

            <ListControls
              filters={
                <>
                  <Select
                    value={structureFilter.academicSessionId}
                    onChange={(e) =>
                      setStructureFilter((prev) => ({
                        ...prev,
                        academicSessionId: e.target.value,
                      }))
                    }
                    className="h-9 w-full sm:w-44"
                    aria-label="Filter structures by academic session"
                  >
                    <option value="">All sessions</option>
                    {sessions.data.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.isActive ? ' (Active)' : ''}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={structureFilter.classId}
                    onChange={(e) =>
                      setStructureFilter((prev) => ({ ...prev, classId: e.target.value }))
                    }
                    className="h-9 w-full sm:w-44"
                    aria-label="Filter structures by class"
                  >
                    <option value="">All classes</option>
                    {classes.data.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.section ? ` - ${c.section}` : ''}
                      </option>
                    ))}
                  </Select>
                </>
              }
              activeFilterCount={structureActiveFilterCount}
              onClearFilters={handleClearStructureFilters}
              showPagination={false}
            />

            <CardContent className="p-0">
              {structures.loading ? (
                <div className="p-4">
                  <LoadingSkeleton rows={3} />
                </div>
              ) : structures.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner
                    title="Could not load fee structures"
                    message={structures.errorMsg}
                    onRetry={structures.reload}
                  />
                </div>
              ) : structures.data.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="No monthly class rates yet"
                    description="Set default monthly fee rates for an academic year and class."
                    action={
                      structureActiveFilterCount > 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={handleClearStructureFilters}
                        >
                          Clear Filters
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => onOpenStructureDialog?.({ mode: 'create' })}
                        >
                          + Add Class Rate
                        </Button>
                      )
                    }
                  />
                </div>
              ) : (
                <Table variant="plain">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Sl No</TableHead>
                      <TableHead>Session</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Fee Type</TableHead>
                      <TableHead className="text-right tabular-nums">Default Amount</TableHead>
                      <TableHead>Effective From</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {structures.data.map((fs, i) => (
                      <TableRow key={fs.id}>
                        <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                          {(structures.page - 1) * structures.pageSize + i + 1}
                        </TableCell>
                        <TableCell>{lookupSessionLabel(sessionMap, fs.academicSessionId)}</TableCell>
                        <TableCell className="text-fk-ink">
                          {lookupClassLabel(classMap, fs.classId)}
                        </TableCell>
                        <TableCell>
                          <span className="font-medium text-fk-ink">
                            {fs.componentName || '—'}
                          </span>
                          {fs.componentCode ? (
                            <span className="ml-1.5 text-xs text-fk-muted">
                              ({formatFinanceLabel(fs.componentCode)})
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right font-semibold text-fk-ink tabular-nums">
                          {formatINR(fs.defaultAmountPaise)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                          {formatDateShort(fs.effectiveFrom)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              onOpenStructureDialog?.({ mode: 'edit', structure: fs })
                            }
                          >
                            Edit
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>

            <div className="border-t border-fk-border px-3.5 py-3 sm:px-5">
              <ListPagination
                page={structures.page}
                totalPages={structures.totalPages}
                total={structures.total}
                pageSize={structures.pageSize}
                onPageChange={structures.setPage}
                loading={structures.loading}
              />
            </div>
          </Card>
        </div>
      ) : null}

      {activeSubTab === 'overrides' ? (
        <div
          id="setup-panel-overrides"
          role="region"
          aria-labelledby="setup-subtab-overrides"
        >
          <Card>
            <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="min-w-0">
                <CardTitle>Custom Student Rates</CardTitle>
                <CardDescription className="text-xs sm:text-sm">
                  Per-student custom monthly fees that replace class default rates (concessions or exemptions).
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                className="shrink-0"
                onClick={() => onOpenOverrideDialog?.({ mode: 'create' })}
              >
                + Add Custom Rate
              </Button>
            </CardHeader>

            <ListControls
              filters={
                <>
                  <Select
                    value={overrideFilterStudentId}
                    onChange={(e) => onOverrideFilterStudentChange?.(e.target.value)}
                    className="h-9 w-full sm:w-52"
                    aria-label="Filter overrides by student"
                  >
                    <option value="">All students</option>
                    {students.data.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.fullName} ({st.admissionNumber})
                      </option>
                    ))}
                  </Select>
                  {overrideFilterEnrollments.length > 0 ? (
                    <Select
                      value={overrideFilter.enrollmentId}
                      onChange={(e) => setOverrideFilter({ enrollmentId: e.target.value })}
                      className="h-9 w-full sm:w-56"
                      aria-label="Filter overrides by enrollment"
                    >
                      <option value="">All enrollments</option>
                      {overrideFilterEnrollments.map((enr) => (
                        <option key={enr.id} value={enr.id}>
                          {lookupSessionLabel(sessionMap, enr.academicSessionId)} ·{' '}
                          {lookupClassLabel(classMap, enr.classId)} (
                          {formatFinanceLabel(enr.enrollmentStatus)})
                        </option>
                      ))}
                    </Select>
                  ) : null}
                </>
              }
              activeFilterCount={overrideActiveFilterCount}
              onClearFilters={handleClearOverrideFilters}
              showPagination={false}
            />

            <CardContent className="p-0">
              {overrides.loading ? (
                <div className="p-4">
                  <LoadingSkeleton rows={3} />
                </div>
              ) : overrides.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner
                    title="Could not load student fee overrides"
                    message={overrides.errorMsg}
                    onRetry={overrides.reload}
                  />
                </div>
              ) : overrides.data.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="No custom student rates yet"
                    description="Student-specific fee concessions and exemptions appear here."
                    action={
                      overrideActiveFilterCount > 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={handleClearOverrideFilters}
                        >
                          Clear Filters
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => onOpenOverrideDialog?.({ mode: 'create' })}
                        >
                          + Add Custom Rate
                        </Button>
                      )
                    }
                  />
                </div>
              ) : (
                <Table variant="plain">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Sl No</TableHead>
                      <TableHead>Student / Enrollment</TableHead>
                      <TableHead>Fee Type</TableHead>
                      <TableHead className="text-right tabular-nums">Custom Amount</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>Effective From</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overrides.data.map((ov, i) => {
                      const enr = getLookupEntry(enrollmentMap, ov.enrollmentId);
                      const studentId = ov.studentId || enr?.studentId;
                      const studentText = resolveStudentDisplay(ov, studentMap, studentId);
                      const hydratedSession =
                        typeof ov.sessionName === 'string' ? ov.sessionName.trim() : '';
                      const hydratedClass =
                        typeof ov.className === 'string' ? ov.className.trim() : '';
                      const sessionText =
                        hydratedSession ||
                        (enr?.academicSessionId
                          ? lookupSessionLabel(sessionMap, enr.academicSessionId)
                          : '—');
                      const classText =
                        hydratedClass ||
                        (enr?.classId ? lookupClassLabel(classMap, enr.classId) : '—');
                      const enrollmentMetaParts = [
                        sessionText !== '—' ? sessionText : null,
                        classText !== '—' ? classText : null,
                      ].filter(Boolean);

                      return (
                        <TableRow key={ov.id}>
                          <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                            {(overrides.page - 1) * overrides.pageSize + i + 1}
                          </TableCell>
                          <TableCell>
                            {studentText !== '—' || enrollmentMetaParts.length > 0 ? (
                              <div>
                                <div className="font-medium text-fk-ink">{studentText}</div>
                                {enrollmentMetaParts.length > 0 ? (
                                  <div className="text-xs text-fk-muted">
                                    {enrollmentMetaParts.join(' · ')}
                                  </div>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-fk-muted">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <span className="font-medium text-fk-ink">
                              {ov.componentName || '—'}
                            </span>
                            {ov.componentCode ? (
                              <span className="ml-1.5 text-xs text-fk-muted">
                                ({formatFinanceLabel(ov.componentCode)})
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right font-semibold text-fk-ink tabular-nums">
                            {formatINR(ov.customAmountPaise)}
                          </TableCell>
                          <TableCell className="text-fk-muted">{ov.reason || '—'}</TableCell>
                          <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                            {formatDateShort(ov.effectiveFrom)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                onOpenOverrideDialog?.({ mode: 'edit', override: ov })
                              }
                            >
                              Edit
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>

            <div className="border-t border-fk-border px-3.5 py-3 sm:px-5">
              <ListPagination
                page={overrides.page}
                totalPages={overrides.totalPages}
                total={overrides.total}
                pageSize={overrides.pageSize}
                onPageChange={overrides.setPage}
                loading={overrides.loading}
              />
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
