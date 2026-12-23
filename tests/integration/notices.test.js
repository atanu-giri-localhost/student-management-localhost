import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GET as listNoticesRoute,
  POST as createNoticeRoute,
} from '@/app/api/v1/notices/route';
import {
  DELETE as deleteNoticeRoute,
  GET as getNoticeRoute,
  PATCH as updateNoticeRoute,
} from '@/app/api/v1/notices/[id]/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let workerEnvSpy;

const SESSION_SECRET = 'integration_test_notices_secret_32chars';

const TOK_SUPER = 'nt_super_tok_123456';
const TOK_ADMIN = 'nt_admin_tok_123456';
const TOK_TEACHER = 'nt_teacher_tok_123456';
const TOK_PARENT = 'nt_parent_tok_123456';
const TOK_STUDENT = 'nt_student_tok_123456';

const ROLE_SUPER = '10000000-0000-4000-8000-000000000001';
const ROLE_ADMIN = '10000000-0000-4000-8000-000000000002';
const ROLE_TEACHER = '10000000-0000-4000-8000-000000000003';
const ROLE_STUDENT = '10000000-0000-4000-8000-000000000004';
const ROLE_PARENT = '10000000-0000-4000-8000-000000000005';

function makeReq(url, { method = 'GET', token, body } = {}) {
  const headers = new Headers();
  if (token) headers.set('cookie', `sms_session=${token}`);
  if (method !== 'GET' && method !== 'HEAD') headers.set('origin', 'http://localhost:3000');
  if (body !== undefined) headers.set('content-type', 'application/json');
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Notices Integration Tests (DB_IDENTITY)', () => {
  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: false });
    testEnv = {
      ...ctx.env,
      SESSION_SECRET,
      ENVIRONMENT: 'test',
      NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
    };
    dbIdentity = ctx.dbs[D1_BINDINGS.IDENTITY];
    workerEnvSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);

    const now = new Date().toISOString();
    const expiry = new Date(Date.now() + 86_400_000).toISOString();

    await dbIdentity
      .prepare(
        `INSERT INTO roles (id, name, description) VALUES
           (?, 'SUPER_ADMIN', 'Super Admin'),
           (?, 'COACHING_ADMIN', 'Coaching Admin'),
           (?, 'TEACHER', 'Teacher'),
           (?, 'STUDENT', 'Student'),
           (?, 'PARENT', 'Parent')`
      )
      .bind(ROLE_SUPER, ROLE_ADMIN, ROLE_TEACHER, ROLE_STUDENT, ROLE_PARENT)
      .run();

    for (const [uid, phone, rid, tok, activeRole] of [
      ['11000000-0000-4000-8000-000000000001', '+919930000001', ROLE_SUPER, TOK_SUPER, 'SUPER_ADMIN'],
      ['11000000-0000-4000-8000-000000000002', '+919930000002', ROLE_ADMIN, TOK_ADMIN, 'COACHING_ADMIN'],
      ['11000000-0000-4000-8000-000000000003', '+919930000003', ROLE_TEACHER, TOK_TEACHER, 'TEACHER'],
      ['11000000-0000-4000-8000-000000000004', '+919930000004', ROLE_STUDENT, TOK_STUDENT, 'STUDENT'],
      ['11000000-0000-4000-8000-000000000005', '+919930000005', ROLE_PARENT, TOK_PARENT, 'PARENT'],
    ]) {
      await dbIdentity
        .prepare('INSERT INTO users (id, phone_normalized, is_active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)')
        .bind(uid, phone, now, now)
        .run();
      await dbIdentity
        .prepare('INSERT INTO user_roles (id, user_id, role_id) VALUES (?, ?, ?)')
        .bind(crypto.randomUUID(), uid, rid)
        .run();
      await dbIdentity
        .prepare(
          `INSERT INTO sessions (id, user_id, token_hash, active_role, ip_address, user_agent, expires_at, created_at)
           VALUES (?, ?, ?, ?, '127.0.0.1', 'vitest', ?, ?)`
        )
        .bind(crypto.randomUUID(), uid, await hashSessionToken(tok), activeRole, expiry, now)
        .run();
    }
  }, 120_000);

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    await ctx?.cleanup?.();
  });

  it('supports admin lifecycle with published_at transitions, audit_outbox rows, and blocks non-admin writes', async () => {
    // COACHING_ADMIN creates PUBLISHED notice
    const pubRes = await createNoticeRoute(
      makeReq('http://localhost:3000/api/v1/notices', {
        method: 'POST',
        token: TOK_ADMIN,
        body: {
          title: 'Holiday Announcement',
          body: 'Institute remains closed on Friday.',
          category: 'HOLIDAY',
          audience: 'ALL',
          status: 'PUBLISHED',
          isPinned: true,
        },
      })
    );
    expect(pubRes.status).toBe(201);
    const pubNotice = (await pubRes.json()).data;
    expect(pubNotice.publishedAt).toBeTruthy();

    // COACHING_ADMIN creates DRAFT notice
    const draftRes = await createNoticeRoute(
      makeReq('http://localhost:3000/api/v1/notices', {
        method: 'POST',
        token: TOK_ADMIN,
        body: {
          title: 'Draft Notice',
          body: 'Internal draft body.',
          status: 'DRAFT',
        },
      })
    );
    expect(draftRes.status).toBe(201);
    const draftNotice = (await draftRes.json()).data;
    expect(draftNotice.publishedAt).toBeNull();

    // Non-admins get 403 on POST/PATCH/DELETE
    for (const [label, tok] of [
      ['TEACHER', TOK_TEACHER],
      ['PARENT', TOK_PARENT],
      ['STUDENT', TOK_STUDENT],
    ]) {
      expect(
        (
          await createNoticeRoute(
            makeReq('http://localhost:3000/api/v1/notices', {
              method: 'POST',
              token: tok,
              body: { title: 'Blocked', body: 'Should fail.' },
            })
          )
        ).status,
        `POST ${label}`
      ).toBe(403);
      expect(
        (
          await updateNoticeRoute(
            makeReq(`http://localhost:3000/api/v1/notices/${draftNotice.id}`, {
              method: 'PATCH',
              token: tok,
              body: { status: 'PUBLISHED' },
            }),
            { params: Promise.resolve({ id: draftNotice.id }) }
          )
        ).status,
        `PATCH ${label}`
      ).toBe(403);
      expect(
        (
          await deleteNoticeRoute(
            makeReq(`http://localhost:3000/api/v1/notices/${draftNotice.id}`, {
              method: 'DELETE',
              token: tok,
            }),
            { params: Promise.resolve({ id: draftNotice.id }) }
          )
        ).status,
        `DELETE ${label}`
      ).toBe(403);
    }

    // SUPER_ADMIN transitions DRAFT -> PUBLISHED (sets published_at)
    const publishRes = await updateNoticeRoute(
      makeReq(`http://localhost:3000/api/v1/notices/${draftNotice.id}`, {
        method: 'PATCH',
        token: TOK_SUPER,
        body: { status: 'PUBLISHED' },
      }),
      { params: Promise.resolve({ id: draftNotice.id }) }
    );
    expect(publishRes.status).toBe(200);
    const publishedDraft = (await publishRes.json()).data;
    expect(publishedDraft.publishedAt).toBeTruthy();

    // Unrelated edit preserves original publishedAt
    const editRes = await updateNoticeRoute(
      makeReq(`http://localhost:3000/api/v1/notices/${draftNotice.id}`, {
        method: 'PATCH',
        token: TOK_SUPER,
        body: { title: 'Published Draft Updated' },
      }),
      { params: Promise.resolve({ id: draftNotice.id }) }
    );
    expect(editRes.status).toBe(200);
    expect((await editRes.json()).data.publishedAt).toBe(publishedDraft.publishedAt);

    // SUPER_ADMIN deletes notice
    const delRes = await deleteNoticeRoute(
      makeReq(`http://localhost:3000/api/v1/notices/${draftNotice.id}`, {
        method: 'DELETE',
        token: TOK_SUPER,
      }),
      { params: Promise.resolve({ id: draftNotice.id }) }
    );
    expect(delRes.status).toBe(200);
    expect((await delRes.json()).data).toEqual({ id: draftNotice.id, deleted: true });

    const outboxRes = await dbIdentity
      .prepare("SELECT action FROM audit_outbox WHERE entity_type = 'NOTICES'")
      .all();
    const actions = new Set((outboxRes.results || []).map((r) => r.action));
    expect(actions.has('CREATE')).toBe(true);
    expect(actions.has('UPDATE')).toBe(true);
    expect(actions.has('DELETE')).toBe(true);
  });

  it('enforces DRAFT/ARCHIVED/expiry hiding, audience isolation, and student FEE notice wall', async () => {
    await dbIdentity.prepare('DELETE FROM notices').run();

    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const nextMonth = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    const create = async (payload) => {
      const res = await createNoticeRoute(
        makeReq('http://localhost:3000/api/v1/notices', {
          method: 'POST',
          token: TOK_ADMIN,
          body: payload,
        })
      );
      expect(res.status).toBe(201);
      return (await res.json()).data;
    };

    const nAll = await create({ title: 'Notice ALL', body: 'For everyone.', status: 'PUBLISHED', audience: 'ALL', expiresAt: nextMonth });
    const nStudents = await create({ title: 'Notice STUDENTS', body: 'Exam seats.', status: 'PUBLISHED', audience: 'STUDENTS', category: 'EXAM' });
    const nParents = await create({ title: 'Notice PARENTS', body: 'PTM schedule.', status: 'PUBLISHED', audience: 'PARENTS' });
    const nTeachers = await create({ title: 'Notice TEACHERS', body: 'Staff meet.', status: 'PUBLISHED', audience: 'TEACHERS' });
    const nAdmins = await create({ title: 'Notice ADMINS', body: 'Board review.', status: 'PUBLISHED', audience: 'ADMINS' });
    const nFeeAll = await create({ title: 'Fee Reminder ALL', body: 'Pay tuition.', status: 'PUBLISHED', audience: 'ALL', category: 'FEE' });
    const nFeeStudents = await create({ title: 'Fee Reminder STUDENTS', body: 'Pay mess.', status: 'PUBLISHED', audience: 'STUDENTS', category: 'FEE' });
    const nDraft = await create({ title: 'Draft Hidden', body: 'Not published.', status: 'DRAFT', audience: 'ALL' });
    const nArchived = await create({ title: 'Archived Hidden', body: 'Old notice.', status: 'ARCHIVED', audience: 'ALL' });
    const nExpired = await create({ title: 'Expired Hidden', body: 'Past expiry.', status: 'PUBLISHED', audience: 'ALL', expiresAt: yesterday });

    // Admin sees all 10 + global meta.counts
    const adminRes = await listNoticesRoute(
      makeReq('http://localhost:3000/api/v1/notices?pageSize=50', { token: TOK_ADMIN })
    );
    expect(adminRes.status).toBe(200);
    const adminJson = await adminRes.json();
    expect(adminJson.data).toHaveLength(10);
    expect(adminJson.meta.counts).toMatchObject({ total: 10, published: 8, draft: 1, archived: 1 });

    // TEACHER sees ALL + TEACHERS + FEE(ALL), never PARENTS/STUDENTS/ADMINS/DRAFT/ARCHIVED/EXPIRED
    const teacherRes = await listNoticesRoute(
      makeReq('http://localhost:3000/api/v1/notices?pageSize=50', { token: TOK_TEACHER })
    );
    expect(teacherRes.status).toBe(200);
    const teacherIds = new Set((await teacherRes.json()).data.map((n) => n.id));
    expect(teacherIds).toEqual(new Set([nAll.id, nTeachers.id, nFeeAll.id]));
    for (const hidden of [nParents, nStudents, nAdmins, nFeeStudents, nDraft, nArchived, nExpired]) {
      expect(
        (
          await getNoticeRoute(
            makeReq(`http://localhost:3000/api/v1/notices/${hidden.id}`, { token: TOK_TEACHER }),
            { params: Promise.resolve({ id: hidden.id }) }
          )
        ).status,
        `TEACHER hidden ${hidden.title}`
      ).toBe(404);
    }

    // PARENT sees ALL + PARENTS + FEE(ALL), never TEACHERS/STUDENTS/ADMINS/DRAFT/ARCHIVED/EXPIRED
    const parentRes = await listNoticesRoute(
      makeReq('http://localhost:3000/api/v1/notices?pageSize=50', { token: TOK_PARENT })
    );
    expect(parentRes.status).toBe(200);
    const parentIds = new Set((await parentRes.json()).data.map((n) => n.id));
    expect(parentIds).toEqual(new Set([nAll.id, nParents.id, nFeeAll.id]));

    // STUDENT sees ONLY non-FEE ALL + STUDENTS; FEE notices return 404 on detail too
    const studentRes = await listNoticesRoute(
      makeReq('http://localhost:3000/api/v1/notices?pageSize=50', { token: TOK_STUDENT })
    );
    expect(studentRes.status).toBe(200);
    const studentIds = new Set((await studentRes.json()).data.map((n) => n.id));
    expect(studentIds).toEqual(new Set([nAll.id, nStudents.id]));

    for (const hidden of [nFeeAll, nFeeStudents, nParents, nTeachers, nAdmins, nDraft, nArchived, nExpired]) {
      expect(
        (
          await getNoticeRoute(
            makeReq(`http://localhost:3000/api/v1/notices/${hidden.id}`, { token: TOK_STUDENT }),
            { params: Promise.resolve({ id: hidden.id }) }
          )
        ).status,
        `STUDENT hidden ${hidden.title}`
      ).toBe(404);
    }
  });
});
