'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : status === 'LEFT' ? 'danger' : 'default';
}

const EMPTY_FORM = {
  linkExisting: false,
  phone: '',
  email: '',
  employeeCode: '',
  fullName: '',
  qualification: '',
  specialization: '',
  joiningDate: new Date().toISOString().slice(0, 10),
  employmentStatus: 'ACTIVE',
};

function RegisterTeacherDialog({ open, onClose, onCreated, isSuperAdmin }) {
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, linkExisting: !isSuperAdmin }));
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const phone = form.phone.trim();
    const profilePayload = {
      employeeCode: form.employeeCode.trim(),
      fullName: form.fullName.trim(),
      qualification: form.qualification.trim() || null,
      specialization: form.specialization.trim() || null,
      joiningDate: form.joiningDate,
      employmentStatus: form.employmentStatus,
    };

    try {
      if (form.linkExisting || !isSuperAdmin) {
        await submit('/api/v1/teachers', {
          ...profilePayload,
          loginPhone: phone,
        });
      } else {
        let userId = null;
        try {
          const userRes = await submit('/api/v1/users', {
            phone,
            email: form.email.trim() || null,
            roles: ['TEACHER'],
            isActive: true,
          });
          userId = userRes?.data?.id ?? null;
        } catch (err) {
          if (err?.status !== 409) {
            throw err;
          }
        }

        await submit(
          '/api/v1/teachers',
          userId ? { ...profilePayload, userId } : { ...profilePayload, loginPhone: phone }
        );
      }

      setForm({ ...EMPTY_FORM, linkExisting: !isSuperAdmin });
      onCreated();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  const linkingExisting = form.linkExisting || !isSuperAdmin;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Register Teacher"
      description="Create a teacher profile linked to a new or existing registered user phone."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}

        {isSuperAdmin ? (
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.linkExisting}
              onChange={(e) => set('linkExisting', e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            Link to existing registered user (by phone)
          </label>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Links to an existing login account by phone. Ask a Super Admin to create new user accounts or grant the TEACHER role first.
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="tphone">{linkingExisting ? 'Existing Login Phone' : 'Phone (login)'}</Label>
            <Input id="tphone" value={form.phone} onChange={(e) => set('phone', e.target.value)} required placeholder="+91…" />
          </div>
          {!linkingExisting ? (
            <div className="space-y-1.5">
              <Label htmlFor="temail">Email</Label>
              <Input id="temail" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="ecode">Employee Code</Label>
            <Input id="ecode" value={form.employeeCode} onChange={(e) => set('employeeCode', e.target.value)} required placeholder="TCH-001" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tfn">Full Name</Label>
            <Input id="tfn" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tq">Qualification</Label>
            <Input id="tq" value={form.qualification} onChange={(e) => set('qualification', e.target.value)} placeholder="M.Sc. Mathematics" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ts">Specialization</Label>
            <Input id="ts" value={form.specialization} onChange={(e) => set('specialization', e.target.value)} placeholder="Mathematics" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tjd">Joining Date</Label>
            <Input id="tjd" type="date" value={form.joiningDate} onChange={(e) => set('joiningDate', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tes">Employment Status</Label>
            <Select id="tes" value={form.employmentStatus} onChange={(e) => set('employmentStatus', e.target.value)}>
              <option>ACTIVE</option>
              <option>INACTIVE</option>
              <option>LEFT</option>
            </Select>
          </div>
        </div>

        {linkingExisting ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ensure the target user holds the TEACHER role in Users &amp; Admins to access the Teacher portal.
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Registering…' : 'Register Teacher'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function QuickAssignDialog({ teacher, sessions, classes, subjects, onClose, onAssigned }) {
  const activeSession = sessions.find((s) => s.isActive) || sessions[0] || null;
  const [academicSessionId, setAcademicSessionId] = useState(activeSession?.id || '');
  const [selectedClassIds, setSelectedClassIds] = useState(() =>
    classes[0]?.id ? [classes[0].id] : []
  );
  const [selectedSubjectIds, setSelectedSubjectIds] = useState(() =>
    subjects[0]?.id ? [subjects[0].id] : []
  );
  const [classSearch, setClassSearch] = useState('');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [responsibilityCategory, setResponsibilityCategory] = useState('REGULAR_TEACHER');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter((c) =>
      `${c.name || ''} ${c.section || ''}`.toLowerCase().includes(q)
    );
  }, [classes, classSearch]);

  const filteredSubjects = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter((sub) =>
      `${sub.code || ''} ${sub.name || ''}`.toLowerCase().includes(q)
    );
  }, [subjects, subjectSearch]);

  function toggleId(setter, id) {
    setter((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function selectAllFiltered(setter, items) {
    const ids = items.map((item) => item.id);
    setter((prev) => Array.from(new Set([...prev, ...ids])));
  }

  function clearFiltered(setter, items) {
    const removeSet = new Set(items.map((item) => item.id));
    setter((prev) => prev.filter((id) => !removeSet.has(id)));
  }

  const totalPairs = selectedClassIds.length * selectedSubjectIds.length;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!teacher?.id || totalPairs === 0) return;
    setLoading(true);
    setErrorMsg('');

    let created = 0;
    let skipped = 0;
    let firstError = '';

    for (const classId of selectedClassIds) {
      for (const subjectId of selectedSubjectIds) {
        try {
          await apiFetch('/api/v1/teacher-assignments', {
            method: 'POST',
            body: JSON.stringify({
              teacherProfileId: teacher.id,
              academicSessionId,
              classId,
              subjectId,
              responsibilityCategory,
            }),
          });
          created += 1;
        } catch (err) {
          if (err?.status === 409) {
            skipped += 1;
          } else if (!firstError) {
            firstError = err?.message || 'Unable to create one or more assignments.';
          }
        }
      }
    }

    setLoading(false);

    if (firstError) {
      if (created > 0) {
        onAssigned({ created, skipped });
      }
      setErrorMsg(
        created > 0
          ? `${firstError} (${created} created, ${skipped} already existed)`
          : firstError
      );
      return;
    }

    onAssigned({ created, skipped });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Assign Classes & Subjects — ${teacher.fullName}`}
      description="Checkmark one or more classes and subjects to create session-scoped assignments."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="qa-session">Academic Session</Label>
            <Select id="qa-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)} required>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}{s.isActive ? ' (Active)' : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="qa-role">Responsibility</Label>
            <Select
              id="qa-role"
              value={responsibilityCategory}
              onChange={(e) => setResponsibilityCategory(e.target.value)}
              required
            >
              <option value="REGULAR_TEACHER">REGULAR_TEACHER</option>
              <option value="CLASS_TEACHER">CLASS_TEACHER</option>
            </Select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <Label>Classes ({selectedClassIds.length}/{classes.length})</Label>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => selectAllFiltered(setSelectedClassIds, filteredClasses)}
                  className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => clearFiltered(setSelectedClassIds, filteredClasses)}
                  className="font-medium text-slate-500 hover:underline dark:text-slate-400"
                >
                  Clear
                </button>
              </div>
            </div>
            <Input
              value={classSearch}
              onChange={(e) => setClassSearch(e.target.value)}
              placeholder="Filter classes…"
              aria-label="Filter classes"
            />
            <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {filteredClasses.length === 0 ? (
                <p className="py-2 text-xs text-slate-500 dark:text-slate-400">No matching classes.</p>
              ) : (
                filteredClasses.map((c) => (
                  <label
                    key={c.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60"
                  >
                    <input
                      type="checkbox"
                      checked={selectedClassIds.includes(c.id)}
                      onChange={() => toggleId(setSelectedClassIds, c.id)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>{c.name}{c.section ? ` - ${c.section}` : ''}</span>
                  </label>
                ))
              )}
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <Label>Subjects ({selectedSubjectIds.length}/{subjects.length})</Label>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => selectAllFiltered(setSelectedSubjectIds, filteredSubjects)}
                  className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => clearFiltered(setSelectedSubjectIds, filteredSubjects)}
                  className="font-medium text-slate-500 hover:underline dark:text-slate-400"
                >
                  Clear
                </button>
              </div>
            </div>
            <Input
              value={subjectSearch}
              onChange={(e) => setSubjectSearch(e.target.value)}
              placeholder="Filter subjects…"
              aria-label="Filter subjects"
            />
            <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {filteredSubjects.length === 0 ? (
                <p className="py-2 text-xs text-slate-500 dark:text-slate-400">No matching subjects.</p>
              ) : (
                filteredSubjects.map((sub) => (
                  <label
                    key={sub.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60"
                  >
                    <input
                      type="checkbox"
                      checked={selectedSubjectIds.includes(sub.id)}
                      onChange={() => toggleId(setSelectedSubjectIds, sub.id)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>{sub.code} — {sub.name}</span>
                  </label>
                ))
              )}
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Selected: <span className="font-medium text-slate-700 dark:text-slate-200">{selectedClassIds.length}</span> class(es) ×{' '}
          <span className="font-medium text-slate-700 dark:text-slate-200">{selectedSubjectIds.length}</span> subject(s) ={' '}
          <span className="font-medium text-slate-700 dark:text-slate-200">{totalPairs}</span> assignment(s). Existing duplicates are skipped automatically.
        </p>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !academicSessionId || totalPairs === 0}>
            {loading ? 'Assigning…' : `Create ${totalPairs || ''} Assignment${totalPairs === 1 ? '' : 's'}`}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export default function AdminTeachersPage() {
  const {
    sessionData,
    loading: sessionLoading,
    errorMsg: sessionError,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  const [filters, setFilters] = useState({ employmentStatus: '' });
  const list = usePaginatedList(isAuthorized ? '/api/v1/teachers' : null, {
    search: true,
    pageSize: 25,
    filters,
  });
  const totalLookup = useApiList(isAuthorized ? '/api/v1/teachers?pageSize=1' : null);
  const activeLookup = useApiList(isAuthorized ? '/api/v1/teachers?employmentStatus=ACTIVE&pageSize=1' : null);
  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const subjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);
  const assignmentsLookup = useApiList(isAuthorized ? '/api/v1/teacher-assignments?pageSize=1' : null);

  const teachers = list.data;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState(null);
  const { toast, showToast, clearToast } = useToastState();

  if (sessionLoading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
    );
  }

  const totalTeachers = totalLookup.total;
  const activeTeachers = activeLookup.total;
  const inactiveOrLeft = Math.max(0, totalTeachers - activeTeachers);

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Teachers"
      activePath="/admin/teachers"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      {!isAuthorized ? (
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
          targetPortalKey="admin"
          targetPortalLabel="Admin"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Teacher management is restricted to institute administrators."
        />
      ) : (
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader className="hidden sm:flex" title="Teachers" description="Manage faculty profiles, photos, and session-scoped class/subject assignments." />
            <Button onClick={() => setDialogOpen(true)} className="shrink-0">Register Teacher</Button>
          </div>

          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
            <StatCard title="Total Teachers" value={totalLookup.loading ? '—' : totalTeachers} subtitle="Faculty profiles" />
            <StatCard title="Active Faculty" value={activeLookup.loading ? '—' : activeTeachers} subtitle="Currently teaching" />
            <StatCard title="Inactive / Left" value={totalLookup.loading || activeLookup.loading ? '—' : inactiveOrLeft} subtitle="Non-active status" />
            <StatCard title="Assignments" value={assignmentsLookup.loading ? '—' : assignmentsLookup.total} subtitle="Across sessions" />
          </div>

          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Faculty Directory</CardTitle>
              <CardDescription>Click a teacher name to edit profile, upload R2 photo, or manage class/subject assignments.</CardDescription>
            </CardHeader>
            <ListControls
              filters={
                <Select
                  value={filters.employmentStatus}
                  onChange={(e) => setFilters((f) => ({ ...f, employmentStatus: e.target.value }))}
                  className="h-9 w-full sm:w-44"
                  aria-label="Filter by employment status"
                >
                  <option value="">All statuses</option>
                  <option>ACTIVE</option>
                  <option>INACTIVE</option>
                  <option>LEFT</option>
                </Select>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search by name or employee code…"
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={list.loading}
              showPagination={false}
            />
            <CardContent className="p-0">
              {list.loading ? (
                <div className="p-4"><LoadingSkeleton rows={4} /></div>
              ) : list.errorMsg ? (
                <div className="p-4"><ErrorBanner title="Could not load teachers" message={list.errorMsg} onRetry={list.reload} /></div>
              ) : teachers.length === 0 ? (
                <div className="p-4">
                  <EmptyState variant="plain" title="No teachers found" description="Teacher profiles will appear here once they are created." />
                </div>
              ) : (
                <Table variant="plain">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee Code</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Qualification</TableHead>
                      <TableHead>Specialization</TableHead>
                      <TableHead>Joining Date</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {teachers.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">{t.employeeCode}</TableCell>
                        <TableCell className="font-medium text-slate-900 dark:text-slate-100">
                          <Link href={`/admin/teachers/${t.id}`} className="hover:text-blue-600 hover:underline dark:hover:text-blue-400">
                            {t.fullName}
                          </Link>
                        </TableCell>
                        <TableCell>{t.qualification || '—'}</TableCell>
                        <TableCell>{t.specialization || '—'}</TableCell>
                        <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">{t.joiningDate || '—'}</TableCell>
                        <TableCell><Badge variant={statusVariant(t.employmentStatus)}>{t.employmentStatus}</Badge></TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={sessions.data.length === 0 || classes.data.length === 0 || subjects.data.length === 0}
                              onClick={() => setAssignTarget(t)}
                            >
                              Assign
                            </Button>
                            <Link
                              href={`/admin/teachers/${t.id}`}
                              className="inline-flex h-8 items-center rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:text-slate-200"
                            >
                              Manage
                            </Link>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
            <div className="border-t border-slate-100 px-4 py-3 lg:px-5 dark:border-slate-700">
              <ListPagination
                page={list.page}
                totalPages={list.totalPages}
                total={list.total}
                pageSize={list.pageSize}
                onPageChange={list.setPage}
                loading={list.loading}
              />
            </div>
          </Card>
        </div>
      )}

      {dialogOpen ? (
        <RegisterTeacherDialog
          key={isSuperAdmin ? 'sa' : 'ca'}
          open
          onClose={() => setDialogOpen(false)}
          onCreated={() => {
            list.reload();
            totalLookup.reload();
            activeLookup.reload();
            showToast({
              variant: 'success',
              title: 'Teacher registered',
              message: 'Open Manage on the teacher row to upload photo and assign classes.',
            });
          }}
          isSuperAdmin={isSuperAdmin}
        />
      ) : null}

      {assignTarget ? (
        <QuickAssignDialog
          teacher={assignTarget}
          sessions={sessions.data}
          classes={classes.data}
          subjects={subjects.data}
          onClose={() => setAssignTarget(null)}
          onAssigned={({ created, skipped }) => {
            assignmentsLookup.reload();
            showToast({
              variant: 'success',
              title: 'Assignments updated',
              message: `${created} assignment(s) created for ${assignTarget.fullName}${skipped ? `, ${skipped} already existed` : ''}.`,
            });
          }}
        />
      ) : null}
    </PortalShell>
  );
}
