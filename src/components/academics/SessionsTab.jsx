'use client';

import { useId, useState } from 'react';
import {
  deriveSessionDatesFromName,
  formatReadableDateRange,
  suggestDefaultSessionName,
} from '@/components/academics/academics-helpers';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import {
  ArrowRightIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
} from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useApiSubmit } from '@/lib/auth/use-api-submit';

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

/**
 * Academic Years management card and table/card list for Step 1 of `/admin/academics`.
 *
 * @param {{
 *   sessions: {
 *     data: Array<{ id: string, name: string, startDate: string, endDate: string, isActive: boolean }>,
 *     loading: boolean,
 *     isRefreshing?: boolean,
 *     errorMsg: string,
 *     reload: () => void,
 *     page: number,
 *     totalPages: number,
 *     total: number,
 *     pageSize: number,
 *     setPage: (page: number) => void,
 *   },
 *   sessionFilters: { isActive?: string },
 *   setSessionFilters: (filters: { isActive: string }) => void,
 *   hasActiveSession?: boolean,
 *   activeSessionName?: string,
 *   activatingId?: string,
 *   onActivateSession: (session: { id: string, name: string, isActive: boolean }) => void,
 *   onOpenDialog: (dialog: { mode: 'create' | 'edit', item?: object }) => void,
 *   onNextStep?: () => void,
 * }} props
 */
export function SessionsTab({
  sessions,
  sessionFilters,
  setSessionFilters,
  hasActiveSession = false,
  activeSessionName = '',
  activatingId = '',
  onActivateSession,
  onOpenDialog,
  onNextStep,
}) {
  const activeSessionInData = sessions.data.find((s) => s.isActive) || null;
  const highlightName = activeSessionInData?.name || activeSessionName || '';
  const highlightDates = activeSessionInData
    ? formatReadableDateRange(activeSessionInData.startDate, activeSessionInData.endDate)
    : '';

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="font-serif text-lg font-semibold text-navy">
            Academic Years
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Only one academic year can be active at a time.
          </CardDescription>
        </div>
        <Button
          onClick={() => onOpenDialog({ mode: 'create' })}
          size="sm"
          className="shrink-0 max-sm:min-h-11"
        >
          + New Academic Year
        </Button>
      </CardHeader>

      <ListControls
        filters={
          <Select
            value={sessionFilters?.isActive ?? ''}
            onChange={(e) => setSessionFilters({ isActive: e.target.value })}
            className="w-full sm:h-9 sm:w-44"
            aria-label="Filter by academic year active state"
          >
            <option value="">All</option>
            <option value="true">Active only</option>
            <option value="false">Inactive only</option>
          </Select>
        }
        page={sessions.page}
        totalPages={sessions.totalPages}
        total={sessions.total}
        pageSize={sessions.pageSize}
        onPageChange={sessions.setPage}
        loading={sessions.loading}
        showPagination={false}
      />

      {highlightName ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line bg-cream/60 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gold/40 bg-gold/15 text-gold-text">
              <CalendarIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-gold-text">
                Current Active Academic Year
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-sm font-semibold text-navy">{highlightName}</span>
                {highlightDates && highlightDates !== '—' ? (
                  <span className="text-xs text-fk-muted">{highlightDates}</span>
                ) : null}
              </div>
            </div>
          </div>
          <Badge variant="success">ACTIVE</Badge>
        </div>
      ) : null}

      <CardContent className="p-0">
        {sessions.loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={3} />
          </div>
        ) : sessions.errorMsg ? (
          <div className="p-4">
            <ErrorBanner
              title="Could not load academic years"
              message={sessions.errorMsg}
              onRetry={sessions.reload}
            />
          </div>
        ) : sessions.data.length === 0 ? (
          <div className="p-4">
            <EmptyState
              variant="plain"
              title="No academic years yet"
              description="Create your current academic year to start setting up classes and admissions."
              action={
                <Button
                  size="sm"
                  className="max-sm:min-h-11"
                  onClick={() => onOpenDialog({ mode: 'create' })}
                >
                  + Create First Academic Year
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <Table variant="plain" refreshing={Boolean(sessions.isRefreshing)}>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-canvas pl-5 pr-2">
                      Sl No
                    </TableHead>
                    <TableHead className="pl-4">Academic Year</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-5 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sessions.data.map((s, i) => (
                    <TableRow key={s.id} className="group">
                      <TableCell className="sticky left-0 z-[1] w-14 border-r border-fk-border/60 bg-fk-surface pl-5 pr-2 text-fk-muted tabular-nums group-hover:bg-fk-tint">
                        {(sessions.page - 1) * sessions.pageSize + i + 1}
                      </TableCell>
                      <TableCell className="pl-4 font-medium text-navy">{s.name}</TableCell>
                      <TableCell className="text-fk-muted">
                        {formatReadableDateRange(s.startDate, s.endDate)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={s.isActive ? 'success' : 'default'}>
                          {s.isActive ? 'ACTIVE' : 'INACTIVE'}
                        </Badge>
                      </TableCell>
                      <TableCell className="pr-5 text-right">
                        <div className="inline-flex items-center gap-2">
                          {!s.isActive ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={activatingId === s.id}
                              onClick={() => onActivateSession(s)}
                            >
                              {activatingId === s.id ? 'Activating…' : 'Activate'}
                            </Button>
                          ) : null}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenDialog({ mode: 'edit', item: s })}
                          >
                            Edit
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-2.5 p-4 md:hidden">
              {sessions.data.map((s) => (
                <div
                  key={s.id}
                  className="sms-cv-row rounded-xl border border-line bg-cream/40 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-navy">{s.name}</p>
                        <Badge variant={s.isActive ? 'success' : 'default'}>
                          {s.isActive ? 'ACTIVE' : 'INACTIVE'}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-fk-muted">
                        {formatReadableDateRange(s.startDate, s.endDate)}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {!s.isActive ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 max-sm:min-h-11"
                        disabled={activatingId === s.id}
                        onClick={() => onActivateSession(s)}
                      >
                        {activatingId === s.id ? 'Activating…' : 'Activate'}
                      </Button>
                    ) : null}
                    <Button
                      variant="outline"
                      size="sm"
                      className={s.isActive ? 'w-full max-sm:min-h-11' : 'max-sm:min-h-11'}
                      onClick={() => onOpenDialog({ mode: 'edit', item: s })}
                    >
                      Edit
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>

      {sessions.data.length > 0 && typeof onNextStep === 'function' ? (
        <div className="flex flex-col gap-2 border-t border-line bg-cream/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="text-xs text-fk-muted">
            {hasActiveSession
              ? 'Active academic year is ready. Continue to add your classes and batches.'
              : 'Activate an academic year above, or continue to set up classes.'}
          </p>
          <Button
            type="button"
            variant={hasActiveSession ? 'default' : 'outline'}
            size="sm"
            onClick={onNextStep}
            className="shrink-0 max-sm:min-h-11"
          >
            Next: Add Classes
            <ArrowRightIcon className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : null}

      <div className="border-t border-line px-4 py-3 sm:px-5">
        <ListPagination
          page={sessions.page}
          totalPages={sessions.totalPages}
          total={sessions.total}
          pageSize={sessions.pageSize}
          onPageChange={sessions.setPage}
          loading={sessions.loading}
        />
      </div>
    </Card>
  );
}

/**
 * Create/Edit modal for an academic year with smart April–March date defaults.
 *
 * @param {{
 *   mode: 'create' | 'edit',
 *   item?: { id: string, name?: string, startDate?: string, endDate?: string, isActive?: boolean },
 *   hasActiveSession?: boolean,
 *   onClose: () => void,
 *   onSaved?: (savedSession: object) => void,
 * }} props
 */
export function SessionFormDialog({ mode, item, hasActiveSession = false, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const defaultName = isEdit ? item?.name || '' : suggestDefaultSessionName();
  const initialDerived = isEdit ? null : deriveSessionDatesFromName(defaultName);

  const [name, setName] = useState(defaultName);
  const [startDate, setStartDate] = useState(
    isEdit ? item?.startDate || '' : initialDerived?.startDate || ''
  );
  const [endDate, setEndDate] = useState(
    isEdit ? item?.endDate || '' : initialDerived?.endDate || ''
  );
  const [isActive, setIsActive] = useState(isEdit ? Boolean(item?.isActive) : !hasActiveSession);
  const [datesCustomized, setDatesCustomized] = useState(isEdit);
  const [manualDatesToggle, setManualDatesToggle] = useState(null);
  const [validationError, setValidationError] = useState('');

  const nameInputId = useId();
  const startInputId = useId();
  const endInputId = useId();
  const datesPanelId = useId();
  const activeCheckboxId = useId();

  const { submit, loading, errorMsg, reset } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  const hasStandardDates = Boolean(deriveSessionDatesFromName(name));
  const showDates = manualDatesToggle !== null ? manualDatesToggle : isEdit || !hasStandardDates;

  function handleNameChange(nextName) {
    setName(nextName);
    setValidationError('');
    if (!isEdit && !datesCustomized) {
      const derived = deriveSessionDatesFromName(nextName);
      if (derived) {
        setStartDate(derived.startDate);
        setEndDate(derived.endDate);
      }
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setValidationError('');
    reset();

    const trimmedName = name.trim();
    if (!trimmedName) {
      setValidationError('Academic year name is required.');
      return;
    }
    if (!startDate || !endDate) {
      setManualDatesToggle(true);
      setValidationError('Please select both start and end dates.');
      return;
    }
    if (endDate < startDate) {
      setManualDatesToggle(true);
      setValidationError('End date must be on or after start date.');
      return;
    }
    if (isEdit && !item?.id) {
      setValidationError('Missing academic year identifier.');
      return;
    }

    try {
      const payload = {
        name: trimmedName,
        startDate,
        endDate,
        isActive,
      };
      const url = isEdit ? `/api/v1/academic-sessions/${item.id}` : '/api/v1/academic-sessions';
      const res = await submit(url, payload);
      onSaved?.(res?.data);
      onClose();
    } catch {
      /* inline error shown via ErrorBanner */
    }
  }

  const combinedError = validationError || errorMsg;

  return (
    <Dialog
      open
      onClose={loading ? undefined : onClose}
      title={isEdit ? 'Edit Academic Year' : 'Create Academic Year'}
      titleClassName="text-base"
      description="Enter the academic year name (e.g. 2026-2027). Dates default automatically to April–March."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {combinedError ? (
          <ErrorBanner
            title={isEdit ? 'Could not update academic year' : 'Could not create academic year'}
            message={combinedError}
          />
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Academic year details</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor={nameInputId} required>
              Academic Year Name
            </Label>
            <Input
              id={nameInputId}
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              required
              placeholder="2026-2027"
            />
          </div>

          <div className="space-y-2 rounded-lg border border-fk-border bg-fk-canvas/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={showDates}
                aria-controls={datesPanelId}
                onClick={() => setManualDatesToggle(!showDates)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-fk-ink hover:text-fk-blue-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-1 max-sm:min-h-11"
              >
                {showDates ? (
                  <ChevronDownIcon className="h-3.5 w-3.5 text-fk-muted" />
                ) : (
                  <ChevronRightIcon className="h-3.5 w-3.5 text-fk-muted" />
                )}
                <span>Customize start &amp; end dates</span>
              </button>
              <span className="text-xs text-fk-muted">
                {formatReadableDateRange(startDate, endDate)}
              </span>
            </div>

            {showDates ? (
              <div id={datesPanelId} className="grid gap-4 pt-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={startInputId} required>
                    Start Date
                  </Label>
                  <Input
                    id={startInputId}
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setDatesCustomized(true);
                      setValidationError('');
                      setStartDate(e.target.value);
                    }}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={endInputId} required>
                    End Date
                  </Label>
                  <Input
                    id={endInputId}
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setDatesCustomized(true);
                      setValidationError('');
                      setEndDate(e.target.value);
                    }}
                    required
                  />
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Activation</h3>
          <div className="space-y-1">
            <label
              htmlFor={activeCheckboxId}
              className="flex items-center gap-2 text-sm font-medium text-fk-ink max-sm:min-h-11"
            >
              <input
                id={activeCheckboxId}
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
              />
              <span>Make this the current active academic year</span>
            </label>
            <p className="pl-6 text-xs text-fk-muted">
              Marking active automatically turns off the previous active year.
            </p>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={loading}
            className="max-sm:min-h-11"
          >
            Cancel
          </Button>
          <Button type="submit" disabled={loading} className="max-sm:min-h-11">
            {loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Academic Year'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
