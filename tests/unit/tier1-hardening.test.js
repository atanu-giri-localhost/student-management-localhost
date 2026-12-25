import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const {
  mockVinextFetch,
  mockRequireAuth,
  mockGetDomainDb,
  mockGetStorage,
  mockAssertCanReadFile,
  mockGetFileRecordOrThrow,
  mockDownloadFileFromStorage,
} = vi.hoisted(() => ({
  mockVinextFetch: vi.fn(),
  mockRequireAuth: vi.fn(),
  mockGetDomainDb: vi.fn(),
  mockGetStorage: vi.fn(),
  mockAssertCanReadFile: vi.fn(),
  mockGetFileRecordOrThrow: vi.fn(),
  mockDownloadFileFromStorage: vi.fn(),
}));

vi.mock('vinext/server/fetch-handler', () => ({
  default: {
    fetch: mockVinextFetch,
  },
}));

vi.mock('@/lib/auth/session', () => ({
  getClientIp: () => '127.0.0.1',
  requireAuth: mockRequireAuth,
}));

vi.mock('@/lib/cloudflare/bindings', () => ({
  D1_BINDINGS: { STUDENTS: 'DB_STUDENTS' },
  WorkerBindingError: class WorkerBindingError extends Error {},
  getDomainDb: mockGetDomainDb,
  getStorage: mockGetStorage,
}));

vi.mock('@/modules/files/files.permissions', () => ({
  assertCanDeleteFile: () => null,
  assertCanReadFile: mockAssertCanReadFile,
}));

vi.mock('@/modules/files/files.service', () => ({
  FilesServiceError: class FilesServiceError extends Error {
    constructor(code, message, status = 500) {
      super(message);
      this.code = code;
      this.status = status;
    }
  },
  deleteFileService: vi.fn(),
  downloadFileFromStorage: mockDownloadFileFromStorage,
  getFileRecordOrThrow: mockGetFileRecordOrThrow,
  toPublicFileDto: (record) => ({ id: record.id }),
}));

import { GET as getFileRoute } from '@/app/api/v1/files/[id]/route';
import { clearApiListCache, isCacheableCatalogUrl } from '@/lib/auth/use-api-list';
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  RETRYABLE_GET_STATUSES,
  apiFetch,
  shouldRetryGetRequest,
} from '@/lib/http/api-client';
import { applySecurityHeaders } from '@/worker';

function makeJsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('applySecurityHeaders (src/worker.js)', () => {
  it('leaves null, undefined, and 101 responses untouched', () => {
    expect(applySecurityHeaders(null)).toBeNull();
    expect(applySecurityHeaders(undefined)).toBeUndefined();

    const upgradeResponse = { status: 101, headers: new Headers() };
    expect(applySecurityHeaders(upgradeResponse, { ENVIRONMENT: 'production' })).toBe(
      upgradeResponse
    );
  });

  it('clones immutable responses without throwing and preserves multiple Set-Cookie headers', () => {
    const immutableResponse = Response.redirect('https://example.com/login', 302);
    expect(() => immutableResponse.headers.set('X-Test', '1')).toThrow();

    const secured = applySecurityHeaders(immutableResponse, { ENVIRONMENT: 'development' });
    expect(secured).not.toBe(immutableResponse);
    expect(secured.status).toBe(302);
    expect(secured.headers.get('location')).toBe('https://example.com/login');
    expect(secured.headers.get('x-content-type-options')).toBe('nosniff');

    const cookieHeaders = new Headers({ 'content-type': 'application/json' });
    cookieHeaders.append('set-cookie', 'sms_session=abc; Path=/; HttpOnly; SameSite=Lax');
    cookieHeaders.append('set-cookie', 'sms_pref=1; Path=/; SameSite=Lax');
    const withCookies = new Response('{"ok":true}', { status: 200, headers: cookieHeaders });

    const securedWithCookies = applySecurityHeaders(withCookies, {});
    expect(securedWithCookies.headers.getSetCookie()).toEqual([
      'sms_session=abc; Path=/; HttpOnly; SameSite=Lax',
      'sms_pref=1; Path=/; SameSite=Lax',
    ]);
  });

  it('adds baseline security headers without overriding pre-existing values', () => {
    const base = new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
    const secured = applySecurityHeaders(base, {});

    expect(secured.headers.get('x-content-type-options')).toBe('nosniff');
    expect(secured.headers.get('x-frame-options')).toBe('DENY');
    expect(secured.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(secured.headers.get('permissions-policy')).toBe(
      'camera=(), microphone=(), geolocation=()'
    );

    const custom = new Response('ok', {
      status: 200,
      headers: {
        'content-type': 'text/plain',
        'x-frame-options': 'SAMEORIGIN',
        'referrer-policy': 'no-referrer',
      },
    });
    const preserved = applySecurityHeaders(custom, {});
    expect(preserved.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(preserved.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('adds Strict-Transport-Security only when env.ENVIRONMENT is production', () => {
    const makeRes = () =>
      new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });

    expect(
      applySecurityHeaders(makeRes(), { ENVIRONMENT: 'production' }).headers.get(
        'strict-transport-security'
      )
    ).toBe('max-age=31536000; includeSubDomains');

    for (const env of [{}, { ENVIRONMENT: 'development' }, { ENVIRONMENT: 'staging' }, { ENVIRONMENT: 'test' }]) {
      expect(
        applySecurityHeaders(makeRes(), env).headers.get('strict-transport-security'),
        `env=${JSON.stringify(env)}`
      ).toBeNull();
    }
  });

  it('adds Content-Security-Policy-Report-Only for text/html and omits it for application/json', () => {
    const htmlRes = applySecurityHeaders(
      new Response('<!doctype html><html><body>hi</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
      {}
    );
    const csp = htmlRes.headers.get('content-security-policy-report-only');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");

    const jsonRes = applySecurityHeaders(makeJsonResponse({ data: [] }), {});
    expect(jsonRes.headers.get('content-security-policy-report-only')).toBeNull();
  });

  it('handles 204 and 304 responses with null body cleanly', () => {
    for (const status of [204, 304]) {
      const secured = applySecurityHeaders(
        new Response(null, { status, headers: { ETag: '"abc123"' } }),
        { ENVIRONMENT: 'production' }
      );
      expect(secured.status).toBe(status);
      expect(secured.body).toBeNull();
      expect(secured.headers.get('etag')).toBe('"abc123"');
      expect(secured.headers.get('x-content-type-options')).toBe('nosniff');
      expect(secured.headers.get('strict-transport-security')).toBe(
        'max-age=31536000; includeSubDomains'
      );
    }
  });
});

describe('apiFetch and shouldRetryGetRequest (src/lib/http/api-client.js)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exports timeout/retry constants and matches exact shouldRetryGetRequest rules', () => {
    expect(DEFAULT_REQUEST_TIMEOUT_MS).toBe(15_000);
    expect([...RETRYABLE_GET_STATUSES].sort()).toEqual([502, 503, 504]);

    for (const status of [502, 503, 504]) {
      expect(shouldRetryGetRequest('GET', status, 0)).toBe(true);
      expect(shouldRetryGetRequest('get', status, 0)).toBe(true);
      expect(shouldRetryGetRequest(undefined, status, 0)).toBe(true);
      expect(shouldRetryGetRequest('GET', status, 1)).toBe(false);
      expect(shouldRetryGetRequest('GET', status, 2)).toBe(false);
    }

    for (const method of ['POST', 'PATCH', 'DELETE', 'PUT']) {
      expect(shouldRetryGetRequest(method, 502, 0)).toBe(false);
      expect(shouldRetryGetRequest(method, 503, 0)).toBe(false);
      expect(shouldRetryGetRequest(method, 504, 0)).toBe(false);
    }

    for (const status of [500, 400, 401, 404]) {
      expect(shouldRetryGetRequest('GET', status, 0)).toBe(false);
    }
  });

  it('retries a GET returning 503 once and succeeds on 200', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse({ error: { code: 'UNAVAILABLE', message: 'Temporarily busy' } }, 503)
      )
      .mockResolvedValueOnce(makeJsonResponse({ data: [{ id: 'cls_1' }] }, 200));
    vi.stubGlobal('fetch', mockFetch);

    const promise = apiFetch('/api/v1/classes');
    await vi.advanceTimersByTimeAsync(200);
    const result = await promise;

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ data: [{ id: 'cls_1' }] });
  });

  it('stops after one retry when GET keeps returning 503', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);

    const mockFetch = vi.fn(() =>
      Promise.resolve(
        makeJsonResponse({ error: { code: 'UNAVAILABLE', message: 'Still busy' } }, 503)
      )
    );
    vi.stubGlobal('fetch', mockFetch);

    const assertion = expect(apiFetch('/api/v1/classes')).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 503,
      code: 'UNAVAILABLE',
    });
    await vi.advanceTimersByTimeAsync(200);
    await assertion;

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('does not retry a POST returning 503', async () => {
    const mockFetch = vi.fn(() =>
      Promise.resolve(
        makeJsonResponse({ error: { code: 'UNAVAILABLE', message: 'Retry unsafe' } }, 503)
      )
    );
    vi.stubGlobal('fetch', mockFetch);

    await expect(
      apiFetch('/api/v1/classes', { method: 'POST', body: { name: 'Grade 10' } })
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 503,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('does not retry when the caller signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    const mockFetch = vi.fn(() =>
      Promise.resolve(
        makeJsonResponse({ error: { code: 'UNAVAILABLE', message: 'Busy' } }, 503)
      )
    );
    vi.stubGlobal('fetch', mockFetch);

    await expect(
      apiFetch('/api/v1/classes', { signal: controller.signal })
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 503,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('isCacheableCatalogUrl and clearApiListCache (src/lib/auth/use-api-list.js)', () => {
  it('allows only the four catalog list paths (with or without query strings)', () => {
    expect(isCacheableCatalogUrl('/api/v1/classes')).toBe(true);
    expect(isCacheableCatalogUrl('/api/v1/academic-sessions?pageSize=100')).toBe(true);
    expect(isCacheableCatalogUrl('/api/v1/subjects?x=1')).toBe(true);
    expect(isCacheableCatalogUrl('/api/v1/grading-scales')).toBe(true);

    expect(isCacheableCatalogUrl('/api/v1/students')).toBe(false);
    expect(isCacheableCatalogUrl('/api/v1/finance/invoices')).toBe(false);
    expect(isCacheableCatalogUrl('/api/v1/classes/123')).toBe(false);
    expect(isCacheableCatalogUrl(null)).toBe(false);
    expect(isCacheableCatalogUrl('')).toBe(false);
    expect(typeof clearApiListCache).toBe('function');
    expect(() => clearApiListCache()).not.toThrow();
  });
});

describe('GET /api/v1/files/[id] ETag & cache behavior', () => {
  const validFileId = '11111111-1111-4111-8111-111111111111';
  const fileRecord = {
    id: validFileId,
    r2ObjectKey: 'uploads/document/test.pdf',
    mimeType: 'application/pdf',
    category: 'DOCUMENT',
    ownerEntityType: 'INVOICE',
    ownerEntityId: '22222222-2222-4222-8222-222222222222',
  };

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('checks auth before touching R2 storage', async () => {
    mockRequireAuth.mockResolvedValueOnce({
      ok: false,
      response: makeJsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Auth required' } }, 401),
    });

    const req = new Request(`https://example.com/api/v1/files/${validFileId}`, {
      headers: { 'if-none-match': 'W/"abc"' },
    });
    const res = await getFileRoute(req, { params: Promise.resolve({ id: validFileId }) });

    expect(res.status).toBe(401);
    expect(mockGetStorage).not.toHaveBeenCalled();
    expect(mockDownloadFileFromStorage).not.toHaveBeenCalled();
  });

  it('returns 304 on weak/quoted/comma-list ETag match with private cache headers and no body', async () => {
    const headMock = vi.fn().mockResolvedValue({ httpEtag: '"etag-42"' });
    mockRequireAuth.mockResolvedValue({
      ok: true,
      workerEnv: {},
      session: { userId: 'u_1', roles: ['SUPER_ADMIN'] },
    });
    mockGetDomainDb.mockReturnValue({});
    mockGetFileRecordOrThrow.mockResolvedValue(fileRecord);
    mockAssertCanReadFile.mockResolvedValue(null);
    mockGetStorage.mockReturnValue({ head: headMock });

    const req = new Request(`https://example.com/api/v1/files/${validFileId}`, {
      headers: { 'if-none-match': '"other", W/"etag-42"' },
    });
    const res = await getFileRoute(req, { params: Promise.resolve({ id: validFileId }) });

    expect(res.status).toBe(304);
    expect(res.body).toBeNull();
    expect(res.headers.get('cache-control')).toBe('private, max-age=3600');
    expect(res.headers.get('vary')).toBe('Cookie');
    expect(res.headers.get('etag')).toBe('"etag-42"');
    expect(headMock).toHaveBeenCalledWith(fileRecord.r2ObjectKey);
    expect(mockDownloadFileFromStorage).not.toHaveBeenCalled();
  });

  it('returns 200 with private cache headers and ETag when If-None-Match does not match', async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      workerEnv: {},
      session: { userId: 'u_1', roles: ['SUPER_ADMIN'] },
    });
    mockGetDomainDb.mockReturnValue({});
    mockGetFileRecordOrThrow.mockResolvedValue(fileRecord);
    mockAssertCanReadFile.mockResolvedValue(null);
    mockGetStorage.mockReturnValue({ head: vi.fn().mockResolvedValue({ httpEtag: '"etag-99"' }) });
    mockDownloadFileFromStorage.mockResolvedValue({
      bytes: new Uint8Array([37, 80, 68, 70]),
      mimeType: 'application/pdf',
      httpEtag: '"etag-99"',
    });

    const req = new Request(`https://example.com/api/v1/files/${validFileId}`, {
      headers: { 'if-none-match': '"etag-old"' },
    });
    const res = await getFileRoute(req, { params: Promise.resolve({ id: validFileId }) });

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, max-age=3600');
    expect(res.headers.get('vary')).toBe('Cookie');
    expect(res.headers.get('etag')).toBe('"etag-99"');
    expect(mockDownloadFileFromStorage).toHaveBeenCalledTimes(1);
  });
});

describe('InvoiceDetailDialog.jsx static attachment wiring', () => {
  it('wires EntityFilesPanel with INVOICE/DOCUMENT inside a lazy-mounted Files tabpanel', () => {
    const filePath = path.resolve(
      process.cwd(),
      'src/components/finance/InvoiceDetailDialog.jsx'
    );
    const source = readFileSync(filePath, 'utf8');

    expect(source).toContain("const [tabState, setTabState] = useState({ invoiceId, tab: 'items' });");
    expect(source).toContain("if (nextKey === 'files' && filesOpenedFor !== invoiceId)");

    const lazyPanelMatch = source.match(/\{filesOpened \? \(([\s\S]*?)\) : null\}/);
    expect(lazyPanelMatch).not.toBeNull();

    const [, lazyBody] = lazyPanelMatch;
    expect(lazyBody).toContain('role="tabpanel"');
    expect(lazyBody).toContain('<EntityFilesPanel');
    expect(lazyBody).toContain('ownerEntityType="INVOICE"');
    expect(lazyBody).toContain('photoCategory="DOCUMENT"');
    expect(lazyBody).toContain('allowUpload');
    expect(lazyBody).toContain('allowDelete');
  });
});
