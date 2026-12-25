'use client';

import { useId, useMemo, useState } from 'react';
import {
  COMMON_SUBJECT_PRESETS,
  suggestSubjectCode,
} from '@/components/academics/academics-helpers';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { CheckIcon, CloseIcon, PlusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { apiFetch } from '@/lib/http/api-client';
import { cn } from '@/lib/utils';

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

const DEFAULT_ROLE = 'REGULAR_TEACHER';

/**
 * Normalize an array or Set of mapped subject IDs into a Set.
 *
 * @param {Array<string> | Set<string> | null | undefined} mappedSubjectIds
 * @returns {Set<string>}
 */
function toIdSet(mappedSubjectIds) {
  if (mappedSubjectIds instanceof Set) {
    return mappedSubjectIds;
  }
  return new Set(Array.isArray(mappedSubjectIds) ? mappedSubjectIds : []);
}

/**
 * Build a concise summary string describing completed subject and teacher actions.
 *
 * @param {{
 *   createdCount: number,
 *   mappedCount: number,
 *   alreadyMappedCount: number,
 *   teacherAssignedCount: number,
 * }} counts
 * @returns {string}
 */
function buildAddedSummary({
  createdCount,
  mappedCount,
  alreadyMappedCount,
  teacherAssignedCount,
}) {
  const parts = [];
  if (mappedCount > 0) {
    const newSuffix = createdCount > 0 ? ` (${createdCount} new)` : '';
    parts.push(`added ${mappedCount} ${mappedCount === 1 ? 'subject' : 'subjects'}${newSuffix}`);
  } else if (createdCount > 0) {
    parts.push(`created ${createdCount} ${createdCount === 1 ? 'subject' : 'subjects'}`);
  }
  if (teacherAssignedCount > 0) {
    parts.push(
      `assigned ${teacherAssignedCount} ${teacherAssignedCount === 1 ? 'teacher' : 'teachers'}`
    );
  }
  if (alreadyMappedCount > 0) {
    parts.push(`${alreadyMappedCount} already added`);
  }
  if (parts.length === 0) {
    return 'Class subjects updated.';
  }
  const joined = parts.join(', ');
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`;
}

/**
 * Try to locate an existing subject record in a subject list by code (uppercase)
 * or name (case-insensitive).
 *
 * @param {Array<{ id: string, name?: string, code?: string }>} list
 * @param {{ name: string, code: string }} target
 * @returns {{ id: string, name?: string, code?: string } | null}
 */
function findMatchingSubject(list, target) {
  const targetCode = (target.code || '').trim().toUpperCase();
  const targetName = (target.name || '').trim().toLowerCase();

  if (targetCode) {
    const byCode = list.find((s) => (s?.code || '').trim().toUpperCase() === targetCode);
    if (byCode?.id) return byCode;
  }
  if (targetName) {
    const byName = list.find((s) => (s?.name || '').trim().toLowerCase() === targetName);
    if (byName?.id) return byName;
  }
  return null;
}

/**
 * Modal workflow to add common presets, existing subjects, or a custom subject
 * to a class for a specific academic session, with optional teacher assignment.
 *
 * @param {{
 *   open?: boolean,
 *   onClose?: () => void,
 *   classId: string,
 *   classNameLabel?: string,
 *   sessionId: string,
 *   subjectsList?: Array<{ id: string, name: string, code: string }>,
 *   mappedSubjectIds?: Array<string> | Set<string>,
 *   teachersList?: Array<{ id: string, fullName: string, employmentStatus?: string }>,
 *   onSubjectsChanged?: () => void,
 *   onAdded?: (summary: string) => void,
 *   showToast?: (toast: { variant?: 'success' | 'error' | 'warning' | 'info', title: string, message?: string }) => void,
 * }} props
 */
export function AddSubjectsDialog({
  open = true,
  onClose,
  classId,
  classNameLabel = '',
  sessionId,
  subjectsList = [],
  mappedSubjectIds = [],
  teachersList = [],
  onSubjectsChanged,
  onAdded,
  showToast,
}) {
  if (!open) {
    return null;
  }

  return (
    <AddSubjectsDialogContent
      key={`${sessionId || ''}::${classId || ''}`}
      onClose={onClose}
      classId={classId}
      classNameLabel={classNameLabel}
      sessionId={sessionId}
      subjectsList={subjectsList}
      mappedSubjectIds={mappedSubjectIds}
      teachersList={teachersList}
      onSubjectsChanged={onSubjectsChanged}
      onAdded={onAdded}
      showToast={showToast}
    />
  );
}

function AddSubjectsDialogContent({
  onClose,
  classId,
  classNameLabel,
  sessionId,
  subjectsList,
  mappedSubjectIds,
  teachersList,
  onSubjectsChanged,
  onAdded,
  showToast,
}) {
  const searchInputId = useId();
  const customNameId = useId();
  const customCodeId = useId();

  const [selectedKeys, setSelectedKeys] = useState([]);
  const [assignmentDrafts, setAssignmentDrafts] = useState({});
  const [customItems, setCustomItems] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');

  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [customCodeEdited, setCustomCodeEdited] = useState(false);
  const [showCustomCodeInput, setShowCustomCodeInput] = useState(false);
  const [customError, setCustomError] = useState('');

  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const mappedSet = useMemo(() => toIdSet(mappedSubjectIds), [mappedSubjectIds]);

  const existingCodes = useMemo(
    () => subjectsList.map((s) => s?.code).filter(Boolean),
    [subjectsList]
  );

  const assignableTeachers = useMemo(
    () =>
      teachersList.filter(
        (t) => t?.id && (!t.employmentStatus || t.employmentStatus === 'ACTIVE')
      ),
    [teachersList]
  );

  const { presetChips, otherUnmappedSubjects } = useMemo(() => {
    const claimedIds = new Set();
    const takenPresetCodes = [...existingCodes];

    const chips = COMMON_SUBJECT_PRESETS.map((preset) => {
      const matched = findMatchingSubject(subjectsList, preset);
      if (matched?.id) {
        claimedIds.add(matched.id);
        const alreadyMapped = mappedSet.has(matched.id);
        return {
          key: `existing:${matched.id}`,
          kind: 'existing',
          status: alreadyMapped ? 'mapped' : 'existing',
          subjectId: matched.id,
          name: matched.name || preset.name,
          code: matched.code || preset.code,
        };
      }

      const code = suggestSubjectCode(preset.name, takenPresetCodes) || preset.code.toUpperCase();
      takenPresetCodes.push(code);
      return {
        key: `preset:${preset.code.toUpperCase()}`,
        kind: 'create',
        status: 'preset_new',
        name: preset.name,
        code,
      };
    });

    const others = subjectsList.filter(
      (s) => s?.id && !mappedSet.has(s.id) && !claimedIds.has(s.id)
    );

    return { presetChips: chips, otherUnmappedSubjects: others };
  }, [subjectsList, mappedSet, existingCodes]);

  const filteredOtherSubjects = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) {
      return otherUnmappedSubjects;
    }
    return otherUnmappedSubjects.filter(
      (s) =>
        (s.name || '').toLowerCase().includes(needle) ||
        (s.code || '').toLowerCase().includes(needle)
    );
  }, [otherUnmappedSubjects, searchQuery]);

  const selectableItemByKey = useMemo(() => {
    const map = new Map();
    for (const chip of presetChips) {
      if (chip.status !== 'mapped') {
        map.set(chip.key, chip);
      }
    }
    for (const sub of otherUnmappedSubjects) {
      const key = `existing:${sub.id}`;
      map.set(key, {
        key,
        kind: 'existing',
        status: 'existing',
        subjectId: sub.id,
        name: sub.name,
        code: sub.code,
      });
    }
    for (const custom of customItems) {
      map.set(custom.key, custom);
    }
    return map;
  }, [presetChips, otherUnmappedSubjects, customItems]);

  const selectedItems = useMemo(
    () =>
      selectedKeys
        .map((key) => selectableItemByKey.get(key))
        .filter(Boolean),
    [selectedKeys, selectableItemByKey]
  );

  const selectedKeySet = useMemo(() => new Set(selectedKeys), [selectedKeys]);

  const takenCodesForCustom = useMemo(() => {
    const list = [...existingCodes];
    for (const chip of presetChips) {
      if (chip.kind === 'create' && selectedKeySet.has(chip.key)) {
        list.push(chip.code);
      }
    }
    for (const custom of customItems) {
      list.push(custom.code);
    }
    return list;
  }, [existingCodes, presetChips, selectedKeySet, customItems]);

  const effectiveCustomCode = useMemo(() => {
    if (customCodeEdited) {
      return customCode.trim().toUpperCase();
    }
    return suggestSubjectCode(customName, takenCodesForCustom);
  }, [customCodeEdited, customCode, customName, takenCodesForCustom]);

  const visibleOtherKeys = useMemo(
    () => filteredOtherSubjects.map((s) => `existing:${s.id}`),
    [filteredOtherSubjects]
  );

  const allVisibleOthersSelected =
    visibleOtherKeys.length > 0 && visibleOtherKeys.every((key) => selectedKeySet.has(key));

  const anyVisibleOtherSelected = visibleOtherKeys.some((key) => selectedKeySet.has(key));

  function toggleKey(key) {
    setSubmitError('');
    setSelectedKeys((prev) => {
      if (prev.includes(key)) {
        return prev.filter((itemKey) => itemKey !== key);
      }
      return [...prev, key];
    });
  }

  function removeSelectedKey(key) {
    setSubmitError('');
    setSelectedKeys((prev) => prev.filter((itemKey) => itemKey !== key));
    if (key.startsWith('custom:')) {
      setCustomItems((prev) => prev.filter((item) => item.key !== key));
    }
    setAssignmentDrafts((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function handleSelectAllVisibleOthers() {
    setSubmitError('');
    setSelectedKeys((prev) => {
      const nextSet = new Set(prev);
      for (const key of visibleOtherKeys) {
        nextSet.add(key);
      }
      return Array.from(nextSet);
    });
  }

  function handleClearVisibleOthers() {
    const visibleSet = new Set(visibleOtherKeys);
    setSelectedKeys((prev) => prev.filter((key) => !visibleSet.has(key)));
  }

  function handleClearAllSelected() {
    setSelectedKeys([]);
    setCustomItems([]);
    setAssignmentDrafts({});
    setSubmitError('');
  }

  function updateAssignmentDraft(key, patch) {
    setAssignmentDrafts((prev) => ({
      ...prev,
      [key]: {
        teacherProfileId: prev[key]?.teacherProfileId || '',
        responsibilityCategory: prev[key]?.responsibilityCategory || DEFAULT_ROLE,
        ...patch,
      },
    }));
  }

  function handleAddCustomSubject() {
    const trimmedName = customName.trim().replace(/\s+/g, ' ');
    if (!trimmedName) {
      setCustomError('Enter a subject name.');
      return;
    }
    if (trimmedName.length > 120) {
      setCustomError('Subject name must be 120 characters or fewer.');
      return;
    }

    const existingMatch = subjectsList.find(
      (s) => (s?.name || '').trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (existingMatch?.id) {
      if (mappedSet.has(existingMatch.id)) {
        setCustomError(`${existingMatch.name} is already added to this class.`);
        return;
      }
      const existingKey = `existing:${existingMatch.id}`;
      setSelectedKeys((prev) => (prev.includes(existingKey) ? prev : [...prev, existingKey]));
      setCustomName('');
      setCustomCode('');
      setCustomCodeEdited(false);
      setShowCustomCodeInput(false);
      setCustomError('');
      showToast?.({
        variant: 'info',
        title: 'Existing subject selected',
        message: `${existingMatch.name} is already in your catalog and has been selected.`,
      });
      return;
    }

    const matchingPreset = presetChips.find(
      (chip) =>
        chip.status === 'preset_new' &&
        chip.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (matchingPreset) {
      setSelectedKeys((prev) =>
        prev.includes(matchingPreset.key) ? prev : [...prev, matchingPreset.key]
      );
      setCustomName('');
      setCustomCode('');
      setCustomCodeEdited(false);
      setShowCustomCodeInput(false);
      setCustomError('');
      return;
    }

    const duplicateCustom = customItems.find(
      (item) => item.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (duplicateCustom) {
      setCustomError(`${duplicateCustom.name} is already queued below.`);
      return;
    }

    const finalCode = effectiveCustomCode;
    if (!finalCode) {
      setCustomError('Enter a short code using letters or numbers.');
      return;
    }
    if (finalCode.length > 40) {
      setCustomError('Short code must be 40 characters or fewer.');
      return;
    }

    const codeCollision =
      subjectsList.some((s) => (s?.code || '').trim().toUpperCase() === finalCode) ||
      presetChips.some(
        (c) =>
          c.kind === 'create' &&
          selectedKeySet.has(c.key) &&
          c.code.trim().toUpperCase() === finalCode
      ) ||
      customItems.some((c) => c.code.trim().toUpperCase() === finalCode);

    if (codeCollision) {
      setCustomError(`Code "${finalCode}" is already in use. Click Edit code to choose another.`);
      setShowCustomCodeInput(true);
      return;
    }

    const key = `custom:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const newItem = {
      key,
      kind: 'create',
      status: 'custom_new',
      name: trimmedName,
      code: finalCode,
    };

    setCustomItems((prev) => [...prev, newItem]);
    setSelectedKeys((prev) => [...prev, key]);
    setCustomName('');
    setCustomCode('');
    setCustomCodeEdited(false);
    setShowCustomCodeInput(false);
    setCustomError('');
    setSubmitError('');
  }

  function handleCustomKeyDown(event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleAddCustomSubject();
    }
  }

  async function handleSubmit() {
    if (busy || !classId || !sessionId || selectedItems.length === 0) {
      return;
    }

    setBusy(true);
    setSubmitError('');

    const failures = [];
    const resolvedSubjectIdByKey = new Map();
    const toCreate = [];

    for (const item of selectedItems) {
      if (item.kind === 'existing' && item.subjectId) {
        resolvedSubjectIdByKey.set(item.key, item.subjectId);
      } else {
        toCreate.push(item);
      }
    }

    let createdCount = 0;
    let recoveredFromConflict = false;
    let mappedCount = 0;
    let alreadyMappedCount = 0;
    let teacherAssignedCount = 0;
    const fullyResolvedKeys = new Set();
    const mappedOkKeys = new Set();

    try {
      // 1. Create any queued new master subjects.
      if (toCreate.length > 0) {
        const createResults = await Promise.allSettled(
          toCreate.map((item) =>
            apiFetch('/api/v1/subjects', {
              method: 'POST',
              body: {
                name: item.name,
                code: item.code,
              },
            })
          )
        );

        const conflictCreates = [];
        createResults.forEach((result, index) => {
          const item = toCreate[index];
          if (result.status === 'fulfilled') {
            const newId = result.value?.data?.id;
            if (newId) {
              resolvedSubjectIdByKey.set(item.key, newId);
              createdCount += 1;
            } else {
              failures.push(`${item.name}: Subject creation did not return an ID.`);
            }
            return;
          }

          const err = result.reason;
          if (err?.status === 409) {
            conflictCreates.push(item);
          } else {
            failures.push(`${item.name}: ${err?.message || 'Unable to create subject.'}`);
          }
        });

        // Recover IDs for 409 conflicts from the refreshed subjects catalog.
        if (conflictCreates.length > 0) {
          try {
            const refreshedRes = await apiFetch('/api/v1/subjects?pageSize=100', {
              cache: 'no-store',
            });
            const refreshedList = Array.isArray(refreshedRes?.data) ? refreshedRes.data : [];
            for (const item of conflictCreates) {
              const found = findMatchingSubject(refreshedList, item);
              if (found?.id) {
                resolvedSubjectIdByKey.set(item.key, found.id);
                recoveredFromConflict = true;
              } else {
                failures.push(
                  `${item.name}: Subject already exists, but could not be found in the catalog.`
                );
              }
            }
          } catch (err) {
            for (const item of conflictCreates) {
              failures.push(
                `${item.name}: Already exists (${err?.message || 'unable to refresh catalog'}).`
              );
            }
          }
        }
      }

      // 2. Map all resolved subject IDs to this class (deduplicating by subjectId).
      const uniqueEntriesToMap = [];
      const seenSubjectIds = new Set();
      for (const item of selectedItems) {
        const subjectId = resolvedSubjectIdByKey.get(item.key);
        if (!subjectId || seenSubjectIds.has(subjectId)) continue;
        seenSubjectIds.add(subjectId);
        uniqueEntriesToMap.push({ item, subjectId });
      }

      const mappedEntries = [];
      if (uniqueEntriesToMap.length > 0) {
        const mapResults = await Promise.allSettled(
          uniqueEntriesToMap.map(({ subjectId }) =>
            apiFetch(`/api/v1/classes/${classId}/subjects`, {
              method: 'POST',
              body: {
                academicSessionId: sessionId,
                subjectId,
              },
            })
          )
        );

        mapResults.forEach((result, index) => {
          const entry = uniqueEntriesToMap[index];
          if (result.status === 'fulfilled') {
            mappedCount += 1;
            mappedOkKeys.add(entry.item.key);
            mappedEntries.push(entry);
            return;
          }
          const err = result.reason;
          if (err?.status === 409) {
            alreadyMappedCount += 1;
            mappedOkKeys.add(entry.item.key);
            mappedEntries.push(entry);
          } else {
            failures.push(
              `${entry.item.name}: ${err?.message || 'Unable to add subject to class.'}`
            );
          }
        });
      }

      // 3. Create optional teacher assignments for successfully mapped subjects.
      const assignmentEntries = [];
      for (const entry of mappedEntries) {
        const draft = assignmentDrafts[entry.item.key];
        if (draft?.teacherProfileId) {
          assignmentEntries.push({
            ...entry,
            teacherProfileId: draft.teacherProfileId,
            responsibilityCategory: draft.responsibilityCategory || DEFAULT_ROLE,
          });
        } else {
          fullyResolvedKeys.add(entry.item.key);
        }
      }

      if (assignmentEntries.length > 0) {
        const assignResults = await Promise.allSettled(
          assignmentEntries.map((entry) =>
            apiFetch('/api/v1/teacher-assignments', {
              method: 'POST',
              body: {
                academicSessionId: sessionId,
                classId,
                subjectId: entry.subjectId,
                teacherProfileId: entry.teacherProfileId,
                responsibilityCategory: entry.responsibilityCategory,
              },
            })
          )
        );

        assignResults.forEach((result, index) => {
          const entry = assignmentEntries[index];
          if (result.status === 'fulfilled') {
            teacherAssignedCount += 1;
            fullyResolvedKeys.add(entry.item.key);
            return;
          }
          const err = result.reason;
          if (err?.status === 409) {
            fullyResolvedKeys.add(entry.item.key);
          } else {
            failures.push(
              `${entry.item.name} (teacher): ${err?.message || 'Unable to assign teacher.'}`
            );
          }
        });
      }

      if (createdCount > 0 || recoveredFromConflict) {
        onSubjectsChanged?.();
      }

      const somethingSucceeded =
        createdCount > 0 ||
        mappedCount > 0 ||
        teacherAssignedCount > 0 ||
        (alreadyMappedCount > 0 && failures.length === 0);

      const summary = buildAddedSummary({
        createdCount,
        mappedCount,
        alreadyMappedCount,
        teacherAssignedCount,
      });

      if (somethingSucceeded) {
        const hasFailures = failures.length > 0;
        onAdded?.(summary, { hasFailures });
        if (!onAdded) {
          showToast?.({
            variant: hasFailures ? 'warning' : 'success',
            title: hasFailures ? 'Partially updated' : 'Subjects updated',
            message: summary,
          });
        }
      }

      if (failures.length === 0) {
        onClose?.();
        return;
      }

      // Keep failed items visible (including subjects whose optional teacher assignment failed) while dropping fully resolved items.
      const keysToDrop = new Set(fullyResolvedKeys);
      setSelectedKeys((prev) => prev.filter((key) => !keysToDrop.has(key)));
      setCustomItems((prev) => prev.filter((item) => !keysToDrop.has(item.key)));
      setAssignmentDrafts((prev) => {
        const next = { ...prev };
        for (const key of keysToDrop) {
          delete next[key];
        }
        return next;
      });

      const prefix =
        mappedCount > 0 || teacherAssignedCount > 0 ? `${summary} Some items failed: ` : '';
      setSubmitError(`${prefix}${failures.join(' ')}`);
    } finally {
      setBusy(false);
    }
  }

  const dialogTitle = classNameLabel ? `Add Subjects to ${classNameLabel}` : 'Add Subjects';
  const submitLabel = busy
    ? 'Adding…'
    : selectedItems.length === 1
      ? 'Add 1 Subject'
      : selectedItems.length > 1
        ? `Add ${selectedItems.length} Subjects`
        : 'Add Subjects';

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      title={dialogTitle}
      description="Pick common subjects, choose from existing subjects, or create a new one. Teachers are optional."
      className="max-w-2xl"
    >
      <div className="space-y-5">
        {submitError ? (
          <ErrorBanner title="Could not add all subjects" message={submitError} />
        ) : null}

        {/* Section A: Quick-Pick Common Subjects */}
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-navy">Quick-Pick Common Subjects</h3>
            <span className="text-xs text-fk-muted">Tap to select or remove</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {presetChips.map((chip) => {
              const isMapped = chip.status === 'mapped';
              const isSelected = selectedKeySet.has(chip.key);

              return (
                <button
                  key={chip.key}
                  type="button"
                  disabled={isMapped || busy}
                  aria-pressed={isMapped ? undefined : isSelected}
                  onClick={() => toggleKey(chip.key)}
                  className={cn(
                    'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors max-sm:min-h-11 max-sm:px-3.5',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 focus-visible:ring-offset-1',
                    isMapped
                      ? 'cursor-not-allowed border-line bg-cream-2/70 text-fk-muted'
                      : isSelected
                        ? 'border-navy bg-navy text-white hover:bg-navy-2'
                        : 'border-line bg-cream/60 text-navy hover:border-gold hover:bg-cream-2'
                  )}
                >
                  {isSelected ? (
                    <CheckIcon className="h-3.5 w-3.5 shrink-0 text-gold-2" />
                  ) : isMapped ? (
                    <CheckIcon className="h-3.5 w-3.5 shrink-0 text-fk-muted" />
                  ) : (
                    <PlusIcon className="h-3.5 w-3.5 shrink-0 text-fk-muted" />
                  )}
                  <span>{chip.name}</span>
                  {isMapped ? (
                    <span className="rounded-full bg-fk-surface/80 px-1.5 py-0.5 text-[10px] font-semibold text-fk-muted">
                      Added
                    </span>
                  ) : chip.status === 'preset_new' && !isSelected ? (
                    <span className="text-[10px] text-fk-muted">New</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>

        {/* Section B: Other Existing Subjects (non-preset unmapped subjects) */}
        {otherUnmappedSubjects.length > 0 ? (
          <section className="space-y-2.5 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-navy">Other Existing Subjects</h3>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-sm:min-h-11"
                  disabled={busy || allVisibleOthersSelected || visibleOtherKeys.length === 0}
                  onClick={handleSelectAllVisibleOthers}
                >
                  Select all
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-sm:min-h-11"
                  disabled={busy || !anyVisibleOtherSelected}
                  onClick={handleClearVisibleOthers}
                >
                  Clear
                </Button>
              </div>
            </div>

            {otherUnmappedSubjects.length > 5 ? (
              <div>
                <Label htmlFor={searchInputId} className="sr-only">
                  Search existing subjects
                </Label>
                <Input
                  id={searchInputId}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search other subjects by name or code…"
                  disabled={busy}
                  className="sm:h-9"
                />
              </div>
            ) : null}

            {filteredOtherSubjects.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line bg-cream/40 px-3 py-3 text-xs text-fk-muted">
                No subjects match &ldquo;{searchQuery.trim()}&rdquo;.
              </p>
            ) : (
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {filteredOtherSubjects.map((sub) => {
                  const key = `existing:${sub.id}`;
                  const isChecked = selectedKeySet.has(key);
                  const checkboxId = `add-sub-${sub.id}`;

                  return (
                    <label
                      key={sub.id}
                      htmlFor={checkboxId}
                      className={cn(
                        'flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm transition-colors max-sm:min-h-11',
                        isChecked
                          ? 'border-navy/40 bg-cream-2/70 text-navy'
                          : 'border-line bg-cream/40 text-fk-ink hover:bg-cream-2/50'
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          id={checkboxId}
                          type="checkbox"
                          checked={isChecked}
                          disabled={busy}
                          onChange={() => toggleKey(key)}
                          className="h-4 w-4 shrink-0 rounded border-line text-navy focus:ring-gold/60"
                        />
                        <span className="truncate font-medium">{sub.name}</span>
                      </span>
                      <Badge variant="default" className="shrink-0 font-mono text-[11px]">
                        {sub.code}
                      </Badge>
                    </label>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* Section C: Add Custom Subject */}
        <section className="space-y-2.5 border-t border-line pt-4">
          {!showCustomForm ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              className="max-sm:min-h-11"
              onClick={() => {
                setShowCustomForm(true);
                setCustomError('');
              }}
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Add Custom Subject
            </Button>
          ) : (
            <div className="space-y-3 rounded-xl border border-line bg-cream/50 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-navy">Add Custom Subject</h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowCustomForm(false);
                    setCustomError('');
                  }}
                  disabled={busy}
                  aria-label="Hide custom subject form"
                  className="rounded-md p-1 text-fk-muted hover:bg-cream-2 hover:text-navy"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2">
                <Label htmlFor={customNameId} required>
                  Subject Name
                </Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id={customNameId}
                    value={customName}
                    onChange={(e) => {
                      setCustomName(e.target.value);
                      setCustomError('');
                    }}
                    onKeyDown={handleCustomKeyDown}
                    placeholder="e.g. Sanskrit or Accountancy"
                    maxLength={120}
                    disabled={busy}
                    className="flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || !customName.trim()}
                    onClick={handleAddCustomSubject}
                    className="shrink-0 max-sm:min-h-11"
                  >
                    Add to list
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-fk-muted">
                  {!showCustomCodeInput ? (
                    <button
                      type="button"
                      onClick={() => setShowCustomCodeInput(true)}
                      disabled={busy}
                      className="font-medium text-navy/80 underline-offset-2 hover:text-navy hover:underline"
                    >
                      Edit code: {effectiveCustomCode || 'auto'}
                    </button>
                  ) : (
                    <div className="flex w-full flex-col gap-1.5 pt-1 sm:max-w-xs">
                      <Label htmlFor={customCodeId}>Short Code (optional)</Label>
                      <Input
                        id={customCodeId}
                        value={customCodeEdited ? customCode : effectiveCustomCode}
                        onChange={(e) => {
                          setCustomCode(e.target.value.toUpperCase());
                          setCustomCodeEdited(true);
                          setCustomError('');
                        }}
                        onKeyDown={handleCustomKeyDown}
                        placeholder="SANS"
                        maxLength={40}
                        disabled={busy}
                        className="font-mono uppercase sm:h-9"
                      />
                    </div>
                  )}
                </div>

                {customError ? (
                  <p role="alert" className="text-xs font-medium text-fk-danger">
                    {customError}
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </section>

        {/* Selected Subjects with Optional Teacher & Role */}
        {selectedItems.length > 0 ? (
          <section className="space-y-2.5 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-navy tabular-nums">
                Selected to Add ({selectedItems.length})
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                className="max-sm:min-h-11"
                onClick={handleClearAllSelected}
              >
                Clear
              </Button>
            </div>

            <div className="space-y-2">
              {selectedItems.map((item) => {
                const draft = assignmentDrafts[item.key] || {
                  teacherProfileId: '',
                  responsibilityCategory: DEFAULT_ROLE,
                };
                const isNew = item.kind === 'create';

                return (
                  <div
                    key={item.key}
                    className="flex flex-col gap-2 rounded-xl border border-line bg-cream/50 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center justify-between gap-2 sm:flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-navy">
                          {item.name}
                        </span>
                        <Badge variant="default" className="font-mono text-[10px]">
                          {item.code}
                        </Badge>
                        {isNew ? <Badge variant="warning">New</Badge> : null}
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeSelectedKey(item.key)}
                        aria-label={`Remove ${item.name} from selection`}
                        className="rounded-md p-1 text-fk-muted hover:bg-cream-2 hover:text-fk-danger sm:hidden"
                      >
                        <CloseIcon className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Select
                        value={draft.teacherProfileId}
                        disabled={busy}
                        onChange={(e) =>
                          updateAssignmentDraft(item.key, {
                            teacherProfileId: e.target.value,
                          })
                        }
                        aria-label={`Teacher for ${item.name}`}
                        className="sm:h-9 sm:w-44"
                      >
                        <option value="">Assign later</option>
                        {assignableTeachers.map((teacher) => (
                          <option key={teacher.id} value={teacher.id}>
                            {teacher.fullName}
                          </option>
                        ))}
                      </Select>

                      <Select
                        value={draft.responsibilityCategory}
                        disabled={busy || !draft.teacherProfileId}
                        onChange={(e) =>
                          updateAssignmentDraft(item.key, {
                            responsibilityCategory: e.target.value,
                          })
                        }
                        aria-label={`Role for ${item.name}`}
                        className="sm:h-9 sm:w-36"
                      >
                        <option value="REGULAR_TEACHER">Regular Teacher</option>
                        <option value="CLASS_TEACHER">Class Teacher</option>
                      </Select>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeSelectedKey(item.key)}
                        aria-label={`Remove ${item.name} from selection`}
                        className="hidden rounded-md p-1.5 text-fk-muted hover:bg-cream-2 hover:text-fk-danger sm:inline-flex"
                      >
                        <CloseIcon className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        <div className={FORM_FOOTER}>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            className="max-sm:min-h-11"
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || selectedItems.length === 0 || !classId || !sessionId}
            className="max-sm:min-h-11"
            onClick={handleSubmit}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
