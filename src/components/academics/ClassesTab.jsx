'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { inferGradeLevelFromName, parseSectionList } from '@/components/academics/academics-helpers';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { ArrowRightIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiFetch } from '@/lib/http/api-client';

const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

/**
 * Classes & Batches management card and table for Step 2 of `/admin/academics`.
 *
 * @param {{
 *   classes: {
 *     data: Array<{ id: string, name: string, gradeLevel: number, section?: string | null }>,
 *     loading: boolean,
 *     errorMsg: string,
 *     reload: () => void,
 *     searchInput: string,
 *     setSearchInput: (value: string) => void,
 *     page: number,
 *     totalPages: number,
 *     total: number,
 *     pageSize: number,
 *     setPage: (page: number) => void,
 *   },
 *   classFilters: { gradeLevel?: string },
 *   setClassFilters: (filters: { gradeLevel: string }) => void,
 *   onOpenDialog: (dialog: { mode: 'create' | 'edit', item?: object }) => void,
 *   onOpenSubjectsForClass: (classItem: { id: string, name: string, gradeLevel: number, section?: string | null }) => void,
 *   onNextStep?: () => void,
 * }} props
 */
export function ClassesTab({
  classes,
  classFilters,
  setClassFilters,
  onOpenDialog,
  onOpenSubjectsForClass,
  onNextStep,
}) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="font-serif text-lg font-semibold text-navy">Classes &amp; Batches</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Add classes or batches and link their subjects and teachers.
          </CardDescription>
        </div>
        <Button onClick={() => onOpenDialog({ mode: 'create' })} size="sm" className="shrink-0 max-sm:min-h-[44px]">
          + New Class
        </Button>
      </CardHeader>

      <ListControls
        filters={
          <Input
            type="number"
            min={1}
            max={100}
            value={classFilters?.gradeLevel ?? ''}
            onChange={(e) => setClassFilters({ gradeLevel: e.target.value })}
            placeholder="Grade / order…"
            aria-label="Filter by grade or sort order"
            className="w-full sm:h-9 sm:w-36"
          />
        }
        searchInput={classes.searchInput}
        onSearchChange={classes.setSearchInput}
        searchPlaceholder="Search class, batch, or section…"
        page={classes.page}
        totalPages={classes.totalPages}
        total={classes.total}
        pageSize={classes.pageSize}
        onPageChange={classes.setPage}
        loading={classes.loading}
        showPagination={false}
      />

      <CardContent className="p-0">
        {classes.loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={4} />
          </div>
        ) : classes.errorMsg ? (
          <div className="p-4">
            <ErrorBanner
              title="Could not load classes"
              message={classes.errorMsg}
              onRetry={classes.reload}
            />
          </div>
        ) : classes.data.length === 0 ? (
          <div className="p-4">
            <EmptyState
              variant="plain"
              title="No classes yet"
              description="Add your classes or coaching batches to start connecting subjects and enrolling students."
              action={
                <Button size="sm" className="max-sm:min-h-[44px]" onClick={() => onOpenDialog({ mode: 'create' })}>
                  + Add First Class
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <Table variant="plain">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-5">Sl No</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Grade / Order</TableHead>
                    <TableHead>Section</TableHead>
                    <TableHead className="pr-5 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {classes.data.map((c, i) => (
                    <TableRow key={c.id}>
                      <TableCell className="whitespace-nowrap pl-5 text-fk-muted tabular-nums">
                        {(classes.page - 1) * classes.pageSize + i + 1}
                      </TableCell>
                      <TableCell className="font-medium text-fk-ink">{c.name}</TableCell>
                      <TableCell className="tabular-nums">{c.gradeLevel}</TableCell>
                      <TableCell>{c.section || '—'}</TableCell>
                      <TableCell className="pr-5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenSubjectsForClass(c)}
                          >
                            Subjects &amp; Teachers
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenDialog({ mode: 'edit', item: c })}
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
              {classes.data.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-line bg-cream/40 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy">{c.name}</p>
                      <p className="mt-0.5 text-xs text-fk-muted tabular-nums">
                        Grade {c.gradeLevel}
                        {c.section ? ` · Section ${c.section}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 max-sm:min-h-[44px]"
                      onClick={() => onOpenSubjectsForClass(c)}
                    >
                      Subjects &amp; Teachers
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="max-sm:min-h-[44px]"
                      onClick={() => onOpenDialog({ mode: 'edit', item: c })}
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

      {classes.data.length > 0 && typeof onNextStep === 'function' ? (
        <div className="flex flex-col gap-2 border-t border-line bg-cream/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="text-xs text-fk-muted">
            Classes added. Continue to assign subjects &amp; teachers.
          </p>
          <Button type="button" size="sm" onClick={onNextStep} className="shrink-0 max-sm:min-h-[44px]">
            Next: Subjects &amp; Teachers
            <ArrowRightIcon className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : null}

      <div className="border-t border-line px-4 py-3 sm:px-5">
        <ListPagination
          page={classes.page}
          totalPages={classes.totalPages}
          total={classes.total}
          pageSize={classes.pageSize}
          onPageChange={classes.setPage}
          loading={classes.loading}
        />
      </div>
    </Card>
  );
}

/**
 * Create/Edit modal for classes/batches, supporting auto-grade inference and
 * multi-section creation in create mode.
 *
 * @param {{
 *   mode: 'create' | 'edit',
 *   item?: { id: string, name?: string, gradeLevel?: number, section?: string | null },
 *   onClose: () => void,
 *   onSaved?: (result: object) => void,
 *   onSavedAndAssign?: (firstCreatedClass: object, summary: { createdItems: object[], skippedDuplicates: number }) => void,
 * }} props
 */
export function ClassFormDialog({ mode, item, onClose, onSaved, onSavedAndAssign }) {
  const isEdit = mode === 'edit';

  const [name, setName] = useState(isEdit ? item?.name || '' : '');
  const [gradeLevel, setGradeLevel] = useState(
    isEdit && item?.gradeLevel !== undefined && item?.gradeLevel !== null
      ? String(item.gradeLevel)
      : ''
  );
  const [section, setSection] = useState(isEdit ? item?.section || '' : '');
  const [sectionsText, setSectionsText] = useState('');
  const [gradeEdited, setGradeEdited] = useState(isEdit);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitTarget, setSubmitTarget] = useState('close');
  const formRef = useRef(null);

  const nameInputId = useId();
  const gradeInputId = useId();
  const sectionInputId = useId();

  const parsedSections = useMemo(() => parseSectionList(sectionsText), [sectionsText]);

  function handleNameChange(nextName) {
    setName(nextName);
    setErrorMsg('');
    if (!isEdit && !gradeEdited) {
      setGradeLevel(inferGradeLevelFromName(nextName));
    }
  }

  function handleGradeChange(nextGrade) {
    setGradeEdited(true);
    setGradeLevel(nextGrade);
    setErrorMsg('');
  }

  async function performSubmit(target = 'close') {
    setSubmitTarget(target);
    setErrorMsg('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Class or batch name is required.');
      return;
    }

    const rawGrade = gradeLevel.trim();
    const parsedGrade = Number.parseInt(rawGrade, 10);
    if (!/^\d+$/.test(rawGrade) || Number.isNaN(parsedGrade) || parsedGrade < 1 || parsedGrade > 100) {
      setErrorMsg('Class number / sort order must be a whole number between 1 and 100.');
      return;
    }

    if (isEdit) {
      if (!item?.id) {
        setErrorMsg('Missing class identifier.');
        return;
      }
      setLoading(true);
      try {
        const res = await apiFetch(`/api/v1/classes/${item.id}`, {
          method: 'PATCH',
          body: {
            name: trimmedName,
            gradeLevel: parsedGrade,
            section: section.trim() || null,
          },
        });
        onSaved?.(res?.data);
        onClose();
      } catch (err) {
        setErrorMsg(err?.message || 'Unable to update class.');
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    const sectionsToCreate = parseSectionList(sectionsText);
    const createdItems = [];
    let skippedDuplicates = 0;
    let lastDuplicateError = null;

    try {
      for (const sec of sectionsToCreate) {
        try {
          const res = await apiFetch('/api/v1/classes', {
            method: 'POST',
            body: {
              name: trimmedName,
              gradeLevel: parsedGrade,
              section: sec,
            },
          });
          if (res?.data) {
            createdItems.push(res.data);
          }
        } catch (err) {
          if (err?.status === 409) {
            skippedDuplicates += 1;
            lastDuplicateError = err;
          } else {
            throw err;
          }
        }
      }

      if (createdItems.length === 0) {
        const fallbackDupMessage =
          sectionsToCreate.length > 1
            ? 'All specified sections already exist for this class.'
            : 'This class and section already exist.';
        setErrorMsg(lastDuplicateError?.message || fallbackDupMessage);
        return;
      }

      const summary = { createdItems, skippedDuplicates };
      if (target === 'assign' && typeof onSavedAndAssign === 'function') {
        onSavedAndAssign(createdItems[0], summary);
      } else {
        onSaved?.(summary);
      }
      onClose();
    } catch (err) {
      if (createdItems.length > 0) {
        onSaved?.({ createdItems, skippedDuplicates });
        setErrorMsg(
          `Created ${createdItems.length} ${createdItems.length === 1 ? 'class' : 'classes'}, then stopped: ${
            err?.message || 'Unable to create remaining section.'
          }`
        );
      } else {
        setErrorMsg(err?.message || 'Unable to create class.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    await performSubmit('close');
  }

  async function handleSaveAndAssign() {
    if (formRef.current?.reportValidity && !formRef.current.reportValidity()) {
      return;
    }
    await performSubmit('assign');
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Class or Batch' : 'Create Class or Batch'}
      titleClassName="text-base"
      description={
        isEdit
          ? 'Update class name, sort order, or optional section.'
          : 'Enter a class or batch name and optionally add multiple sections at once.'
      }
    >
      <form ref={formRef} onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? (
          <ErrorBanner
            title={isEdit ? 'Could not update class' : 'Could not create class'}
            message={errorMsg}
          />
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Class details</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>

          <div className="space-y-1.5">
            <Label htmlFor={nameInputId} required>
              Class or Batch Name
            </Label>
            <Input
              id={nameInputId}
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              required
              placeholder="Class 10 or JEE Batch"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={gradeInputId} required>
              Class Number / Sort Order (1–100)
            </Label>
            <Input
              id={gradeInputId}
              type="number"
              min={1}
              max={100}
              value={gradeLevel}
              onChange={(e) => handleGradeChange(e.target.value)}
              required
              placeholder="10"
            />
            <p className="text-xs text-fk-muted">
              Used to sort classes and promote students next year.
            </p>
          </div>

          {isEdit ? (
            <div className="space-y-1.5">
              <Label htmlFor={sectionInputId}>Section (optional)</Label>
              <Input
                id={sectionInputId}
                value={section}
                onChange={(e) => {
                  setSection(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="A"
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor={sectionInputId}>Sections (optional)</Label>
              <Input
                id={sectionInputId}
                value={sectionsText}
                onChange={(e) => {
                  setSectionsText(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="A, B, C (leave blank if none)"
              />
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs text-fk-muted">
                {parsedSections.length === 1 && parsedSections[0] === null ? (
                  <span>Creates 1 class entry without a section.</span>
                ) : (
                  <>
                    <span>
                      Will create {parsedSections.length}{' '}
                      {parsedSections.length === 1 ? 'class' : 'classes'}:
                    </span>
                    {parsedSections.map((sec) => (
                      <Badge key={sec} variant="info">
                        {name.trim() ? `${name.trim()} - ${sec}` : `Section ${sec}`}
                      </Badge>
                    ))}
                  </>
                )}
              </div>
            </div>
          )}
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          {!isEdit && typeof onSavedAndAssign === 'function' ? (
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={handleSaveAndAssign}
            >
              {loading && submitTarget === 'assign' ? 'Saving…' : 'Save & Assign Subjects'}
            </Button>
          ) : null}
          <Button type="submit" disabled={loading}>
            {loading && submitTarget === 'close'
              ? 'Saving…'
              : isEdit
                ? 'Save Changes'
                : 'Create Class'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
