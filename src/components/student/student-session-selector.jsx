'use client';

import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { apiFetch } from '@/lib/http/api-client';

/**
 * Loads the authenticated student's enrollment history across academic sessions
 * and manages the selected academicSessionId (defaulting to the active session).
 *
 * @param {string | null} studentId
 * @param {boolean} enabled
 */
export function useStudentSessions(studentId, enabled = true) {
  const [enrollments, setEnrollments] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !studentId) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const [enrRes, sessRes, clsRes] = await Promise.all([
          apiFetch(`/api/v1/students/${studentId}/enrollments?page=1&pageSize=50`),
          apiFetch('/api/v1/academic-sessions?page=1&pageSize=100'),
          apiFetch('/api/v1/classes?page=1&pageSize=100'),
        ]);
        if (cancelled) return;

        const sessionMap = new Map(
          (Array.isArray(sessRes?.data) ? sessRes.data : []).map((s) => [s.id, s])
        );
        const classMap = new Map(
          (Array.isArray(clsRes?.data) ? clsRes.data : []).map((c) => [c.id, c])
        );

        const enriched = (Array.isArray(enrRes?.data) ? enrRes.data : []).map((e) => {
          const sess = sessionMap.get(e.academicSessionId);
          const cls = classMap.get(e.classId);
          return {
            ...e,
            sessionName: sess?.name || e.academicSessionId,
            isActiveSession: Boolean(sess?.isActive),
            classLabel: cls ? `${cls.name}${cls.section ? ` - ${cls.section}` : ''}` : e.classId,
          };
        });

        setEnrollments(enriched);
        setSelectedSessionId((prev) => {
          if (prev && enriched.some((e) => e.academicSessionId === prev)) return prev;
          const active =
            enriched.find((e) => e.isActiveSession && e.enrollmentStatus === 'ACTIVE') ||
            enriched.find((e) => e.enrollmentStatus === 'ACTIVE') ||
            enriched[0];
          return active?.academicSessionId || '';
        });
      } catch {
        if (!cancelled) setEnrollments([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [studentId, enabled]);

  const selectedEnrollment = useMemo(
    () => enrollments.find((e) => e.academicSessionId === selectedSessionId) || null,
    [enrollments, selectedSessionId]
  );

  return {
    enrollments,
    selectedSessionId,
    setSelectedSessionId,
    selectedEnrollment,
    loading,
  };
}

/**
 * Compact Academic Session Switcher bar for Student Portal pages.
 */
export function StudentSessionSelector({
  enrollments,
  selectedSessionId,
  onChange,
  selectedEnrollment,
}) {
  if (!enrollments || enrollments.length === 0) return null;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
        <span className="font-semibold text-slate-800 dark:text-slate-100">Academic Session:</span>
        {selectedEnrollment ? (
          <>
            <span>{selectedEnrollment.classLabel}</span>
            <span>· Roll {selectedEnrollment.rollNumber || '—'}</span>
            <Badge variant={selectedEnrollment.enrollmentStatus === 'ACTIVE' ? 'success' : 'default'}>
              {selectedEnrollment.enrollmentStatus}
            </Badge>
          </>
        ) : null}
      </div>
      <Select
        aria-label="Select academic session"
        value={selectedSessionId}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-full text-xs sm:w-64"
      >
        {enrollments.map((e) => (
          <option key={e.id} value={e.academicSessionId}>
            {e.sessionName} — {e.classLabel} ({e.enrollmentStatus})
          </option>
        ))}
      </Select>
    </div>
  );
}
