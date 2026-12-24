'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon, CloseIcon } from '@/components/ui/icons';
import { apiFetch } from '@/lib/http/api-client';
import { cn } from '@/lib/utils';

const DEBOUNCE_MS = 250;
const PAGE_SIZE = 20;

function formatStudentOption(student) {
  if (!student) return '';
  const name = typeof student.fullName === 'string' ? student.fullName.trim() : '';
  const adm = typeof student.admissionNumber === 'string' ? student.admissionNumber.trim() : '';
  if (name) return adm ? `${name} (${adm})` : name;
  return adm;
}

/**
 * Reusable async server-backed student search combobox backed by
 * `GET /api/v1/students?search=...&page=1&pageSize=20`.
 * Eliminates 100-student `<Select>` truncation for any institute size.
 *
 * @param {{
 *   value?: string,
 *   selectedLabel?: string,
 *   onChange: (studentId: string, studentObj: object | null) => void,
 *   academicSessionId?: string,
 *   placeholder?: string,
 *   disabled?: boolean,
 *   required?: boolean,
 *   id?: string,
 *   'aria-label'?: string,
 *   className?: string,
 *   inputClassName?: string,
 * }} props
 */
export function StudentPicker({
  value = '',
  selectedLabel = '',
  onChange,
  academicSessionId = '',
  placeholder = 'Search student by name or admission #…',
  disabled = false,
  required = false,
  id,
  'aria-label': ariaLabel,
  className,
  inputClassName,
}) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const listboxId = `${inputId}-listbox`;

  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const popoverRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [picked, setPicked] = useState(null);
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [coords, setCoords] = useState({ left: 0, top: 0, width: 280, maxHeight: 260 });

  const resolvedLabel =
    selectedLabel || (value && picked?.id === value ? picked.label : '');
  const displayValue = isEditing ? searchText : resolvedLabel;

  const updateCoords = useCallback(() => {
    const anchor = rootRef.current;
    if (!anchor || typeof window === 'undefined') return;
    const rect = anchor.getBoundingClientRect();
    const margin = 8;
    const width = Math.max(rect.width, 240);
    const clampedWidth = Math.min(width, window.innerWidth - margin * 2);
    let left = rect.left;
    if (left + clampedWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - clampedWidth - margin);
    }
    if (left < margin) left = margin;

    const spaceBelow = window.innerHeight - rect.bottom - margin - 4;
    const spaceAbove = rect.top - margin - 4;
    const desiredHeight = 256;
    if (spaceBelow >= 140 || spaceBelow >= spaceAbove) {
      setCoords({
        left,
        top: rect.bottom + 4,
        width: clampedWidth,
        maxHeight: Math.min(desiredHeight, Math.max(120, spaceBelow)),
      });
    } else {
      const height = Math.min(desiredHeight, Math.max(120, spaceAbove));
      setCoords({
        left,
        top: Math.max(margin, rect.top - 4 - height),
        width: clampedWidth,
        maxHeight: height,
      });
    }
  }, []);

  useEffect(() => {
    if (!open || disabled) return undefined;
    updateCoords();
    window.addEventListener('resize', updateCoords);
    window.addEventListener('scroll', updateCoords, true);
    return () => {
      window.removeEventListener('resize', updateCoords);
      window.removeEventListener('scroll', updateCoords, true);
    };
  }, [open, disabled, updateCoords]);

  useEffect(() => {
    if (!open) return undefined;
    function handlePointerDown(event) {
      if (
        !rootRef.current?.contains(event.target) &&
        !popoverRef.current?.contains(event.target)
      ) {
        setOpen(false);
        setIsEditing(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open || disabled) return undefined;

    const controller = new AbortController();
    const trimmed = searchText.trim();
    const delay = trimmed ? DEBOUNCE_MS : 0;

    const timerId = setTimeout(() => {
      setLoading(true);
      setErrorMsg('');
      const params = new URLSearchParams({
        page: '1',
        pageSize: String(PAGE_SIZE),
      });
      if (trimmed) params.set('search', trimmed);
      if (academicSessionId) params.set('academicSessionId', academicSessionId);

      apiFetch(`/api/v1/students?${params.toString()}`, { signal: controller.signal })
        .then((res) => {
          if (controller.signal.aborted) return;
          const rows = Array.isArray(res?.data) ? res.data : [];
          setOptions(rows);
          setActiveIndex(rows.length > 0 ? 0 : -1);
        })
        .catch((err) => {
          if (controller.signal.aborted || err?.name === 'AbortError') return;
          setOptions([]);
          setActiveIndex(-1);
          setErrorMsg(err?.message || 'Unable to search students.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, delay);

    return () => {
      clearTimeout(timerId);
      controller.abort();
    };
  }, [open, disabled, searchText, academicSessionId]);

  function openDropdown() {
    if (disabled) return;
    if (!open) {
      setSearchText('');
      setIsEditing(true);
      setErrorMsg('');
      updateCoords();
      setOpen(true);
    }
  }

  function closeDropdown() {
    setOpen(false);
    setIsEditing(false);
    setSearchText('');
    setActiveIndex(-1);
  }

  function selectStudent(student) {
    if (!student?.id) return;
    const label = formatStudentOption(student);
    setPicked({ id: student.id, label });
    closeDropdown();
    onChange?.(student.id, student);
    inputRef.current?.focus();
  }

  function handleClear(event) {
    event.preventDefault();
    event.stopPropagation();
    setPicked(null);
    setSearchText('');
    setIsEditing(false);
    setOptions([]);
    setActiveIndex(-1);
    setErrorMsg('');
    if (value) {
      onChange?.('', null);
    }
    inputRef.current?.focus();
  }

  function handleInputChange(event) {
    const next = event.target.value;
    setSearchText(next);
    setIsEditing(true);
    if (!open) {
      updateCoords();
      setOpen(true);
    }
    if (!next.trim() && value) {
      setPicked(null);
      onChange?.('', null);
    }
  }

  function handleBlur() {
    // Wait briefly so option clicks fire before resetting edit display.
    setTimeout(() => {
      if (
        rootRef.current?.contains(document.activeElement) ||
        popoverRef.current?.contains(document.activeElement)
      ) {
        return;
      }
      setOpen(false);
      setIsEditing(false);
      setSearchText('');
      setActiveIndex(-1);
    }, 0);
  }

  function handleKeyDown(event) {
    if (disabled) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        openDropdown();
        return;
      }
      if (options.length > 0) {
        setActiveIndex((prev) => (prev + 1) % options.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openDropdown();
        return;
      }
      if (options.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
      }
      return;
    }

    if (event.key === 'Enter' && open) {
      if (activeIndex >= 0 && options[activeIndex]) {
        event.preventDefault();
        selectStudent(options[activeIndex]);
      }
      return;
    }

    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent?.stopImmediatePropagation?.();
      closeDropdown();
    }
  }

  const showClear = !disabled && Boolean(value || (isEditing && searchText));
  const activeOptionId =
    open && activeIndex >= 0 && options[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <div ref={rootRef} className={cn('relative w-full', className)}>
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        value={displayValue}
        placeholder={resolvedLabel && isEditing ? resolvedLabel : placeholder}
        onFocus={openDropdown}
        onClick={openDropdown}
        onChange={handleInputChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        className={cn(
          'flex w-full rounded-lg border border-input-border bg-input-bg py-1.5 pl-3 text-sm text-fk-ink placeholder:text-fk-muted transition-colors max-sm:h-11 max-sm:text-base sm:h-9',
          showClear ? 'pr-8' : 'pr-3',
          'hover:border-gold/70 focus-visible:border-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30 disabled:cursor-not-allowed disabled:bg-fk-canvas disabled:opacity-60',
          inputClassName
        )}
      />

      {showClear ? (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleClear}
          aria-label="Clear selected student"
          className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-fk-muted transition-colors hover:bg-cream-2 hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/40"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      ) : null}

      {open && !disabled && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={popoverRef}
              style={{
                left: coords.left,
                top: coords.top,
                width: coords.width,
                maxHeight: coords.maxHeight,
              }}
              className="fixed z-[60] overflow-y-auto rounded-xl border border-line bg-fk-surface p-1 shadow-card"
            >
              <ul
                id={listboxId}
                role="listbox"
                aria-label={ariaLabel || 'Student search results'}
                className="space-y-0.5"
              >
                {loading ? (
                  <li className="px-3 py-2 text-xs text-fk-muted" role="presentation">
                    Searching students…
                  </li>
                ) : errorMsg ? (
                  <li className="px-3 py-2 text-xs text-fk-danger" role="presentation">
                    {errorMsg}
                  </li>
                ) : options.length === 0 ? (
                  <li className="px-3 py-2 text-xs text-fk-muted" role="presentation">
                    {searchText.trim()
                      ? `No students matching "${searchText.trim()}".`
                      : 'No students found.'}
                  </li>
                ) : (
                  options.map((student, idx) => {
                    const isSelected = student.id === value;
                    const isActive = idx === activeIndex;
                    const label = formatStudentOption(student) || 'Unnamed student';
                    return (
                      <li
                        key={student.id}
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={isSelected}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectStudent(student);
                        }}
                        onMouseEnter={() => setActiveIndex(idx)}
                        className={cn(
                          'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors',
                          isActive
                            ? 'bg-cream-2 text-navy'
                            : isSelected
                              ? 'bg-cream text-navy'
                              : 'text-fk-ink hover:bg-cream-2/70'
                        )}
                      >
                        <span className="truncate font-medium">{label}</span>
                        {isSelected ? (
                          <CheckIcon className="h-3.5 w-3.5 shrink-0 text-gold-text" />
                        ) : null}
                      </li>
                    );
                  })
                )}
              </ul>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
