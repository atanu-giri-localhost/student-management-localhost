import Link from 'next/link';
import { AdmissionEnquiryForm } from '@/components/landing/AdmissionEnquiryForm';
import { Brand } from '@/components/layout/brand';
import { ArrowRightIcon, InstitutionIcon, LockIcon, PortalIcon } from '@/components/ui/icons';
import { PORTALS } from '@/lib/portals';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const currentYear = new Date().getFullYear();

  return (
    <div className="flex min-h-screen flex-col bg-fk-canvas">
      <header className="shrink-0 border-b border-fk-border bg-fk-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2.5 px-4 sm:gap-4 sm:px-6">
          <Brand className="min-w-0 flex-1" />
          <a
            href="#admission"
            aria-label="Admission Enquiry"
            className="inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap rounded-full border border-gold-dk bg-gradient-to-b from-gold-2 to-gold px-3 py-1.5 text-xs font-semibold text-navy shadow-sm transition-all duration-150 hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 sm:min-h-[38px] sm:px-4 sm:text-sm"
          >
            <span className="hidden sm:inline">Admission&nbsp;</span>
            <span>Enquiry</span>
          </a>
        </div>
      </header>

      <main className="flex-1">
        <section className="bg-gradient-to-b from-cream-2/60 to-fk-canvas">
          <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 pb-12 pt-8 sm:px-6 sm:pb-14 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-16 lg:pb-16 lg:pt-14">
          <div>
            <div className="flex items-center gap-2.5">
              <span aria-hidden="true" className="h-0.5 w-7 shrink-0 rounded-full bg-gold" />
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gold-text sm:text-sm sm:tracking-[0.18em]">
                Shri Ramkrishna Bhaban
              </p>
            </div>
            <h1 className="mt-3 font-serif text-3xl font-bold leading-tight tracking-tight text-navy sm:text-4xl lg:text-[2.65rem]">
              Attendance, fees, and results in one place
            </h1>
            <div
              aria-hidden="true"
              className="mt-4 h-1 w-14 rounded-full bg-gradient-to-r from-gold to-gold-2"
            />
            <p className="mt-4 max-w-md text-sm leading-6 text-fk-muted sm:text-base sm:leading-7">
              Parents track attendance and pay fees. Students check timetables and
              marks. Teachers mark attendance and enter scores.
            </p>
            <p className="mt-5 flex items-center gap-2 text-sm text-fk-muted">
              <LockIcon className="h-4 w-4 shrink-0 text-wa" />
              WhatsApp OTP sign-in. No password to remember.
            </p>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            {[...PORTALS].reverse().map((portal) => (
              <Link
                key={portal.key}
                href={portal.href}
                className="group flex items-start gap-4 rounded-[16px] border border-fk-border bg-fk-surface p-4 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-gold hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2"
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
                  <span className="mt-1 block text-xs leading-5 text-fk-muted">
                    {portal.description}
                  </span>
                </span>
              </Link>
            ))}
          </div>
          </div>
        </section>

        <AdmissionEnquiryForm />
      </main>

      <footer className="shrink-0 border-t-2 border-gold/60 bg-navy text-white">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-3.5 text-xs text-white/80 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-navy text-gold-2 ring-1 ring-gold/40"
              style={{ '--lbg': 'var(--navy)' }}
            >
              <InstitutionIcon className="h-4 w-4" />
            </span>
            <p>
              <span className="font-serif text-sm font-semibold text-white">
                Shri Ramkrishna Bhaban
              </span>
              <span className="mx-2 text-white/40">·</span>
              <span>© {currentYear}</span>
            </p>
          </div>
          <p>Need help? Contact the institute office.</p>
        </div>
      </footer>
    </div>
  );
}
