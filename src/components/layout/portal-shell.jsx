'use client';

import { useCallback, useState } from 'react';
import { BottomNav } from '@/components/layout/bottom-nav';
import {
  getBottomNavItemsForRole,
  getMobileDrawerItemsForRole,
  getNavItemsForRole,
} from '@/components/layout/nav-config';
import { PageContainer } from '@/components/layout/PageContainer';
import { RouteProgressBar } from '@/components/layout/RouteProgressBar';
import { Sidebar } from '@/components/layout/sidebar';
import { Topbar } from '@/components/layout/topbar';

/**
 * Shared desktop & mobile portal shell wrapper.
 *
 * Desktop: fixed left sidebar (w-60 lg:w-64) + sticky topbar + scrollable content.
 * Mobile: Top 5 bottom navigation dock (BottomNav) + optional slide-over drawer (Sidebar) for secondary links.
 *
 * @param {{
 *   roleName: string,
 *   roleLabel?: string,
 *   pageTitle: string,
 *   activePath?: string,
 *   userLabel?: string,
 *   onLogout?: () => void,
 *   topbarRightSlot?: import('react').ReactNode,
 *   children: import('react').ReactNode,
 * }} props
 */
export function PortalShell({
  roleName,
  roleLabel,
  pageTitle,
  activePath,
  userLabel,
  onLogout,
  topbarRightSlot,
  children,
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Keep Sidebar and BottomNav strictly locked to the current portal's roleName.
  const navItems = getNavItemsForRole(roleName);
  const bottomNavItems = getBottomNavItemsForRole(roleName);
  const mobileDrawerItems = getMobileDrawerItemsForRole(roleName);
  const hasMobileDrawerItems = mobileDrawerItems.length > 0;
  const pageTransitionKey = String(activePath || '').split('?')[0] || 'page';

  const handleCloseMobile = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  return (
    <div className="min-h-screen overflow-x-clip bg-fk-canvas text-fk-ink antialiased">
      <RouteProgressBar activePath={activePath} />
      <Sidebar
        items={navItems}
        mobileItems={mobileDrawerItems}
        activePath={activePath}
        roleLabel={roleLabel ?? roleName}
        openMobile={mobileMenuOpen && hasMobileDrawerItems}
        onCloseMobile={handleCloseMobile}
        onLogout={onLogout}
      />

      <div className="flex min-w-0 flex-1 flex-col lg:ml-64 lg:w-[calc(100%-256px)]">
        <div className="sticky top-0 z-30 bg-navy">
          <Topbar
            title={pageTitle}
            userLabel={userLabel}
            roleLabel={roleLabel ?? roleName}
            onOpenMobileMenu={hasMobileDrawerItems ? () => setMobileMenuOpen(true) : undefined}
            rightSlot={topbarRightSlot}
          />
        </div>
        <main className="flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-6">
          <PageContainer size="wide" padding="default">
            <div key={pageTransitionKey} className="sms-page-enter">
              {children}
            </div>
          </PageContainer>
        </main>
      </div>

      <BottomNav items={bottomNavItems} activePath={activePath} />
    </div>
  );
}