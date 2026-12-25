'use client';

import { useId, useMemo, useRef, useState } from 'react';
import {
  COMMON_SUBJECT_PRESETS,
  inferGradeLevelFromName,
  parseSectionList,
  suggestSubjectCode,
} from '@/components/academics/academics-helpers';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { ArrowRightIcon, CheckIcon } from '@/components/ui/icons';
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
import { apiFetch } from '@/lib/http/api-client';
import { cn } from '@/lib/utils';

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function formatClassOptionLabel(cls) {
  if (!cls?.name) return 'Unnamed class';
  return cls.section ? `${cls.name} - ${cls.section}` : cls.name;
}

/**
 * Normalize class-teacher lookup values into display name strings.
 *
 * @param {unknown} raw
 * @returns {string[]}
 */
function normalizeClassTeachers(raw) {
  if (!raw) return [];
  const entries = Array.isArray(raw) ? raw : [raw];
  const names = [];
  const seen = new Set();

  for (const entry of entries) {
    const label =
      typeof entry === 'string'
        ? entry.trim()
        : (entry?.teacherName || entry?.name || entry?.fullName || '').trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(label);
  }

  return names;
}

/**
 * Classes & Batches management card and table/card list for Step 2 of `/admin/academics`.
 *
 * Accepts optional `selectedSessionId`, `allClasses`, `subjectsList`, and `onSubjectsChanged`
 * for caller compatibility; `ClassFormDialog` receives those props directly where mounted.
 *
 * @param {{
 *   classes: {
 *     data: Array<{ id: string, name: string, gradeLevel: number, section?: string | null }>,
 *     loading: boolean,
 *     isRefreshing?: boolean,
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
 *   selectedSessionId?: string,
 *   allClasses?: Array<{ id: string, name: string, gradeLevel: number, section?: string | null }>,
 *   subjectsList?: Array<{ id: string, name: string, code: string }>,
 *   classTeachersByClassId?: Map<string, Array<string | { teacherName?: string, name?: string }> | string> | null,
 *   classSubjectCountByClassId?: Map<string, number> | null,
 *   onSubjectsChanged?: () => void,
 *   onOpenDialog: (dialog: { mode: 'create' | 'edit', item?: object }) => void,
 *   onOpenSubjectsForClass: (classItem: { id: string, name: string, gradeLevel: number, section?: string | null }) => void,
 *   onNextStep?: () => void,
 * }} props
 */
export function ClassesTab({
  classes,
  classFilters,
  setClassFilters,
  classTeachersByClassId = null,
  classSubjectCountByClassId = null,
  onOpenDialog,
  onOpenSubjectsForClass,
  onNextStep,
}) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="font-serif text-lg font-semibold text-navy">
            Classes &amp; Batches
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Add classes or batches and link their subjects and teachers.
          </CardDescription>
        </div>
        <Button
          onClick={() => onOpenDialog({ mode: 'create' })}
          size="sm"
          className="shrink-0 max-sm:min-h-11"
        >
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
                <Button
                  size="sm"
                  className="max-sm:min-h-11"
                  onClick={() => onOpenDialog({ mode: 'create' })}
                >
                  + Add First Class
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <Table variant="plain" refreshing={Boolean(classes.isRefreshing)}>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-canvas pl-5 pr-2">
                      Sl No
                    </TableHead>
                    <TableHead className="pl-4">Class</TableHead>
                    <TableHead>Order</TableHead>
                    <TableHead>Subjects</TableHead>
                    <TableHead>Class Teacher</TableHead>
                    <TableHead className="pr-5 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {classes.data.map((c, i) => {
                    const subjectCountRaw = classSubjectCountByClassId?.get(c.id);
                    const hasSubjectCount =
                      typeof subjectCountRaw === 'number' && Number.isFinite(subjectCountRaw);
                    const teacherNames = normalizeClassTeachers(
                      classTeachersByClassId?.get(c.id)
                    );

                    return (
                      <TableRow key={c.id} className="group">
                        <TableCell className="sticky left-0 z-[1] w-14 border-r border-fk-border/60 bg-fk-surface pl-5 pr-2 text-fk-muted tabular-nums group-hover:bg-fk-tint">
                          {(classes.page - 1) * classes.pageSize + i + 1}
                        </TableCell>
                        <TableCell className="pl-4 font-medium text-navy">
                          <div className="inline-flex flex-wrap items-center gap-1.5">
                            <span>{c.name}</span>
                            {c.section ? (
                              <Badge variant="default" className="px-1.5 py-0 text-[11px]">
                                {c.section}
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-fk-muted tabular-nums">
                          {c.gradeLevel}
                        </TableCell>
                        <TableCell>
                          {hasSubjectCount ? (
                            <Badge
                              variant={subjectCountRaw > 0 ? 'info' : 'default'}
                              className="tabular-nums"
                            >
                              {subjectCountRaw}
                            </Badge>
                          ) : (
                            <span className="text-fk-muted">—</span>
                          )}
                        </TableCell>
                        <TableCell className="max-w-xs whitespace-normal">
                          {teacherNames.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1">
                              {teacherNames.map((teacherName) => (
                                <Badge key={teacherName} variant="warning">
                                  {teacherName}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-fk-muted">Not assigned</span>
                          )}
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onOpenSubjectsForClass(c)}
                            >
                              Manage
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
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-2.5 p-4 md:hidden">
              {classes.data.map((c) => {
                const subjectCountRaw = classSubjectCountByClassId?.get(c.id);
                const hasSubjectCount =
                  typeof subjectCountRaw === 'number' && Number.isFinite(subjectCountRaw);
                const teacherNames = normalizeClassTeachers(classTeachersByClassId?.get(c.id));

                return (
                  <div
                    key={c.id}
                    className="sms-cv-row rounded-xl border border-line bg-cream/40 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-semibold text-navy">{c.name}</p>
                          {c.section ? (
                            <Badge variant="default" className="px-1.5 py-0 text-[11px]">
                              {c.section}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-fk-muted tabular-nums">
                          Order {c.gradeLevel}
                          {hasSubjectCount
                            ? ` · ${subjectCountRaw} ${subjectCountRaw === 1 ? 'subject' : 'subjects'}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {teacherNames.length > 0 ? (
                        teacherNames.map((teacherName) => (
                          <Badge key={teacherName} variant="warning">
                            {teacherName}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs text-fk-muted">Class teacher: Not assigned</span>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-11 flex-1"
                        onClick={() => onOpenSubjectsForClass(c)}
                      >
                        Manage
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-11"
                        onClick={() => onOpenDialog({ mode: 'edit', item: c })}
                      >
                        Edit
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </CardContent>

      {classes.data.length > 0 && typeof onNextStep === 'function' ? (
        <div className="flex flex-col gap-2 border-t border-line bg-cream/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="text-xs text-fk-muted">
            Classes added. Continue to assign subjects &amp; teachers.
          </p>
          <Button
            type="button"
            size="sm"
            onClick={onNextStep}
            className="shrink-0 max-sm:min-h-11"
          >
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
 * Resolve starter subject IDs for newly created classes in create mode.
 *
 * @param {{
 *   starterMode: 'skip' | 'presets' | 'copy',
 *   selectedSessionId: string,
 *   selectedPresetNames: string[],
 *   copySourceClassId: string,
 *   subjectsList: Array<{ id: string, name: string, code: string }>,
 *   onSubjectsChanged?: () => void,
 * }} options
 * @returns {Promise<{ subjectIds: string[], errors: string[] }>}
 */
async function resolveStarterSubjectIds({
  starterMode,
  selectedSessionId,
  selectedPresetNames,
  copySourceClassId,
  subjectsList,
  onSubjectsChanged,
}) {
  const errors = [];

  if (starterMode === 'copy') {
    if (!copySourceClassId) {
      return { subjectIds: [], errors };
    }
    const copyRes = await apiFetch(
      `/api/v1/classes/${encodeURIComponent(copySourceClassId)}/subjects?academicSessionId=${encodeURIComponent(
        selectedSessionId
      )}`,
      { cache: 'no-store' }
    );
    const items = Array.isArray(copyRes?.data) ? copyRes.data : [];
    const uniqueIds = Array.from(
      new Set(items.map((item) => item?.subjectId).filter((id) => typeof id === 'string' && id))
    );
    return { subjectIds: uniqueIds, errors };
  }

  if (starterMode !== 'presets' || selectedPresetNames.length === 0) {
    return { subjectIds: [], errors };
  }

  const existingByName = new Map();
  const takenCodes = new Set();
  for (const subj of subjectsList) {
    if (subj?.name && subj?.id) {
      existingByName.set(subj.name.trim().toLowerCase(), subj.id);
    }
    if (typeof subj?.code === 'string' && subj.code.trim()) {
      takenCodes.add(subj.code.trim().toUpperCase());
    }
  }

  const resolvedIds = new Set();
  const presetsToCreate = [];

  for (const presetName of selectedPresetNames) {
    const existingId = existingByName.get(presetName.trim().toLowerCase());
    if (existingId) {
      resolvedIds.add(existingId);
    } else {
      const code = suggestSubjectCode(presetName, takenCodes);
      if (code) {
        takenCodes.add(code.toUpperCase());
      }
      presetsToCreate.push({ name: presetName, code });
    }
  }

  if (presetsToCreate.length === 0) {
    return { subjectIds: Array.from(resolvedIds), errors };
  }

  const createResults = await Promise.allSettled(
    presetsToCreate.map((preset) =>
      apiFetch('/api/v1/subjects', {
        method: 'POST',
        body: { name: preset.name, code: preset.code },
      })
    )
  );

  let createdAnySubject = false;
  const conflictedPresets = [];

  createResults.forEach((result, index) => {
    const preset = presetsToCreate[index];
    if (result.status === 'fulfilled') {
      createdAnySubject = true;
      if (result.value?.data?.id) {
        resolvedIds.add(result.value.data.id);
      }
      return;
    }
    const err = result.reason;
    if (err?.status === 409) {
      conflictedPresets.push(preset);
    } else {
      errors.push(`${preset.name}: ${err?.message || 'Unable to create subject.'}`);
    }
  });

  if (conflictedPresets.length > 0) {
    try {
      const refreshRes = await apiFetch('/api/v1/subjects?pageSize=100', { cache: 'no-store' });
      const refreshedList = Array.isArray(refreshRes?.data) ? refreshRes.data : [];
      const byName = new Map();
      const byCode = new Map();
      for (const subj of refreshedList) {
        if (subj?.name && subj?.id) {
          byName.set(subj.name.trim().toLowerCase(), subj.id);
        }
        if (subj?.code && subj?.id) {
          byCode.set(subj.code.trim().toUpperCase(), subj.id);
        }
      }
      for (const preset of conflictedPresets) {
        const recoveredId =
          byName.get(preset.name.trim().toLowerCase()) ||
          byCode.get(preset.code.trim().toUpperCase());
        if (recoveredId) {
          resolvedIds.add(recoveredId);
        }
      }
    } catch (err) {
      errors.push(err?.message || 'Unable to reload existing subjects after conflict.');
    }
  }

  if (createdAnySubject || conflictedPresets.length > 0) {
    onSubjectsChanged?.();
  }

  return { subjectIds: Array.from(resolvedIds), errors };
}

/**
 * Create/Edit modal for classes/batches, featuring smart auto-grade inference,
 * multi-section batch creation, and optional 1-step starter subject setup.
 *
 * @param {{
 *   mode: 'create' | 'edit',
 *   item?: { id: string, name?: string, gradeLevel?: number, section?: string | null },
 *   selectedSessionId?: string,
 *   existingClasses?: Array<{ id: string, name: string, gradeLevel?: number, section?: string | null }>,
 *   subjectsList?: Array<{ id: string, name: string, code: string }>,
 *   onSubjectsChanged?: () => void,
 *   onClose: () => void,
 *   onSaved?: (result: object) => void,
 *   onSavedAndAssign?: (
 *     firstCreatedClass: object,
 *     summary: { createdItems: object[], skippedDuplicates: number, starterSubjectsCount: number }
 *   ) => void,
 * }} props
 */
export function ClassFormDialog({
  mode,
  item,
  selectedSessionId = '',
  existingClasses = [],
  subjectsList = [],
  onSubjectsChanged,
  onClose,
  onSaved,
  onSavedAndAssign,
}) {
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
  const [orderExpanded, setOrderExpanded] = useState(isEdit);
  const [starterMode, setStarterMode] = useState('skip');
  const [selectedPresetNames, setSelectedPresetNames] = useState([]);
  const [copySourceClassId, setCopySourceClassId] = useState(existingClasses[0]?.id || '');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitTarget, setSubmitTarget] = useState('close');
  const formRef = useRef(null);

  const nameInputId = useId();
  const gradeInputId = useId();
  const sectionInputId = useId();
  const copySourceInputId = useId();

  const parsedSections = useMemo(() => parseSectionList(sectionsText), [sectionsText]);

  const rawGrade = gradeLevel.trim();
  const parsedGradePreview = Number.parseInt(rawGrade, 10);
  const hasValidOrder =
    /^\d+$/.test(rawGrade) &&
    !Number.isNaN(parsedGradePreview) &&
    parsedGradePreview >= 1 &&
    parsedGradePreview <= 100;
  const showOrderInput = isEdit || orderExpanded || !hasValidOrder;

  const showStarterSubjects = !isEdit && Boolean(selectedSessionId);
  const hasCopyableClasses = existingClasses.length > 0;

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

  function togglePresetSubject(presetName) {
    setErrorMsg('');
    setSelectedPresetNames((prev) =>
      prev.includes(presetName)
        ? prev.filter((itemName) => itemName !== presetName)
        : [...prev, presetName]
    );
  }

  function handleStarterModeChange(nextMode) {
    setStarterMode(nextMode);
    setErrorMsg('');
    if (nextMode === 'copy' && !copySourceClassId && existingClasses[0]?.id) {
      setCopySourceClassId(existingClasses[0].id);
    }
  }

  async function performSubmit(target = 'close') {
    setSubmitTarget(target);
    setErrorMsg('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Class or batch name is required.');
      return;
    }

    const trimmedGrade = gradeLevel.trim();
    const parsedGrade = Number.parseInt(trimmedGrade, 10);
    if (
      !/^\d+$/.test(trimmedGrade) ||
      Number.isNaN(parsedGrade) ||
      parsedGrade < 1 ||
      parsedGrade > 100
    ) {
      setOrderExpanded(true);
      setErrorMsg('Class order must be a whole number between 1 and 100.');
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

    if (showStarterSubjects && starterMode === 'copy' && !copySourceClassId) {
      setErrorMsg('Select a class to copy subjects from, or switch to Skip for now.');
      return;
    }

    setLoading(true);
    const sectionsToCreate = parseSectionList(sectionsText);
    const createdItems = [];
    let skippedDuplicates = 0;
    let lastDuplicateError = null;
    const sectionErrors = [];

    try {
      const sectionResults = await Promise.allSettled(
        sectionsToCreate.map((sec) =>
          apiFetch('/api/v1/classes', {
            method: 'POST',
            body: {
              name: trimmedName,
              gradeLevel: parsedGrade,
              section: sec,
            },
          })
        )
      );

      sectionResults.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          if (result.value?.data) {
            createdItems.push(result.value.data);
          }
          return;
        }
        const err = result.reason;
        if (err?.status === 409) {
          skippedDuplicates += 1;
          lastDuplicateError = err;
        } else {
          const secLabel = sectionsToCreate[index] ? `Section ${sectionsToCreate[index]}` : trimmedName;
          sectionErrors.push(`${secLabel}: ${err?.message || 'Unable to create class.'}`);
        }
      });

      if (createdItems.length === 0) {
        if (sectionErrors.length > 0) {
          setErrorMsg(sectionErrors[0]);
        } else {
          const fallbackDupMessage =
            sectionsToCreate.length > 1
              ? 'All specified sections already exist for this class.'
              : 'This class and section already exist.';
          setErrorMsg(lastDuplicateError?.message || fallbackDupMessage);
        }
        return;
      }

      let starterSubjectsCount = 0;
      const subjectErrors = [];

      if (showStarterSubjects && starterMode !== 'skip') {
        try {
          const resolved = await resolveStarterSubjectIds({
            starterMode,
            selectedSessionId,
            selectedPresetNames,
            copySourceClassId,
            subjectsList,
            onSubjectsChanged,
          });
          subjectErrors.push(...resolved.errors);

          if (resolved.subjectIds.length > 0) {
            const mappingTasks = [];
            for (const cls of createdItems) {
              for (const subjectId of resolved.subjectIds) {
                mappingTasks.push({
                  subjectId,
                  promise: apiFetch(`/api/v1/classes/${cls.id}/subjects`, {
                    method: 'POST',
                    body: {
                      academicSessionId: selectedSessionId,
                      subjectId,
                    },
                  }),
                });
              }
            }

            const mappingResults = await Promise.allSettled(
              mappingTasks.map((task) => task.promise)
            );
            const mappedSubjectIds = new Set();
            let failedMappings = 0;

            mappingResults.forEach((result, index) => {
              const { subjectId } = mappingTasks[index];
              if (result.status === 'fulfilled' || result.reason?.status === 409) {
                mappedSubjectIds.add(subjectId);
              } else {
                failedMappings += 1;
              }
            });

            starterSubjectsCount = mappedSubjectIds.size;
            if (failedMappings > 0) {
              subjectErrors.push(
                `${failedMappings} subject ${failedMappings === 1 ? 'link' : 'links'} could not be added.`
              );
            }
          }
        } catch (err) {
          subjectErrors.push(err?.message || 'Unable to set up starter subjects.');
        }
      }

      const summary = { createdItems, skippedDuplicates, starterSubjectsCount };
      const allWarnings = [...sectionErrors, ...subjectErrors];

      if (allWarnings.length > 0) {
        onSaved?.(summary);
        setErrorMsg(
          `Created ${createdItems.length} ${createdItems.length === 1 ? 'class' : 'classes'}, with issues: ${allWarnings[0]}`
        );
        return;
      }

      if (target === 'assign' && typeof onSavedAndAssign === 'function') {
        onSavedAndAssign(createdItems[0], summary);
      } else {
        onSaved?.(summary);
      }
      onClose();
    } catch (err) {
      if (createdItems.length > 0) {
        onSaved?.({ createdItems, skippedDuplicates, starterSubjectsCount: 0 });
      }
      setErrorMsg(err?.message || 'Unable to create class.');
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
          : 'Add a class or batch with optional sections and starter subjects.'
      }
    >
      <form ref={formRef} onSubmit={handleSubmit} className="space-y-5">
        {errorMsg ? (
          <ErrorBanner
            title={isEdit ? 'Could not update class' : 'Could not create class'}
            message={errorMsg}
          />
        ) : null}

        <section className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={nameInputId} required>
              Class / Batch Name
            </Label>
            <Input
              id={nameInputId}
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              required
              placeholder="Class 10 or JEE Batch"
            />
          </div>

          {showOrderInput ? (
            <div className="space-y-1.5">
              <Label htmlFor={gradeInputId} required>
                Order (1–100)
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
          ) : (
            <div className="flex items-center justify-between rounded-lg border border-line bg-cream/50 px-3 py-2">
              <span className="text-xs text-fk-muted">
                Sort order detected automatically from class name.
              </span>
              <button
                type="button"
                onClick={() => setOrderExpanded(true)}
                className="shrink-0 text-xs font-medium text-navy underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-1 max-sm:min-h-11 max-sm:px-2"
              >
                Order: {parsedGradePreview} · Edit
              </button>
            </div>
          )}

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

        {showStarterSubjects ? (
          <section className="space-y-3 border-t border-fk-border pt-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-navy">Starter Subjects</h3>
              <p className="text-xs text-fk-muted">
                Optionally map common subjects right away for this academic year.
              </p>
            </div>

            <div
              role="radiogroup"
              aria-label="Starter subjects option"
              className={cn(
                'grid grid-cols-1 gap-1.5 rounded-xl border border-line bg-cream/60 p-1',
                hasCopyableClasses ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
              )}
            >
              <button
                type="button"
                role="radio"
                aria-checked={starterMode === 'skip'}
                onClick={() => handleStarterModeChange('skip')}
                className={cn(
                  'rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 max-sm:min-h-11',
                  starterMode === 'skip'
                    ? 'bg-navy text-white shadow-sm'
                    : 'text-fk-ink hover:bg-cream-2'
                )}
              >
                Skip for now
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={starterMode === 'presets'}
                onClick={() => handleStarterModeChange('presets')}
                className={cn(
                  'rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 max-sm:min-h-11',
                  starterMode === 'presets'
                    ? 'bg-navy text-white shadow-sm'
                    : 'text-fk-ink hover:bg-cream-2'
                )}
              >
                Quick-pick subjects
              </button>
              {hasCopyableClasses ? (
                <button
                  type="button"
                  role="radio"
                  aria-checked={starterMode === 'copy'}
                  onClick={() => handleStarterModeChange('copy')}
                  className={cn(
                    'rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 max-sm:min-h-11',
                    starterMode === 'copy'
                      ? 'bg-navy text-white shadow-sm'
                      : 'text-fk-ink hover:bg-cream-2'
                  )}
                >
                  Copy from class
                </button>
              ) : null}
            </div>

            {starterMode === 'presets' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {COMMON_SUBJECT_PRESETS.map((preset) => {
                    const selected = selectedPresetNames.includes(preset.name);
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => togglePresetSubject(preset.name)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 max-sm:min-h-11',
                          selected
                            ? 'border-navy bg-navy text-white'
                            : 'border-line bg-white text-fk-ink hover:border-navy/50 hover:bg-cream/60'
                        )}
                      >
                        {selected ? <CheckIcon className="h-3.5 w-3.5" /> : null}
                        <span>{preset.name}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-fk-muted">
                  {selectedPresetNames.length > 0
                    ? `${selectedPresetNames.length} ${
                        selectedPresetNames.length === 1 ? 'subject' : 'subjects'
                      } selected. Missing subjects are added to your catalog automatically.`
                    : 'Tap subjects to add to all created classes.'}
                </p>
              </div>
            ) : null}

            {starterMode === 'copy' && hasCopyableClasses ? (
              <div className="space-y-1.5">
                <Label htmlFor={copySourceInputId}>Copy subjects from</Label>
                <Select
                  id={copySourceInputId}
                  value={copySourceClassId}
                  onChange={(e) => {
                    setCopySourceClassId(e.target.value);
                    setErrorMsg('');
                  }}
                >
                  {existingClasses.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {formatClassOptionLabel(cls)}
                    </option>
                  ))}
                </Select>
                <p className="text-xs text-fk-muted">
                  Copies all subjects mapped to that class for the selected academic year.
                </p>
              </div>
            ) : null}
          </section>
        ) : null}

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
          {!isEdit && typeof onSavedAndAssign === 'function' ? (
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={handleSaveAndAssign}
              className="max-sm:min-h-11"
            >
              {loading && submitTarget === 'assign' ? 'Saving…' : 'Save & Assign Teachers'}
            </Button>
          ) : null}
          <Button type="submit" disabled={loading} className="max-sm:min-h-11">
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
