'use client';

import { Suspense, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { AttendanceReportTab } from '@/components/reports/AttendanceReportTab';
import { ExaminationsReportTab } from '@/components/reports/ExaminationsReportTab';
import { FeeCollectionReportTab } from '@/components/reports/FeeCollectionReportTab';
import { FeeOutstandingReportTab } from '@/components/reports/FeeOutstandingReportTab';
import { REPORT_TABS, VALID_REPORT_TABS } from '@/components/reports/reports-helpers';
import { StudentsReportTab } from '@/components/reports/StudentsReportTab';
import { useSession } from '@/lib/auth/use-session';
import { hasAnyRole } from '@/lib/portals';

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
  const tabRefs = useRef([]);

  const rawTab = searchParams?.get('tab');
  const activeTab = rawTab && VALID_REPORT_TABS.has(rawTab) ? rawTab : 'students';

  function selectTab(tabId) {
    if (tabId === activeTab) return;
    router.replace(`/admin/reports?tab=${tabId}`, { scroll: false });
  }

  function handleTabKeyDown(event, index) {
    let nextIndex = -1;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % REPORT_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + REPORT_TABS.length) % REPORT_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = REPORT_TABS.length - 1;
    }
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextTab = REPORT_TABS[nextIndex];
    tabRefs.current[nextIndex]?.focus();
    selectTab(nextTab.id);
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
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <div className="overflow-x-auto">
            <div
              role="tablist"
              aria-label="Report categories"
              className="flex w-max min-w-full items-center gap-1 border-b border-fk-border"
            >
              {REPORT_TABS.map((tab, index) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[index] = el;
                    }}
                    id={`report-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls={`report-tabpanel-${tab.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => selectTab(tab.id)}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                    className={
                      isSelected
                        ? '-mb-px whitespace-nowrap border-b-2 border-fk-blue px-3.5 py-2.5 text-xs font-semibold text-fk-blue transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-fk-blue sm:text-sm'
                        : '-mb-px whitespace-nowrap border-b-2 border-transparent px-3.5 py-2.5 text-xs font-medium text-fk-muted transition-colors hover:border-fk-border hover:text-fk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-fk-blue sm:text-sm'
                    }
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            id={`report-tabpanel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`report-tab-${activeTab}`}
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
