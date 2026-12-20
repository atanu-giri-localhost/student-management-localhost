'use client';

import { useMemo, useRef, useState } from 'react';
import { suggestSubjectCode } from '@/components/academics/academics-helpers';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
 * Step 3 — Master subjects management tab.
 *
 * @param {{
 *   subjects: {
 *     data: Array<{ id: string, name: string, code: string }>,
 *     total: number,
 *     totalPages: number,
 *     page: number,
 *     setPage: (page: number) => void,
 *     pageSize: number,
 *     loading: boolean,
 *     errorMsg: string,
 *     reload: () => void,
 *     searchInput: string,
 *     setSearchInput: (value: string) => void,
 *   },
 *   allSubjects?: { data?: Array<{ id: string, name: string, code: string }> },
 *   onOpenDialog?: (dialog: { mode: 'create' | 'edit', item?: { id: string, name: string, code: string } }) => void,
 *   onNextStep?: () => void,
 * }} props
 */
export function SubjectsTab({
  subjects,
  allSubjects,
  onOpenDialog,
  onNextStep,
}) {
  const listData = useMemo(() => subjects?.data || [], [subjects?.data]);
  const allData = useMemo(() => allSubjects?.data || [], [allSubjects?.data]);
  const page = subjects?.page ?? 1;
  const pageSize = subjects?.pageSize ?? 25;
  const total = subjects?.total ?? 0;
  const totalPages = subjects?.totalPages ?? 1;
  const hasAnySubjects = listData.length > 0 || allData.length > 0;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
        <div className="min-w-0">
          <CardTitle>Subjects</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Add the subjects your institute teaches, then attach them to classes in Step 4.
          </CardDescription>
        </div>
        <Button
          onClick={() => onOpenDialog?.({ mode: 'create' })}
          size="sm"
          className="shrink-0"
        >
          + New Subject
        </Button>
      </CardHeader>

      <ListControls
        searchInput={subjects?.searchInput ?? ''}
        onSearchChange={subjects?.setSearchInput}
        searchPlaceholder="Search by subject code or name…"
        page={page}
        totalPages={totalPages}
        total={total}
        pageSize={pageSize}
        onPageChange={subjects?.setPage}
        loading={Boolean(subjects?.loading)}
        showPagination={false}
      />

      <CardContent className="p-0">
        {subjects?.loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={4} />
          </div>
        ) : subjects?.errorMsg ? (
          <div className="p-4">
            <ErrorBanner
              title="Could not load subjects"
              message={subjects.errorMsg}
              onRetry={subjects.reload}
            />
          </div>
        ) : listData.length === 0 ? (
          <div className="p-4">
            <EmptyState
              variant="plain"
              title={subjects?.searchInput ? 'No matching subjects' : 'No subjects yet'}
              description={
                subjects?.searchInput
                  ? 'Try a different search term or create a new subject.'
                  : 'Create your first subject to get started.'
              }
              action={
                <Button size="sm" onClick={() => onOpenDialog?.({ mode: 'create' })}>
                  + Add First Subject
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
                <TableHead>Subject</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listData.map((sub, i) => (
                <TableRow key={sub.id}>
                  <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                    {(page - 1) * pageSize + i + 1}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-fk-muted">{sub.code}</TableCell>
                  <TableCell className="font-medium text-fk-ink">{sub.name}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenDialog?.({ mode: 'edit', item: sub })}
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

      <div className="border-t border-fk-border px-4 py-3 lg:px-5">
        <ListPagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          onPageChange={subjects?.setPage}
          loading={Boolean(subjects?.loading)}
        />
      </div>

      {hasAnySubjects ? (
        <div className="flex flex-col gap-2 border-t border-fk-border bg-fk-canvas/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-5">
          <p className="text-xs text-fk-muted">
            Ready to attach subjects and teachers to your classes?
          </p>
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={() => onNextStep?.()}
            className="shrink-0"
          >
            Next: Assign to Classes
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/**
 * Create / Edit Subject modal dialog with auto-suggested short code and Save & Add Another.
 *
 * @param {{
 *   mode: 'create' | 'edit',
 *   item?: { id: string, name?: string, code?: string },
 *   existingCodes?: string[],
 *   onClose: () => void,
 *   onSaved?: (saved: unknown, meta?: { addAnother?: boolean }) => void,
 * }} props
 */
export function SubjectFormDialog({
  mode,
  item,
  existingCodes = [],
  onClose,
  onSaved,
}) {
  const isEdit = mode === 'edit';
  const [name, setName] = useState(item?.name || '');
  const [code, setCode] = useState(item?.code || '');
  const [codeEdited, setCodeEdited] = useState(isEdit);
  const [sessionCodes, setSessionCodes] = useState([]);
  const [validationError, setValidationError] = useState('');
  const [addedBanner, setAddedBanner] = useState('');
  const nameInputRef = useRef(null);
  const formRef = useRef(null);
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  const combinedCodes = useMemo(
    () => [...(Array.isArray(existingCodes) ? existingCodes : []), ...sessionCodes],
    [existingCodes, sessionCodes]
  );

  function handleNameChange(event) {
    const nextName = event.target.value;
    setName(nextName);
    if (!isEdit && !codeEdited) {
      setCode(suggestSubjectCode(nextName, combinedCodes));
    }
  }

  function handleCodeChange(event) {
    setCode(event.target.value);
    setCodeEdited(true);
  }

  async function performSubmit({ addAnother = false }) {
    const trimmedName = name.trim();
    const normalizedCode = code.trim().toUpperCase();

    if (!trimmedName || !normalizedCode) {
      setValidationError('Subject name and short code are required.');
      return;
    }

    setValidationError('');
    setAddedBanner('');

    try {
      const payload = {
        name: trimmedName,
        code: normalizedCode,
      };
      const url = isEdit ? `/api/v1/subjects/${item.id}` : '/api/v1/subjects';
      const res = await submit(url, payload);

      if (!isEdit && addAnother) {
        const savedCode = res?.data?.code || normalizedCode;
        const savedName = res?.data?.name || trimmedName;
        setSessionCodes((prev) => [...prev, savedCode]);
        onSaved?.(res?.data, { addAnother: true });
        setName('');
        setCode('');
        setCodeEdited(false);
        setAddedBanner(`Added ${savedCode} — ${savedName}. Enter another subject below.`);
        nameInputRef.current?.focus();
        return;
      }

      onSaved?.(res?.data, { addAnother: false });
      onClose?.();
    } catch {
      /* inline error shown by useApiSubmit */
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    await performSubmit({ addAnother: false });
  }

  async function handleSaveAndAddAnother() {
    if (formRef.current?.reportValidity && !formRef.current.reportValidity()) {
      return;
    }
    await performSubmit({ addAnother: true });
  }

  const displayedError = validationError || errorMsg;

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Subject' : 'Create Subject'}
      titleClassName="text-base"
      description="Enter the subject name. A short code is filled automatically and can be adjusted if needed."
    >
      <form ref={formRef} onSubmit={handleSubmit} className="space-y-6">
        {displayedError ? (
          <ErrorBanner
            title={isEdit ? 'Could not update subject' : 'Could not create subject'}
            message={displayedError}
          />
        ) : null}

        {addedBanner ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-fk-green bg-fk-green/10 px-3.5 py-2.5 text-xs font-medium text-fk-green"
          >
            {addedBanner}
          </div>
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Subject details</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sub-name" required>
                Subject Name
              </Label>
              <Input
                ref={nameInputRef}
                id="sub-name"
                value={name}
                onChange={handleNameChange}
                required
                maxLength={120}
                placeholder="Mathematics"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sub-code" required>
                Short Code
              </Label>
              <Input
                id="sub-code"
                value={code}
                onChange={handleCodeChange}
                required
                maxLength={40}
                placeholder="MATH"
              />
              <p className="text-[11px] text-fk-muted">
                Short identifier used on timetables and mark sheets.
              </p>
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {!isEdit ? (
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={handleSaveAndAddAnother}
            >
              {loading ? 'Saving…' : 'Save & Add Another'}
            </Button>
          ) : null}
          <Button type="submit" disabled={loading}>
            {loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Subject'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
