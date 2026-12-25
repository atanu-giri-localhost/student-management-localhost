import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({ href, children, ...props }) => h('a', { href, ...props }, children),
  };
});

import { SessionSeedProvider, useSessionSeed } from '@/components/auth/session-seed-provider';
import { CORE_PREFETCH_HREFS } from '@/components/layout/sidebar';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(ROOT_DIR, relativePath), 'utf8');
}

function repoFileExists(relativePath) {
  return fs.existsSync(path.join(ROOT_DIR, relativePath));
}

function SessionSeedProbe() {
  const session = useSessionSeed();
  return createElement(
    'div',
    { 'data-testid': 'session-seed' },
    session ? `${session.user?.id ?? ''}:${session.activeRole ?? ''}` : 'null'
  );
}

const EXPECTED_CORE_PREFETCH_HREFS = [
  '/admin/dashboard',
  '/admin/students',
  '/admin/attendance',
  '/admin/finance',
  '/teacher/dashboard',
  '/teacher/attendance',
  '/parent/dashboard',
  '/student/dashboard',
];

const LAZY_ADMIN_PAGES = [
  'src/app/admin/finance/page.jsx',
  'src/app/admin/reports/page.jsx',
  'src/app/admin/examinations/page.jsx',
  'src/app/admin/attendance/page.jsx',
];

const PORTAL_LAYOUTS = [
  'src/app/admin/layout.jsx',
  'src/app/teacher/layout.jsx',
  'src/app/parent/layout.jsx',
  'src/app/student/layout.jsx',
];

describe('SessionSeedProvider SSR rendering', () => {
  it('renders user id and activeRole from a valid initialSession', () => {
    const mockSession = {
      user: {
        id: 'usr-seed-001',
        phoneNormalized: '+919876543210',
        fullName: 'Seeded Admin',
        email: null,
        isActive: true,
      },
      activeRole: 'SUPER_ADMIN',
      assignedRoles: ['SUPER_ADMIN'],
      roles: ['SUPER_ADMIN'],
      profiles: {},
      session: {
        id: 'ses-seed-001',
        expiresAt: '2027-01-01T00:00:00.000Z',
      },
    };

    const html = renderToStaticMarkup(
      createElement(
        SessionSeedProvider,
        { initialSession: mockSession },
        createElement(SessionSeedProbe)
      )
    );

    expect(html).toContain('usr-seed-001:SUPER_ADMIN');
  });

  it('renders null fallback when initialSession is null', () => {
    const html = renderToStaticMarkup(
      createElement(
        SessionSeedProvider,
        { initialSession: null },
        createElement(SessionSeedProbe)
      )
    );

    expect(html).toContain('>null<');
  });

  it('returns null without throwing when rendered outside a provider', () => {
    expect(() => {
      const html = renderToStaticMarkup(createElement(SessionSeedProbe));
      expect(html).toContain('>null<');
    }).not.toThrow();
  });
});

describe('Phase A and Phase B page-load performance invariants', () => {
  it('removes unused chart-panel component and chart.js dependency', () => {
    expect(repoFileExists('src/components/dashboard/chart-panel.jsx')).toBe(false);

    const pkg = JSON.parse(readRepoFile('package.json'));
    expect(pkg.dependencies?.['chart.js']).toBeUndefined();
    expect(pkg.devDependencies?.['chart.js']).toBeUndefined();
  });

  it('trims Crimson_Pro font loading to weights 600/700 normal style only', () => {
    const layoutSource = readRepoFile('src/app/layout.jsx');
    const match = layoutSource.match(/Crimson_Pro\s*\(\{[\s\S]*?\}\)/);

    expect(match).not.toBeNull();
    const configBlock = match[0];
    expect(configBlock).toContain("'600'");
    expect(configBlock).toContain("'700'");
    expect(configBlock).toContain("'normal'");
    expect(configBlock).not.toContain("'italic'");
    expect(configBlock).not.toContain("'500'");
  });

  it.each(LAZY_ADMIN_PAGES)('%s uses lazy loading and Suspense boundaries', (filePath) => {
    const source = readRepoFile(filePath);
    expect(source).toMatch(/\b(?:React\.)?lazy\s*\(/);
    expect(source).toContain('<Suspense');
  });

  it('exports CORE_PREFETCH_HREFS Set with the 8 core routes and scopes Link prefetch', () => {
    expect(CORE_PREFETCH_HREFS).toBeInstanceOf(Set);
    expect(CORE_PREFETCH_HREFS.size).toBe(EXPECTED_CORE_PREFETCH_HREFS.length);
    for (const href of EXPECTED_CORE_PREFETCH_HREFS) {
      expect(CORE_PREFETCH_HREFS.has(href)).toBe(true);
    }

    const sidebarSource = readRepoFile('src/components/layout/sidebar.jsx');
    expect(sidebarSource).toMatch(/export\s+const\s+CORE_PREFETCH_HREFS\s*=\s*new\s+Set\s*\(/);
    expect(sidebarSource).toContain('prefetch={');
  });

  it('defines .sms-cv-row with content-visibility: auto in globals.css', () => {
    const css = readRepoFile('src/app/globals.css');
    expect(css).toMatch(/\.sms-cv-row\s*\{[^}]*content-visibility\s*:\s*auto/);
  });

  it.each(PORTAL_LAYOUTS)(
    '%s exists, forces dynamic rendering, and wires server session seeding',
    (filePath) => {
      expect(repoFileExists(filePath)).toBe(true);
      const source = readRepoFile(filePath);
      expect(source).toMatch(/export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/);
      expect(source).toContain('getServerInitialSession');
      expect(source).toContain('SessionSeedProvider');
    }
  );

  it('validates assignedRoles without module-level session caching in server-session.js', () => {
    expect(repoFileExists('src/lib/auth/server-session.js')).toBe(true);
    const source = readRepoFile('src/lib/auth/server-session.js');

    expect(source).toContain('assignedRoles');
    expect(source).not.toMatch(/^(?:export\s+)?let\s+/m);
    expect(source).not.toMatch(/^(?:export\s+)?const\s+\w*cache\w*\s*=/im);
    expect(source).not.toMatch(/^const\s+\w+\s*=\s*new\s+(?:Map|WeakMap)\s*\(/m);
  });
});
