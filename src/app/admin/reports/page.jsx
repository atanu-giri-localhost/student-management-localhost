'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalTabs } from '@/components/layout/portal-tabs';
import { AttendanceReportTab } from '@/components/reports/AttendanceReportTab';
import { ExaminationsReportTab } from '@/components/reports/ExaminationsReportTab';
import { FeeCollectionReportTab } from '@/components/reports/FeeCollectionReportTab';
import { FeeOutstandingReportTab } from '@/components/reports/FeeOutstandingReportTab';
import { REPORT_TABS, VALID_REPORT_TABS } from '@/components/reports/reports-helpers';
import { StudentsReportTab } from '@/components/reports/StudentsReportTab';
import { useSession } from '@/lib/auth/use-session';
import { hasAnyRole } from '@/lib/portals';

const REPORT_PORTAL_TABS = REPORT_TABS.map((tab) => ({
  key: tab.id,
  label: tab.label,
}));

function AdminReportsContent() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'admin' });

  const router = useRouter();
  const searchParams = useSearchParams();

  const rawTab = searchParams?.get('tab');
  const activeTab = rawTab && VALID_REPORT_TABS.has(rawTab) ? rawTab : 'students';

  function selectTab(tabId) {
    if (tabId === activeTab) return;
    router.replace(`/admin/reports?tab=${tabId}`, { scroll: false });
  }

  if (loading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner
          title="Session check failed"
          message={errorMsg || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Reports"
      activePath="/admin/reports"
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
        targetPortalKey="admin"
        targetPortalLabel="Admin"
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
        restrictedMessage="Administrative reports and CSV exports are restricted to institute administrators."
      >
        <div className="space-y-5 lg:space-y-6">
          <PageHeader
            title="Reports"
            description="Filter and download CSV reports for students, attendance, examinations, and fee ledgers."
          />

          <PortalTabs
            tabs={REPORT_PORTAL_TABS}
            activeKey={activeTab}
            onChange={selectTab}
            ariaLabel="Report categories"
          />

          <div
            id={`report-tabpanel-${activeTab}`}
            role="tabpanel"
          >
            {activeTab === 'students' ? <StudentsReportTab /> : null}
            {activeTab === 'attendance' ? <AttendanceReportTab /> : null}
            {activeTab === 'examinations' ? <ExaminationsReportTab /> : null}
            {activeTab === 'collection' ? <FeeCollectionReportTab /> : null}
            {activeTab === 'outstanding' ? <FeeOutstandingReportTab /> : null}
          </div>
        </div>
      </PortalRoleGuard>
    </PortalShell>
  );
}

export default function AdminReportsPage() {
  return (
    <Suspense
      fallback={
        <PageContainer size="wide" padding="default">
          <LoadingSkeleton rows={4} />
        </PageContainer>
      }
    >
      <AdminReportsContent />
    </Suspense>
  );
}
