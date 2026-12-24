import Link from 'next/link';
import { AdmissionEnquiryForm } from '@/components/landing/AdmissionEnquiryForm';
import { Brand } from '@/components/layout/brand';
import { ArrowRightIcon, InstitutionIcon, LockIcon, PortalIcon } from '@/components/ui/icons';
import { getPortalByKey } from '@/lib/portals';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const PRIMARY_PORTAL_KEYS = ['student', 'parent', 'teacher', 'admin'];

const PORTAL_DESCRIPTIONS = {
  student: 'Timetable, attendance & results.',
  parent: 'Attendance, results & fee receipts.',
  teacher: 'Classes, attendance & marks.',
  admin: 'Students, academics & fee records.',
};

export default async function HomePage() {
  const currentYear = new Date().getFullYear();
  const primaryPortals = PRIMARY_PORTAL_KEYS.map((key) => getPortalByKey(key)).filter(Boolean);
  const superAdminPortal = getPortalByKey('super_admin');

  return (
    <div className="flex min-h-screen flex-col bg-fk-canvas">
      <header className="sticky top-0 z-30 shrink-0 border-b border-fk-border bg-fk-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex min-h-[64px] w-full max-w-5xl items-center justify-between gap-2 px-3 py-2 sm:gap-4 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center">
            <span className="inline-flex min-w-0 max-w-full sm:hidden">
              <Brand compact className="max-w-full" />
            </span>
            <span className="hidden min-w-0 max-w-full sm:inline-flex">
              <Brand className="max-w-full" />
            </span>
          </div>

          <nav aria-label="Primary" className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <a
              href="#portals"
              className="hidden min-h-[40px] items-center rounded-lg px-3 text-sm font-medium text-navy transition-colors hover:bg-cream-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 sm:inline-flex"
            >
              Portals
            </a>
            <a
              href="#admission"
              className="inline-flex min-h-[40px] max-sm:min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-full border border-gold-dk bg-gradient-to-b from-gold-2 to-gold px-3.5 text-xs font-semibold text-navy shadow-sm transition-all duration-150 hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 sm:px-4 sm:text-sm"
            >
              <span className="sm:hidden">Enquiry</span>
              <span className="hidden sm:inline">Admission Enquiry</span>
            </a>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section
          id="portals"
          aria-labelledby="portals-heading"
          className="scroll-mt-20 bg-gradient-to-b from-cream-2/60 to-fk-canvas lg:flex lg:min-h-[calc(100dvh-4rem)] lg:flex-col lg:justify-center"
        >
          <div className="mx-auto w-full max-w-4xl px-4 pb-12 pt-10 sm:px-6 sm:pb-16 sm:pt-14 lg:py-12">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gold-text">
                Coaching Centre &amp; Mess ·{' '}
                <span className="whitespace-nowrap">Classes V–X</span>
              </p>
              <h1
                id="portals-heading"
                className="mt-3 text-balance font-serif text-[clamp(1.875rem,1.3rem+2.2vw,2.75rem)] font-bold leading-[1.12] tracking-tight text-navy"
              >
                Attendance, fees, and results in one place
              </h1>
              <div
                aria-hidden="true"
                className="mx-auto mt-4 h-1 w-12 rounded-full bg-gradient-to-r from-gold to-gold-2"
              />
              <p className="mx-auto mt-4 max-w-xl text-pretty text-sm leading-6 text-fk-muted sm:text-base sm:leading-7">
                Choose your portal below to sign in, or scroll down to send an admission enquiry.
              </p>
            </div>

            <div className="mx-auto mt-8 grid max-w-3xl items-stretch gap-3.5 sm:mt-10 sm:grid-cols-2 sm:gap-4">
              {primaryPortals.map((portal) => (
                <Link
                  key={portal.key}
                  href={portal.href}
                  className="group flex h-full min-h-[84px] items-start gap-3.5 rounded-[16px] border border-fk-border bg-fk-surface p-4 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-gold hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 sm:gap-4 sm:p-5"
                >
                  <span
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105',
                      portal.accent.icon
                    )}
                  >
                    <PortalIcon name={portal.icon} className="h-5 w-5" />
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-serif text-base font-semibold text-navy">
                        {portal.label} portal
                      </span>
                      <ArrowRightIcon className="h-4 w-4 shrink-0 text-fk-muted transition-all duration-200 group-hover:translate-x-1 group-hover:text-gold-dk" />
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-fk-muted sm:text-[13px]">
                      {PORTAL_DESCRIPTIONS[portal.key] || portal.description}
                    </span>
                  </span>
                </Link>
              ))}
            </div>

            <div className="mt-6 flex flex-col items-center gap-3 text-center sm:mt-7">
              <p className="flex items-start justify-center gap-2 text-xs text-fk-muted sm:items-center sm:text-sm">
                <LockIcon className="mt-0.5 h-4 w-4 shrink-0 text-wa sm:mt-0" />
                <span>Secure role-based sign-in for students, families &amp; staff</span>
              </p>
              {superAdminPortal ? (
                <Link
                  href={superAdminPortal.href}
                  className="inline-flex min-h-[40px] max-sm:min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-navy/80 transition-colors hover:bg-cream-2 hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 sm:text-sm"
                >
                  <span>Super Admin sign-in</span>
                  <ArrowRightIcon className="h-3.5 w-3.5 shrink-0" />
                </Link>
              ) : null}
            </div>
          </div>
        </section>

        <AdmissionEnquiryForm />
      </main>

      <footer className="shrink-0 border-t-2 border-gold/60 bg-navy text-white">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-5 text-xs text-white/80 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-navy text-gold-2 ring-1 ring-gold/40"
              style={{ '--lbg': 'var(--navy)' }}
            >
              <InstitutionIcon className="h-4 w-4" />
            </span>
            <p className="min-w-0">
              <span className="font-serif text-sm font-semibold text-white">
                Shri Ramkrishna Bhaban
              </span>
              <span className="mx-2 text-white/40">·</span>
              <span>© {currentYear}</span>
              <span className="hidden sm:inline">
                <span className="mx-2 text-white/40">·</span>
                <span className="text-white/65">Coaching Centre &amp; Mess</span>
              </span>
            </p>
          </div>

          <nav aria-label="Footer" className="flex flex-wrap items-center gap-1 sm:gap-2">
            <a
              href="#portals"
              className="inline-flex min-h-[36px] max-sm:min-h-[44px] items-center rounded-lg px-2.5 text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            >
              Portals
            </a>
            <a
              href="#admission"
              className="inline-flex min-h-[36px] max-sm:min-h-[44px] items-center rounded-lg px-2.5 text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            >
              Admission Enquiry
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
