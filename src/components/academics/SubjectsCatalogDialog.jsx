'use client';

import { useId, useMemo, useState } from 'react';
import { suggestSubjectCode } from '@/components/academics/academics-helpers';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { CloseIcon, PlusIcon } from '@/components/ui/icons';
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
import { apiFetch } from '@/lib/http/api-client';

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

/**
 * Compact modal to view, add, and rename master subjects in the catalog.
 *
 * @param {{
 *   open?: boolean,
 *   onClose?: () => void,
 *   subjectsList?: Array<{ id: string, name: string, code: string }>,
 *   onSubjectsChanged?: () => void,
 *   showToast?: (toast: { variant?: 'success' | 'error' | 'warning' | 'info', title: string, message?: string }) => void,
 * }} props
 */
export function SubjectsCatalogDialog({
  open = true,
  onClose,
  subjectsList = [],
  onSubjectsChanged,
  showToast,
}) {
  if (!open) {
    return null;
  }

  return (
    <SubjectsCatalogDialogContent
      onClose={onClose}
      subjectsList={subjectsList}
      onSubjectsChanged={onSubjectsChanged}
      showToast={showToast}
    />
  );
}

function SubjectsCatalogDialogContent({
  onClose,
  subjectsList,
  onSubjectsChanged,
  showToast,
}) {
  const newNameId = useId();
  const newCodeId = useId();
  const searchId = useId();

  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newCodeEdited, setNewCodeEdited] = useState(false);
  const [showNewCodeInput, setShowNewCodeInput] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);

  const [search, setSearch] = useState('');

  const [editingId, setEditingId] = useState('');
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [showEditCodeInput, setShowEditCodeInput] = useState(false);
  const [editBusy, setEditBusy] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');

  const existingCodes = useMemo(
    () => subjectsList.map((s) => s?.code).filter(Boolean),
    [subjectsList]
  );

  const derivedNewCode = useMemo(() => {
    if (newCodeEdited) {
      return newCode.trim().toUpperCase();
    }
    return suggestSubjectCode(newName, existingCodes);
  }, [newCodeEdited, newCode, newName, existingCodes]);

  const filteredSubjects = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) {
      return subjectsList;
    }
    return subjectsList.filter(
      (s) =>
        (s?.name || '').toLowerCase().includes(needle) ||
        (s?.code || '').toLowerCase().includes(needle)
    );
  }, [subjectsList, search]);

  function resetCreateForm() {
    setNewName('');
    setNewCode('');
    setNewCodeEdited(false);
    setShowNewCodeInput(false);
    setShowNewForm(false);
  }

  function startEditing(subject) {
    setErrorMsg('');
    setEditingId(subject.id);
    setEditName(subject.name || '');
    setEditCode((subject.code || '').toUpperCase());
    setShowEditCodeInput(false);
  }

  function cancelEditing() {
    setEditingId('');
    setEditName('');
    setEditCode('');
    setShowEditCodeInput(false);
  }

  async function handleCreateSubmit(event) {
    event.preventDefault();
    if (createBusy) return;

    const trimmedName = newName.trim().replace(/\s+/g, ' ');
    const finalCode = derivedNewCode;

    if (!trimmedName) {
      setErrorMsg('Subject name is required.');
      return;
    }
    if (!finalCode) {
      setErrorMsg('Click Edit code to enter a short code using letters or numbers.');
      setShowNewCodeInput(true);
      return;
    }

    setErrorMsg('');
    setCreateBusy(true);

    try {
      const res = await apiFetch('/api/v1/subjects', {
        method: 'POST',
        body: {
          name: trimmedName,
          code: finalCode,
        },
      });
      const created = res?.data;
      onSubjectsChanged?.();
      resetCreateForm();
      showToast?.({
        variant: 'success',
        title: 'Subject added',
        message: `${created?.name || trimmedName} (${created?.code || finalCode}) is ready to use.`,
      });
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to create subject.');
    } finally {
      setCreateBusy(false);
    }
  }

  async function handleSaveEdit(subject) {
    if (editBusy || !subject?.id) return;

    const trimmedName = editName.trim().replace(/\s+/g, ' ');
    const normalizedCode = editCode.trim().toUpperCase();

    if (!trimmedName) {
      setErrorMsg('Subject name is required.');
      return;
    }
    if (!normalizedCode) {
      setErrorMsg('Subject code is required.');
      setShowEditCodeInput(true);
      return;
    }

    const nameChanged = trimmedName !== (subject.name || '').trim();
    const codeChanged = normalizedCode !== (subject.code || '').trim().toUpperCase();

    if (!nameChanged && !codeChanged) {
      cancelEditing();
      return;
    }

    const payload = {};
    if (nameChanged) payload.name = trimmedName;
    if (codeChanged) payload.code = normalizedCode;

    setErrorMsg('');
    setEditBusy(true);

    try {
      const res = await apiFetch(`/api/v1/subjects/${subject.id}`, {
        method: 'PATCH',
        body: payload,
      });
      const updated = res?.data;
      onSubjectsChanged?.();
      cancelEditing();
      showToast?.({
        variant: 'success',
        title: 'Subject updated',
        message: `${updated?.name || trimmedName} (${updated?.code || normalizedCode}) saved.`,
      });
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to update subject.');
    } finally {
      setEditBusy(false);
    }
  }

  function handleEditKeyDown(event, subject) {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleSaveEdit(subject);
    }
  }

  const anyBusy = createBusy || editBusy;

  return (
    <Dialog
      open
      onClose={anyBusy ? undefined : onClose}
      title="Subjects Catalog"
      description="View, add, or rename master subjects shared across all classes."
      className="max-w-2xl"
    >
      <div className="space-y-4">
        {errorMsg ? (
          <ErrorBanner title="Subject action failed" message={errorMsg} />
        ) : null}

        {/* Top bar: count + inline + New Subject toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="default" className="tabular-nums">
              {subjectsList.length} {subjectsList.length === 1 ? 'subject' : 'subjects'}
            </Badge>
            {search.trim() && filteredSubjects.length !== subjectsList.length ? (
              <span className="text-xs text-fk-muted tabular-nums">
                Showing {filteredSubjects.length}
              </span>
            ) : null}
          </div>

          <Button
            type="button"
            size="sm"
            variant={showNewForm ? 'outline' : 'default'}
            disabled={anyBusy}
            aria-expanded={showNewForm}
            className="max-sm:min-h-11"
            onClick={() => {
              setErrorMsg('');
              if (showNewForm) {
                resetCreateForm();
              } else {
                cancelEditing();
                setShowNewForm(true);
              }
            }}
          >
            {showNewForm ? (
              <>
                <CloseIcon className="h-3.5 w-3.5" />
                Cancel
              </>
            ) : (
              <>
                <PlusIcon className="h-3.5 w-3.5" />
                New Subject
              </>
            )}
          </Button>
        </div>

        {/* Inline New Subject form */}
        {showNewForm ? (
          <form
            onSubmit={handleCreateSubmit}
            className="space-y-3 rounded-xl border border-line bg-cream/50 p-3.5"
          >
            <div className="space-y-2">
              <Label htmlFor={newNameId} required>
                Subject Name
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id={newNameId}
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    setErrorMsg('');
                  }}
                  placeholder="e.g. Mathematics"
                  maxLength={120}
                  disabled={createBusy}
                  required
                  className="flex-1"
                />
                <Button
                  type="submit"
                  disabled={createBusy || !newName.trim()}
                  className="shrink-0 max-sm:min-h-11"
                >
                  {createBusy ? 'Adding…' : 'Add Subject'}
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-fk-muted">
                {!showNewCodeInput ? (
                  <button
                    type="button"
                    disabled={createBusy}
                    onClick={() => setShowNewCodeInput(true)}
                    className="font-medium text-navy/80 underline-offset-2 hover:text-navy hover:underline"
                  >
                    Edit code{derivedNewCode ? `: ${derivedNewCode}` : ''}
                  </button>
                ) : (
                  <div className="flex w-full flex-col gap-1.5 pt-1 sm:max-w-xs">
                    <Label htmlFor={newCodeId}>Short Code</Label>
                    <Input
                      id={newCodeId}
                      value={newCodeEdited ? newCode : derivedNewCode}
                      onChange={(e) => {
                        setNewCode(e.target.value.toUpperCase());
                        setNewCodeEdited(true);
                        setErrorMsg('');
                      }}
                      placeholder="MATH"
                      maxLength={40}
                      disabled={createBusy}
                      className="font-mono uppercase sm:h-9"
                    />
                  </div>
                )}
              </div>
            </div>
          </form>
        ) : null}

        {/* Search filter when more than 6 subjects exist */}
        {subjectsList.length > 6 ? (
          <div>
            <Label htmlFor={searchId} className="sr-only">
              Search subjects
            </Label>
            <Input
              id={searchId}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search subjects by name or code…"
              disabled={editBusy}
              className="sm:h-9"
            />
          </div>
        ) : null}

        {/* Subject list */}
        {subjectsList.length === 0 ? (
          <EmptyState
            variant="plain"
            title="No subjects yet"
            description="Add your first subject to make it available across all classes."
            action={
              !showNewForm ? (
                <Button
                  type="button"
                  size="sm"
                  className="max-sm:min-h-11"
                  onClick={() => setShowNewForm(true)}
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  Add First Subject
                </Button>
              ) : null
            }
          />
        ) : filteredSubjects.length === 0 ? (
          <EmptyState
            variant="plain"
            title="No matching subjects"
            description="Try a different name or subject code."
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-sm:min-h-11"
                onClick={() => setSearch('')}
              >
                Clear search
              </Button>
            }
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-hidden rounded-xl border border-line bg-fk-surface sm:block">
              <Table variant="plain">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-14 pl-3 pr-2">Sl No</TableHead>
                    <TableHead>Subject Name</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead className="pr-3 text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredSubjects.map((sub, i) => {
                    const isEditing = editingId === sub.id;

                    return (
                      <TableRow key={sub.id}>
                        <TableCell className="w-14 pl-3 pr-2 text-fk-muted tabular-nums">
                          {i + 1}
                        </TableCell>

                        <TableCell className="whitespace-normal font-medium text-fk-ink">
                          {isEditing ? (
                            <Input
                              aria-label={`Subject name for ${sub.name}`}
                              value={editName}
                              onChange={(e) => {
                                setEditName(e.target.value);
                                setErrorMsg('');
                              }}
                              onKeyDown={(e) => handleEditKeyDown(e, sub)}
                              maxLength={120}
                              disabled={editBusy}
                              className="h-8 text-xs"
                            />
                          ) : (
                            sub.name
                          )}
                        </TableCell>

                        <TableCell>
                          {isEditing ? (
                            showEditCodeInput ? (
                              <Input
                                aria-label={`Short code for ${sub.name}`}
                                value={editCode}
                                onChange={(e) => {
                                  setEditCode(e.target.value.toUpperCase());
                                  setErrorMsg('');
                                }}
                                onKeyDown={(e) => handleEditKeyDown(e, sub)}
                                maxLength={40}
                                disabled={editBusy}
                                className="h-8 w-28 font-mono text-xs uppercase"
                              />
                            ) : (
                              <button
                                type="button"
                                disabled={editBusy}
                                onClick={() => setShowEditCodeInput(true)}
                                className="inline-flex items-center gap-1 rounded-full border border-line bg-cream/70 px-2 py-0.5 font-mono text-[11px] font-medium text-navy hover:border-gold"
                              >
                                <span>{editCode || sub.code}</span>
                                <span className="font-sans text-[10px] text-fk-muted">Edit</span>
                              </button>
                            )
                          ) : (
                            <Badge variant="default" className="font-mono text-[11px]">
                              {sub.code}
                            </Badge>
                          )}
                        </TableCell>

                        <TableCell className="pr-3 text-right">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                disabled={editBusy}
                                onClick={() => handleSaveEdit(sub)}
                              >
                                {editBusy ? 'Saving…' : 'Save'}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={editBusy}
                                onClick={cancelEditing}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={anyBusy}
                              onClick={() => startEditing(sub)}
                            >
                              Edit
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile stacked cream cards */}
            <div className="space-y-2.5 sm:hidden">
              {filteredSubjects.map((sub, i) => {
                const isEditing = editingId === sub.id;

                return (
                  <div
                    key={sub.id}
                    className="sms-cv-row rounded-xl border border-line bg-cream/50 p-3.5"
                  >
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-fk-muted tabular-nums">
                            #{i + 1} · Editing
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor={`edit-mob-name-${sub.id}`} required>
                            Subject Name
                          </Label>
                          <Input
                            id={`edit-mob-name-${sub.id}`}
                            value={editName}
                            onChange={(e) => {
                              setEditName(e.target.value);
                              setErrorMsg('');
                            }}
                            onKeyDown={(e) => handleEditKeyDown(e, sub)}
                            maxLength={120}
                            disabled={editBusy}
                          />
                        </div>
                        <div className="space-y-1.5">
                          {showEditCodeInput ? (
                            <>
                              <Label htmlFor={`edit-mob-code-${sub.id}`}>Short Code</Label>
                              <Input
                                id={`edit-mob-code-${sub.id}`}
                                value={editCode}
                                onChange={(e) => {
                                  setEditCode(e.target.value.toUpperCase());
                                  setErrorMsg('');
                                }}
                                onKeyDown={(e) => handleEditKeyDown(e, sub)}
                                maxLength={40}
                                disabled={editBusy}
                                className="font-mono uppercase"
                              />
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={editBusy}
                              onClick={() => setShowEditCodeInput(true)}
                              className="text-xs font-medium text-navy/80 underline-offset-2 hover:text-navy hover:underline"
                            >
                              Edit code: {editCode || sub.code}
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            disabled={editBusy}
                            className="min-h-11 flex-1"
                            onClick={() => handleSaveEdit(sub)}
                          >
                            {editBusy ? 'Saving…' : 'Save'}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={editBusy}
                            className="min-h-11 flex-1"
                            onClick={cancelEditing}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-medium text-fk-muted tabular-nums">
                              {i + 1}.
                            </span>
                            <span className="truncate text-sm font-semibold text-navy">
                              {sub.name}
                            </span>
                          </div>
                          <div className="mt-1">
                            <Badge variant="default" className="font-mono text-[11px]">
                              {sub.code}
                            </Badge>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={anyBusy}
                          className="min-h-11 shrink-0 px-4"
                          onClick={() => startEditing(sub)}
                        >
                          Edit
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className={FORM_FOOTER}>
          <Button
            type="button"
            variant="outline"
            disabled={anyBusy}
            className="max-sm:min-h-11"
            onClick={onClose}
          >
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
