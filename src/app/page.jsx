import Link from 'next/link';
import { Brand } from '@/components/layout/brand';
import { ArrowRightIcon, LockIcon, PortalIcon } from '@/components/ui/icons';
import { PORTALS } from '@/lib/portals';
import { cn } from '@/lib/utils';

export default function HomePage() {
  const currentYear = new Date().getFullYear();

  return (
    <div className="flex min-h-screen flex-col bg-fk-canvas lg:h-screen lg:overflow-hidden ">
      <header className="shrink-0 border-b border-fk-border bg-fk-surface  ">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6">
          <Brand className="min-w-0 flex-1" />        </div>
      </header>

      <main className="flex flex-1 items-start lg:items-center lg:overflow-y-auto">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-16">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-fk-blue sm:text-sm sm:tracking-[0.16em]">
              Shri Ramkrishna Bhaban
            </p>
            <h1 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-fk-ink sm:text-3xl ">
              Attendance, fees, and results in one place
            </h1>
            <p className="mt-3 max-w-md text-xs leading-5 text-fk-muted sm:text-base sm:leading-7 ">
              Parents track attendance and pay fees. Students check timetables and
              marks. Teachers mark attendance and enter scores.
            </p>
            <p className="mt-4 flex items-center gap-2 text-sm text-fk-muted ">
              <LockIcon className="h-4 w-4 shrink-0" />
              WhatsApp OTP sign-in. No password to remember.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {[...PORTALS].reverse().map((portal) => (
              <Link
                key={portal.key}
                href={portal.href}
                className="group flex items-start gap-4 rounded-xl border border-fk-border bg-fk-surface p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-fk-blue hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-2   "
              >
                <span
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-transform duration-200 group-hover:scale-105',
                    portal.accent.icon
                  )}
                >
                  <PortalIcon name={portal.icon} className="h-5 w-5" />
                </span>

                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-fk-ink ">
                      {portal.label} portal
                    </span>
                    <ArrowRightIcon className="h-4 w-4 shrink-0 text-fk-muted transition-all duration-200 group-hover:translate-x-1 group-hover:text-fk-blue  " />
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-fk-muted ">
                    {portal.description}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      </main>

      <footer className="shrink-0 border-t border-fk-footer bg-fk-footer text-white">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-3 text-xs text-white/70 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {currentYear} Shri Ramkrishna Bhaban</p>
          <p>Need help? Contact the institute office.</p>
        </div>
      </footer>
    </div>
  );
}