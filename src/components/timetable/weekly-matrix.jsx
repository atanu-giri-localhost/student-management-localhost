'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils';

const BASE_DAYS = [
  { dayOfWeek: 1, label: 'Mon' },
  { dayOfWeek: 2, label: 'Tue' },
  { dayOfWeek: 3, label: 'Wed' },
  { dayOfWeek: 4, label: 'Thu' },
  { dayOfWeek: 5, label: 'Fri' },
  { dayOfWeek: 6, label: 'Sat' },
];
const SUNDAY = { dayOfWeek: 7, label: 'Sun' };

const COLOR_PALETTE = [
  'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200',
  'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  'border-purple-200 bg-purple-50 text-purple-800 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-200',
  'border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-200',
  'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
  'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200',
  'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200',
];

function colorForSubjectKey(key) {
  if (!key) return COLOR_PALETTE[0];
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return COLOR_PALETTE[hash % COLOR_PALETTE.length];
}

function dayLabelToNumber(label) {
  const idx = BASE_DAYS.findIndex((d) => d.label === label);
  if (idx >= 0) return idx + 1;
  if (label === 'Sun') return 7;
  return null;
}

function normalizeSlots(slots, schedule, { subjectMap, teacherMap, classMap, roomMap }) {
  const list = [];

  if (Array.isArray(slots) && slots.length > 0) {
    for (const raw of slots) {
      const subMeta = subjectMap?.[raw.subjectId];
      const subjectName =
        raw.subject?.name ||
        raw.subjectName ||
        (typeof subMeta === 'string' ? subMeta : subMeta?.name) ||
        raw.subjectId;
      const subjectCode =
        raw.subject?.code ||
        raw.subjectCode ||
        (typeof subMeta === 'object' ? subMeta?.code : null) ||
        null;

      const teacherMeta = teacherMap?.[raw.teacherProfileId];
      const teacherName =
        raw.teacher?.fullName ||
        raw.teacherName ||
        (typeof teacherMeta === 'string' ? teacherMeta : teacherMeta?.fullName) ||
        raw.teacherProfileId ||
        null;

      const classMeta = classMap?.[raw.classId];
      const classLabel =
        raw.classInfo
          ? `${raw.classInfo.name}${raw.classInfo.section ? ` - ${raw.classInfo.section}` : ''}`
          : classMeta || null;

      const roomMeta = raw.roomId ? roomMap?.[raw.roomId] : null;
      const roomName =
        raw.roomName ||
        (typeof roomMeta === 'string' ? roomMeta : roomMeta?.name) ||
        raw.roomId ||
        null;

      list.push({
        id: raw.id || `${raw.dayOfWeek}-${raw.periodNumber}-${raw.subjectId}-${list.length}`,
        raw,
        dayOfWeek: Number(raw.dayOfWeek),
        periodNumber: Number(raw.periodNumber),
        startTime: raw.startTime || null,
        endTime: raw.endTime || null,
        subjectName,
        subjectCode,
        teacherProfileId: raw.teacherProfileId || null,
        teacherName,
        classId: raw.classId || null,
        classLabel,
        roomId: raw.roomId || null,
        roomName,
        warnings: Array.isArray(raw.warnings) ? raw.warnings : raw.warning ? [raw.warning] : [],
      });
    }
    return list;
  }

  if (schedule && typeof schedule === 'object') {
    for (const [key, entry] of Object.entries(schedule)) {
      const [dayStr, periodStr] = key.split('-');
      const dayOfWeek = dayLabelToNumber(dayStr);
      const periodNumber = Number.parseInt(periodStr, 10);
      if (!dayOfWeek || !Number.isFinite(periodNumber)) continue;

      const entries = Array.isArray(entry) ? entry : entry ? [entry] : [];
      for (const item of entries) {
        const isTimeOnlyTeacher =
          typeof item.teacher === 'string' && /^\d{2}:\d{2}[–-]\d{2}:\d{2}$/.test(item.teacher.trim());
        list.push({
          id: item.id || `${key}-${list.length}`,
          raw: item.raw || item,
          dayOfWeek,
          periodNumber,
          startTime: item.startTime || (isTimeOnlyTeacher ? item.teacher : null),
          endTime: item.endTime || null,
          subjectName: item.subject || 'Subject',
          subjectCode: item.subjectCode || null,
          teacherProfileId: item.teacherProfileId || null,
          teacherName: isTimeOnlyTeacher ? null : item.teacher || null,
          classId: item.classId || null,
          classLabel: item.classLabel || null,
          roomId: item.roomId || null,
          roomName: item.room || null,
          warnings: Array.isArray(item.warnings) ? item.warnings : item.warning ? [item.warning] : [],
        });
      }
    }
  }

  return list;
}

function timesOverlap(a, b) {
  if (a.periodNumber === b.periodNumber) return true;
  if (a.startTime && a.endTime && b.startTime && b.endTime) {
    return a.startTime < b.endTime && a.endTime > b.startTime;
  }
  return false;
}

/**
 * Weekly timetable grid matrix — Mon–Sat (plus Sun if present), dynamic periods,
 * subject code color accents, teacher/room labels, collision badges, and click hooks.
 *
 * @param {{
 *   slots?: Array<Record<string, unknown>>,
 *   schedule?: Record<string, { subject: string, subjectCode?: string, room?: string, teacher?: string } | Array<Record<string, unknown>>>,
 *   subjectMap?: Record<string, string | { name?: string, code?: string }>,
 *   teacherMap?: Record<string, string | { fullName?: string }>,
 *   classMap?: Record<string, string>,
 *   roomMap?: Record<string, string | { name?: string }>,
 *   externalWarningsBySlotId?: Record<string, string[]>,
 *   onSlotClick?: (slot: Record<string, unknown>) => void,
 *   onEmptyCellClick?: (cell: { dayOfWeek: number, dayLabel: string, periodNumber: number }) => void,
 *   className?: string,
 * }} props
 */
export function WeeklyMatrix({
  slots,
  schedule = {},
  subjectMap,
  teacherMap,
  classMap,
  roomMap,
  externalWarningsBySlotId,
  onSlotClick,
  onEmptyCellClick,
  className,
}) {
  const normalized = useMemo(
    () => normalizeSlots(slots, schedule, { subjectMap, teacherMap, classMap, roomMap }),
    [slots, schedule, subjectMap, teacherMap, classMap, roomMap]
  );

  const { days, periods, byCell, conflictsBySlotId } = useMemo(() => {
    const hasSunday = normalized.some((s) => s.dayOfWeek === 7);
    const activeDays = hasSunday ? [...BASE_DAYS, SUNDAY] : BASE_DAYS;
    const maxPeriod = normalized.reduce((max, s) => Math.max(max, s.periodNumber || 0), 8);
    const activePeriods = Array.from({ length: maxPeriod }, (_, i) => i + 1);

    const cellMap = new Map();
    const byDay = new Map();
    for (const slot of normalized) {
      const cellKey = `${slot.dayOfWeek}-${slot.periodNumber}`;
      if (!cellMap.has(cellKey)) cellMap.set(cellKey, []);
      cellMap.get(cellKey).push(slot);

      if (!byDay.has(slot.dayOfWeek)) byDay.set(slot.dayOfWeek, []);
      byDay.get(slot.dayOfWeek).push(slot);
    }

    const conflictMap = new Map();
    const addWarning = (slotId, msg) => {
      if (!conflictMap.has(slotId)) conflictMap.set(slotId, []);
      const list = conflictMap.get(slotId);
      if (!list.includes(msg)) list.push(msg);
    };

    for (const slot of normalized) {
      for (const w of slot.warnings || []) {
        addWarning(slot.id, typeof w === 'string' ? w : w?.message || 'Schedule warning');
      }
      const ext = externalWarningsBySlotId?.[slot.id];
      if (Array.isArray(ext)) {
        for (const w of ext) addWarning(slot.id, w);
      }
    }

    for (const daySlots of byDay.values()) {
      for (let i = 0; i < daySlots.length; i += 1) {
        for (let j = i + 1; j < daySlots.length; j += 1) {
          const a = daySlots[i];
          const b = daySlots[j];
          if (!timesOverlap(a, b)) continue;

          if (a.classId && b.classId && a.classId === b.classId) {
            addWarning(a.id, 'Class overlap');
            addWarning(b.id, 'Class overlap');
          } else if (a.periodNumber === b.periodNumber && !a.classId && !b.classId) {
            addWarning(a.id, 'Slot overlap');
            addWarning(b.id, 'Slot overlap');
          }
          if (a.teacherProfileId && b.teacherProfileId && a.teacherProfileId === b.teacherProfileId) {
            addWarning(a.id, 'Teacher conflict');
            addWarning(b.id, 'Teacher conflict');
          }
          if (
            (a.roomId && b.roomId && a.roomId === b.roomId) ||
            (!a.roomId && !b.roomId && a.roomName && b.roomName && a.roomName === b.roomName)
          ) {
            addWarning(a.id, 'Room overlap');
            addWarning(b.id, 'Room overlap');
          }
        }
      }
    }

    return {
      days: activeDays,
      periods: activePeriods,
      byCell: cellMap,
      conflictsBySlotId: conflictMap,
    };
  }, [normalized, externalWarningsBySlotId]);

  const colTemplate = days.length === 7 ? 'grid-cols-[56px_repeat(7,minmax(110px,1fr))]' : 'grid-cols-[56px_repeat(6,minmax(115px,1fr))]';

  return (
    <div className={cn('w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700', className)}>
      <div className="min-w-[740px]">
        <div className={cn('grid border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800', colTemplate)}>
          <div className="px-2 py-2 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">Period</div>
          {days.map((day) => (
            <div
              key={day.dayOfWeek}
              className="border-l border-slate-200 px-2 py-2 text-center text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
            >
              {day.label}
            </div>
          ))}
        </div>
        {periods.map((period) => {
          const periodSlots = normalized.filter((s) => s.periodNumber === period && s.startTime && s.endTime);
          const rangeStart = periodSlots.length > 0 ? periodSlots.map((s) => s.startTime).sort()[0] : null;
          const rangeEnd = periodSlots.length > 0 ? periodSlots.map((s) => s.endTime).sort().slice(-1)[0] : null;
          return (
          <div key={period} className={cn('grid border-b border-slate-100 last:border-b-0 dark:border-slate-800', colTemplate)}>
            <div className="flex flex-col items-center justify-center bg-slate-50 px-2 py-2 text-xs font-medium text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
              <span>P{period}</span>
              {rangeStart && rangeEnd ? (
                <span className="mt-0.5 font-mono text-[10px] opacity-80">{rangeStart}–{rangeEnd}</span>
              ) : null}
            </div>
            {days.map((day) => {
              const cellSlots = byCell.get(`${day.dayOfWeek}-${period}`) || [];
              return (
                <div
                  key={`${day.dayOfWeek}-${period}`}
                  className="flex flex-col gap-1 border-l border-slate-100 p-1.5 dark:border-slate-800"
                >
                  {cellSlots.length > 0 ? (
                    cellSlots.map((slot) => {
                      const warnings = conflictsBySlotId.get(slot.id) || [];
                      const colorClass = colorForSubjectKey(slot.subjectCode || slot.subjectName);
                      const timeText =
                        slot.startTime && slot.endTime
                          ? `${slot.startTime}–${slot.endTime}`
                          : slot.startTime || null;

                      const cardBody = (
                        <>
                          <div className="flex items-start justify-between gap-1">
                            <span className="font-semibold leading-tight">{slot.subjectName}</span>
                            {slot.subjectCode ? (
                              <span className="shrink-0 rounded bg-white/70 px-1 py-0.5 font-mono text-[10px] font-semibold dark:bg-slate-900/60">
                                {slot.subjectCode}
                              </span>
                            ) : null}
                          </div>
                          {slot.classLabel ? (
                            <div className="mt-0.5 text-[11px] font-medium opacity-90">{slot.classLabel}</div>
                          ) : null}
                          {slot.teacherName ? (
                            <div className="mt-0.5 truncate text-[11px] opacity-85">{slot.teacherName}</div>
                          ) : null}
                          {timeText || slot.roomName ? (
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[10px] opacity-80">
                              {timeText ? <span className="font-mono">{timeText}</span> : null}
                              {slot.roomName ? <span>· {slot.roomName}</span> : null}
                            </div>
                          ) : null}
                          {warnings.length > 0 ? (
                            <div className="mt-1 inline-flex items-center rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-200">
                              ⚠ {warnings.join(' · ')}
                            </div>
                          ) : null}
                        </>
                      );

                      if (onSlotClick) {
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            onClick={() => onSlotClick(slot.raw)}
                            className={cn(
                              'w-full rounded-lg border px-2 py-1.5 text-left text-xs transition-all hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600',
                              warnings.length > 0 && 'ring-1 ring-amber-400',
                              colorClass
                            )}
                          >
                            {cardBody}
                          </button>
                        );
                      }

                      return (
                        <div
                          key={slot.id}
                          className={cn(
                            'rounded-lg border px-2 py-1.5 text-xs',
                            warnings.length > 0 && 'ring-1 ring-amber-400',
                            colorClass
                          )}
                        >
                          {cardBody}
                        </div>
                      );
                    })
                  ) : onEmptyCellClick ? (
                    <button
                      type="button"
                      onClick={() =>
                        onEmptyCellClick({
                          dayOfWeek: day.dayOfWeek,
                          dayLabel: day.label,
                          periodNumber: period,
                        })
                      }
                      className="flex h-full min-h-[46px] w-full items-center justify-center rounded-lg border border-dashed border-slate-200 px-2 py-2 text-center text-xs text-slate-400 transition hover:border-blue-400 hover:bg-blue-50/40 hover:text-blue-600 dark:border-slate-700 dark:text-slate-500 dark:hover:border-blue-700 dark:hover:text-blue-400"
                    >
                      + Add
                    </button>
                  ) : (
                    <div className="flex h-full min-h-[46px] items-center justify-center rounded-lg border border-dashed border-slate-200 px-2 py-2 text-center text-xs text-slate-400 dark:border-slate-700 dark:text-slate-500">
                      Free
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          );
        })}
      </div>
    </div>
  );
}
