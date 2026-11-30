'use client';

import { useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const POLICY_BASELINES = [
  {
    code: 'OD-01',
    title: 'Admin Role Separation',
    summary: 'User/role management, session revocation, payment reversals, and settings edits are restricted to Super Admin.',
  },
  {
    code: 'OD-02',
    title: 'WhatsApp OTP Auth',
    summary: 'Passwordless 6-digit OTP with 5-minute TTL, max 3 attempts, 60s phone cooldown, and 5/hour IP rate limiting.',
  },
  {
    code: 'OD-07 / OD-15',
    title: 'Historical Retention',
    summary: 'Students, enrollments, attendance, marks, invoices, payments, and receipts use ON DELETE RESTRICT with lifecycle archival.',
  },
  {
    code: 'OD-08',
    title: 'Dual Attendance & Locks',
    summary: 'Daily and period registers remain segregated; post-24h edits require an Admin override.',
  },
  {
    code: 'OD-10 / OD-11',
    title: 'Integer Paise Ledger',
    summary: 'All INR amounts are integer paise; payments, allocations, receipts, adjustments, and full-only reversals run atomically.',
  },
  {
    code: 'OD-13 / OD-14',
    title: 'D1 Modularity & Backups',
    summary: '7 domain D1 bindings with <=250 batch statement limits and daily D1 backup/Time Travel recovery targets.',
  },
];

export default function AdminSettingsPage() {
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

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [settings, setSettings] = useState(null);
  const [diagnostics, setDiagnostics] = useState(null);
  const [health, setHealth] = useState({ ok: false, bindings: 0, errorMsg: '' });

  const [form, setForm] = useState({
    instituteName: '',
    tagline: '',
    defaultDueDayOfMonth: '10',
    supportPhone: '',
    supportEmail: '',
    address: '',
  });
  const [saveSuccess, setSaveSuccess] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const { submit, loading: saving, errorMsg: saveError } = useApiSubmit('PATCH');

  function loadSettings() {
    if (!isAuthorized) return;
    setLoading(true);
    setLoadError('');
    setReloadTick((t) => t + 1);
  }

  useEffect(() => {
    if (!isAuthorized) return undefined;
    let cancelled = false;

    Promise.allSettled([
      apiFetch('/api/v1/admin/settings'),
      apiFetch('/api/v1/health'),
    ]).then(([settingsRes, healthRes]) => {
      if (cancelled) return;

      if (settingsRes.status === 'fulfilled') {
        const s = settingsRes.value?.data?.settings ?? null;
        const d = settingsRes.value?.data?.diagnostics ?? null;
        setSettings(s);
        setDiagnostics(d);
        if (s) {
          setForm({
            instituteName: s.instituteName || '',
            tagline: s.tagline || '',
            defaultDueDayOfMonth: String(s.defaultDueDayOfMonth ?? 10),
            supportPhone: s.supportPhone || '',
            supportEmail: s.supportEmail || '',
            address: s.address || '',
          });
        }
        setLoadError('');
      } else {
        setLoadError(settingsRes.reason?.message || 'Unable to load institute settings.');
      }

      if (healthRes.status === 'fulfilled') {
        setHealth({
          ok: healthRes.value?.data?.status === 'ok',
          bindings: healthRes.value?.data?.checkedBindings ?? 7,
          errorMsg: '',
        });
      } else {
        setHealth({
          ok: false,
          bindings: 0,
          errorMsg: healthRes.reason?.message || 'Health probe failed.',
        });
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [isAuthorized, reloadTick]);

  function setField(field, value) {
    setSaveSuccess('');
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!isSuperAdmin) return;
    setSaveSuccess('');
    try {
      const dueDay = Number.parseInt(form.defaultDueDayOfMonth, 10);
      const res = await submit('/api/v1/admin/settings', {
        instituteName: form.instituteName.trim(),
        tagline: form.tagline.trim() || null,
        defaultDueDayOfMonth: Number.isFinite(dueDay) ? dueDay : 10,
        supportPhone: form.supportPhone.trim() || null,
        supportEmail: form.supportEmail.trim() || null,
        address: form.address.trim() || null,
      });
      const updated = res?.data?.settings ?? null;
      if (updated) {
        setSettings(updated);
      }
      if (res?.data?.diagnostics) {
        setDiagnostics(res.data.diagnostics);
      }
      setSaveSuccess('Institute settings saved.');
    } catch {
      /* error shown inline */
    }
  }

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
        <ErrorBanner
          title="Session check failed"
          message={sessionError || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
    );
  }

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Institute Settings"
      activePath="/admin/settings"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <PortalRoleGuard
        sessionData={sessionData}
        allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader
              title="Institute Settings & Diagnostics"
              description={
                isSuperAdmin
                  ? 'Configure institutional metadata, billing defaults, and inspect 7-D1 runtime diagnostics.'
                  : 'Read-only institute settings and runtime diagnostics (editing restricted to Super Admin).'
              }
              className="mb-0 hidden flex-1 border-b-0 pb-0 sm:flex"
            />
            <Button variant="outline" size="sm" onClick={loadSettings} disabled={loading}>
              Refresh
            </Button>
          </div>

          {loading ? (
            <LoadingSkeleton rows={6} />
          ) : loadError ? (
            <ErrorBanner title="Could not load settings" message={loadError} onRetry={loadSettings} />
          ) : (
            <>
              <div className="grid gap-3.5 sm:gap-6 lg:grid-cols-12 lg:items-start">
                <Card className="lg:col-span-7">
                  <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <CardTitle>Institute Profile &amp; Billing Defaults</CardTitle>
                        <CardDescription>
                          {settings?.updatedAt
                            ? `Last updated ${settings.updatedAt.slice(0, 19).replace('T', ' ')}`
                            : 'Organization details and monthly due-date defaults'}
                        </CardDescription>
                      </div>
                      <Badge variant={isSuperAdmin ? 'info' : 'default'} className="w-fit shrink-0">
                        {isSuperAdmin ? 'Super Admin Editable' : 'Read Only'}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {saveError ? (
                      <div className="mb-4">
                        <ErrorBanner title="Could not update settings" message={saveError} />
                      </div>
                    ) : null}
                    {saveSuccess ? (
                      <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                        {saveSuccess}
                      </p>
                    ) : null}

                    <form onSubmit={handleSave} className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="set-name">Institute Name</Label>
                          <Input
                            id="set-name"
                            value={form.instituteName}
                            onChange={(e) => setField('instituteName', e.target.value)}
                            disabled={!isSuperAdmin}
                            required
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="set-tagline">Tagline</Label>
                          <Input
                            id="set-tagline"
                            value={form.tagline}
                            onChange={(e) => setField('tagline', e.target.value)}
                            disabled={!isSuperAdmin}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="set-due-day">Default Monthly Due Day (1–28)</Label>
                          <Input
                            id="set-due-day"
                            type="number"
                            min={1}
                            max={28}
                            value={form.defaultDueDayOfMonth}
                            onChange={(e) => setField('defaultDueDayOfMonth', e.target.value)}
                            disabled={!isSuperAdmin}
                            required
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="set-phone">Support Phone</Label>
                          <Input
                            id="set-phone"
                            value={form.supportPhone}
                            onChange={(e) => setField('supportPhone', e.target.value)}
                            disabled={!isSuperAdmin}
                            placeholder="+91…"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="set-email">Support Email</Label>
                          <Input
                            id="set-email"
                            type="email"
                            value={form.supportEmail}
                            onChange={(e) => setField('supportEmail', e.target.value)}
                            disabled={!isSuperAdmin}
                          />
                        </div>
                        <div className="space-y-1.5 sm:col-span-2">
                          <Label htmlFor="set-address">Institute Address</Label>
                          <Input
                            id="set-address"
                            value={form.address}
                            onChange={(e) => setField('address', e.target.value)}
                            disabled={!isSuperAdmin}
                          />
                        </div>
                      </div>

                      {isSuperAdmin ? (
                        <div className="flex justify-end pt-2">
                          <Button type="submit" disabled={saving}>
                            {saving ? 'Saving…' : 'Save Settings'}
                          </Button>
                        </div>
                      ) : null}
                    </form>
                  </CardContent>
                </Card>

                <Card className="lg:col-span-5">
                  <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                    <CardTitle>Live 7-D1 Health &amp; Runtime Diagnostics</CardTitle>
                    <CardDescription>Worker bindings and non-secret runtime environment status.</CardDescription>
                  </CardHeader>
                  <CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4 lg:grid-cols-2 lg:gap-3">
                    <div className="min-w-0 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">7-D1 Readiness</p>
                      <Badge variant={health.ok ? 'success' : 'danger'} className="mt-1.5">
                        {health.ok ? `Connected (${health.bindings} D1s)` : 'Degraded'}
                      </Badge>
                      {health.errorMsg ? (
                        <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{health.errorMsg}</p>
                      ) : null}
                    </div>
                    <div className="min-w-0 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">WhatsApp Provider</p>
                      <p className="mt-1.5 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {diagnostics?.whatsappProvider || '—'}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {diagnostics?.ogensyncBaseUrl || '—'}
                      </p>
                    </div>
                    <div className="min-w-0 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Default Session</p>
                      <p className="mt-1.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
                        {diagnostics?.defaultAcademicSession?.name ||
                          diagnostics?.defaultAcademicSession ||
                          'Not configured'}
                      </p>
                    </div>
                    <div className="min-w-0 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Environment</p>
                      <p className="mt-1.5 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {diagnostics?.environment || 'development'}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                  <CardTitle>Policy &amp; Retention Baseline (OD-01 – OD-15)</CardTitle>
                  <CardDescription>Enforced architecture and stakeholder governance rules.</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2 px-3.5 py-3 sm:grid-cols-3 sm:gap-3 sm:px-5 sm:py-4">
                  {POLICY_BASELINES.map((item) => (
                    <div key={item.code} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.title}</span>
                        <span className="w-fit shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">{item.code}</span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {item.summary}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </PortalRoleGuard>
    </PortalShell>
  );
}
