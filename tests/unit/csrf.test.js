import { describe, expect, it } from 'vitest';
import { assertSameOrigin, getAllowedOrigins, parseOrigin } from '@/lib/http/csrf';

describe('CSRF and Same-Origin protection helpers', () => {
  it('allows safe HTTP methods without Origin or Referer headers', () => {
    const getReq = new Request('https://sms.example.com/api/v1/students', { method: 'GET' });
    const headReq = new Request('https://sms.example.com/api/v1/health', { method: 'HEAD' });
    expect(assertSameOrigin(getReq)).toBeNull();
    expect(assertSameOrigin(headReq)).toBeNull();
  });

  it('allows mutating requests with matching Origin header', () => {
    const req = new Request('http://localhost:3000/api/v1/auth/otp/request', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        host: 'localhost:3000',
      },
    });
    expect(assertSameOrigin(req, { requestId: 'req_csrf_1' })).toBeNull();
  });

  it('allows mutating requests matching NEXT_PUBLIC_APP_URL via workerEnv', () => {
    const req = new Request('http://internal.worker/api/v1/payments', {
      method: 'POST',
      headers: {
        origin: 'https://portal.apexcoaching.in',
      },
    });
    const allowed = getAllowedOrigins(req, {
      NEXT_PUBLIC_APP_URL: 'https://portal.apexcoaching.in/login',
    });
    expect(allowed.has('https://portal.apexcoaching.in')).toBe(true);
    expect(
      assertSameOrigin(req, {
        workerEnv: { NEXT_PUBLIC_APP_URL: 'https://portal.apexcoaching.in' },
      })
    ).toBeNull();
  });

  it('falls back to Referer origin when Origin header is omitted', () => {
    const req = new Request('http://localhost:3000/api/v1/students', {
      method: 'PATCH',
      headers: {
        referer: 'http://localhost:3000/admin/students',
      },
    });
    expect(assertSameOrigin(req)).toBeNull();
  });

  it('rejects mutating requests with missing Origin and Referer headers (403)', async () => {
    const req = new Request('http://localhost:3000/api/v1/students', {
      method: 'POST',
    });
    const res = assertSameOrigin(req, { requestId: 'req_csrf_missing' });
    expect(res).not.toBeNull();
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe('CSRF_ORIGIN_MISMATCH');
    expect(body.meta.requestId).toBe('req_csrf_missing');
  });

  it('rejects cross-origin and null-origin mutating requests (403)', async () => {
    const evilReq = new Request('http://localhost:3000/api/v1/payments', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example.org',
      },
    });
    const nullOriginReq = new Request('http://localhost:3000/api/v1/payments', {
      method: 'DELETE',
      headers: {
        origin: 'null',
        referer: 'http://localhost:3000/admin',
      },
    });

    expect(parseOrigin('null')).toBeNull();
    expect(assertSameOrigin(evilReq)?.status).toBe(403);
    expect(assertSameOrigin(nullOriginReq)?.status).toBe(403);
  });

  it('pins NEXT_PUBLIC_APP_URL in production and ignores untrusted proxy headers unless opted in', () => {
    const prodReq = new Request('https://alt-preview.workers.dev/api/v1/users', {
      method: 'POST',
      headers: {
        origin: 'https://alt-preview.workers.dev',
        host: 'alt-preview.workers.dev',
        'x-forwarded-host': 'evil.example.org',
        'x-forwarded-proto': 'https',
      },
    });

    const prodEnv = {
      ENVIRONMENT: 'production',
      NEXT_PUBLIC_APP_URL: 'https://portal.apexcoaching.in',
    };
    expect(Array.from(getAllowedOrigins(prodReq, prodEnv))).toEqual(['https://portal.apexcoaching.in']);
    expect(assertSameOrigin(prodReq, { workerEnv: prodEnv })?.status).toBe(403);

    const forwardedReq = new Request('http://localhost:3000/api/v1/users', {
      method: 'POST',
      headers: {
        origin: 'https://proxy.example.com',
        'x-forwarded-host': 'proxy.example.com',
        'x-forwarded-proto': 'https',
      },
    });
    expect(assertSameOrigin(forwardedReq, { workerEnv: { ENVIRONMENT: 'development' } })?.status).toBe(403);
    expect(
      assertSameOrigin(forwardedReq, {
        workerEnv: { ENVIRONMENT: 'development', TRUST_PROXY_HEADERS: 'true' },
      })
    ).toBeNull();
  });

  it('allows loopback requests in production-pinned environments (local dev servers)', () => {
    const localReq = new Request('http://localhost:5173/api/v1/auth/otp/request', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:5173',
        host: 'localhost:5173',
      },
    });

    const prodEnv = {
      ENVIRONMENT: 'production',
      NEXT_PUBLIC_APP_URL: 'https://portal.apexcoaching.in',
    };
    expect(assertSameOrigin(localReq, { workerEnv: prodEnv })).toBeNull();

    const ipv6LocalReq = new Request('http://[::1]:5173/api/v1/auth/otp/request', {
      method: 'POST',
      headers: {
        origin: 'http://[::1]:5173',
        host: '[::1]:5173',
      },
    });
    expect(assertSameOrigin(ipv6LocalReq, { workerEnv: prodEnv })).toBeNull();
  });
});
