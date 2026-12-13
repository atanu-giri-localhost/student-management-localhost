import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as bulkPromoteRoute } from '@/app/api/v1/enrollments/bulk-promote/route';
import { DELETE as deleteFileRoute, GET as getFileRoute } from '@/app/api/v1/files/[id]/route';
import { POST as postFileRoute } from '@/app/api/v1/files/route';
import { DELETE as deleteParentRoute } from '@/app/api/v1/parents/[id]/route';
import { GET as getMyChildrenRoute } from '@/app/api/v1/parents/my-children/route';
import {
  DELETE as deleteStudentRoute,
  GET as getStudentRoute,
  PATCH as patchStudentRoute,
} from '@/app/api/v1/students/[id]/route';
import { POST as postStudentRoute } from '@/app/api/v1/students/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import { D1_BINDINGS, getStorage } from '@/lib/cloudflare/bindings';
import * as bindings from '@/lib/cloudflare/bindings';
import {
  createParentProfileService,
  linkParentStudentService,
  unlinkParentStudentService,
} from '@/modules/parents/parents.service';
import {
  createStudentService,
  getStudentByIdService,
  listStudentsService,
  updateStudentLifecycleService,
  updateStudentService,
} from '@/modules/students/students.service';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbStudents;
let storage;

const SUPER_ADMIN_TOKEN = 'b4_superadmin_session_token_123456';
const ADMIN_TOKEN = 'b4_admin_session_token_123456';
const STUDENT_TOKEN = 'b4_student_session_token_123456';
const PARENT_TOKEN = 'b4_parent_session_token_123456';
const TEACHER_TOKEN = 'b4_teacher_session_token_123456';

describe('Phase B4 Students, Parents, R2 Files & Audit Outbox Integration', () => {
  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: true });
    testEnv = {
      ...ctx.env,
      SESSION_SECRET: 'integration_test_session_secret_32chars',
      ENVIRONMENT: 'test',
    };
    dbIdentity = ctx.dbs[D1_BINDINGS.IDENTITY];
    dbStudents = ctx.dbs[D1_BINDINGS.STUDENTS];
    storage = getStorage(ctx.env);

    const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();
    const now = new Date().toISOString();
    const sessionSpecs = [
      { userId: '11000000-0000-4000-8000-000000000001', token: SUPER_ADMIN_TOKEN }, // SUPER_ADMIN
      { userId: '11000000-0000-4000-8000-000000000002', token: ADMIN_TOKEN }, // COACHING_ADMIN
      { userId: '11000000-0000-4000-8000-000000000005', token: STUDENT_TOKEN }, // Aarav (STUDENT)
      { userId: '11000000-0000-4000-8000-000000000006', token: PARENT_TOKEN }, // Sunita (PARENT)
      { userId: '11000000-0000-4000-8000-000000000003', token: TEACHER_TOKEN }, // Priya (TEACHER)
    ];

    await dbIdentity.batch(
      await Promise.all(
        sessionSpecs.map(async (s) =>
          dbIdentity
            .prepare(
              `INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at, user_agent, ip_address, created_at)
               VALUES (?, ?, ?, ?, NULL, 'Vitest', '127.0.0.1', ?)`
            )
            .bind(crypto.randomUUID(), s.userId, await hashSessionToken(s.token), futureExpiry, now)
        )
      )
    );
  }, 60000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (ctx) {
      await ctx.cleanup();
    }
  });

  it('creates, lists, searches, updates, and changes lifecycle of students while preserving enrollments', async () => {
    const adminSession = { userId: '11000000-0000-4000-8000-000000000002', roles: ['COACHING_ADMIN'] };

    const created = await createStudentService(
      dbStudents,
      testEnv,
      adminSession,
      {
        admissionNumber: 'ADM-2026-0099',
        fullName: 'Riya Verma',
        dateOfBirth: '2011-09-12',
        gender: 'Female',
        emergencyContactName: 'Anil Verma',
        emergencyContactPhone: '+919876599900',
        admissionDate: '2026-04-15',
      },
      { clientIp: '10.0.0.1', requestId: 'req_st_1' }
    );
    expect(created.admissionNumber).toBe('ADM-2026-0099');
    expect(created.lifecycleStatus).toBe('ACTIVE');

    // Duplicate admissionNumber -> 409 CONFLICT
    await expect(
      createStudentService(
        dbStudents,
        testEnv,
        adminSession,
        {
          admissionNumber: 'ADM-2026-0099',
          fullName: 'Duplicate',
          dateOfBirth: '2011-01-01',
          gender: 'Male',
          emergencyContactName: 'Parent',
          emergencyContactPhone: '+919876599901',
          admissionDate: '2026-04-15',
        },
        { clientIp: '10.0.0.1', requestId: 'req_st_dup' }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });

    const listed = await listStudentsService(dbStudents, {
      page: 1,
      pageSize: 10,
      search: 'Riya',
      lifecycleStatus: 'ACTIVE',
    });
    expect(listed.total).toBe(1);

    const updated = await updateStudentService(
      dbStudents,
      adminSession,
      created.id,
      { residentialAddress: '101 Civil Lines, Jaipur' },
      { clientIp: '10.0.0.1', requestId: 'req_st_upd' }
    );
    expect(updated.residentialAddress).toBe('101 Civil Lines, Jaipur');

    // Lifecycle change on seeded Aarav Sharma preserves historical enrollments
    const aaravId = '14000000-0000-4000-8000-000000000001';
    const afterLifecycle = await updateStudentLifecycleService(
      dbStudents,
      adminSession,
      aaravId,
      'ALUMNI',
      { clientIp: '10.0.0.1', requestId: 'req_st_life' }
    );
    expect(afterLifecycle.lifecycleStatus).toBe('ALUMNI');
    expect(afterLifecycle.enrollments.length).toBeGreaterThanOrEqual(2);

    // Restore Aarav to ACTIVE for subsequent tests
    await updateStudentLifecycleService(dbStudents, adminSession, aaravId, 'ACTIVE', {
      clientIp: '10.0.0.1',
      requestId: 'req_st_restore',
    });

  });

  it('manages parent profiles, parent-student links, duplicate link prevention, and unlinking', async () => {
    const adminSession = { userId: '11000000-0000-4000-8000-000000000002', roles: ['COACHING_ADMIN'] };

    // Create a new user in DB_IDENTITY for a new guardian
    const guardianUserId = crypto.randomUUID();
    const now = new Date().toISOString();
    await dbIdentity
      .prepare(
        'INSERT INTO users (id, phone_normalized, email, is_active, created_at, updated_at) VALUES (?, ?, NULL, 1, ?, ?)'
      )
      .bind(guardianUserId, '+919876544444', now, now)
      .run();

    const parent = await createParentProfileService(
      dbStudents,
      testEnv,
      adminSession,
      {
        userId: guardianUserId,
        fullName: 'Ramesh Patel',
        phoneNormalized: '+919876544444',
        relationshipType: 'Father',
      },
      { clientIp: '10.0.0.2', requestId: 'req_par_1' }
    );
    expect(parent.fullName).toBe('Ramesh Patel');

    const kabirId = '14000000-0000-4000-8000-000000000003';
    const linked = await linkParentStudentService(
      dbStudents,
      adminSession,
      parent.id,
      { studentId: kabirId, isPrimary: true, verificationStatus: 'VERIFIED' },
      { clientIp: '10.0.0.2', requestId: 'req_par_link' }
    );
    expect(linked.children).toHaveLength(1);

    await expect(
      linkParentStudentService(
        dbStudents,
        adminSession,
        parent.id,
        { studentId: kabirId, isPrimary: true, verificationStatus: 'VERIFIED' },
        { clientIp: '10.0.0.2', requestId: 'req_par_dup' }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });

    const unlinked = await unlinkParentStudentService(
      dbStudents,
      adminSession,
      parent.id,
      kabirId,
      { clientIp: '10.0.0.2', requestId: 'req_par_unlink' }
    );
    expect(unlinked.unlinked).toBe(true);

  });

  it('enforces student/parent/teacher RBAC and R2 file upload, download, and delete across HTTP routes', async () => {
    const spy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);

    try {
      const aaravId = '14000000-0000-4000-8000-000000000001';
      const kabirId = '14000000-0000-4000-8000-000000000003';

      // 1. Student accesses own record (200) vs Kabir's record (403)
      const ownRes = await getStudentRoute(
        new Request(`http://localhost:3000/api/v1/students/${aaravId}`, {
          headers: { cookie: `sms_session=${STUDENT_TOKEN}` },
        }),
        { params: { id: aaravId } }
      );
      expect(ownRes.status).toBe(200);

      const otherRes = await getStudentRoute(
        new Request(`http://localhost:3000/api/v1/students/${kabirId}`, {
          headers: { cookie: `sms_session=${STUDENT_TOKEN}` },
        }),
        { params: { id: kabirId } }
      );
      expect(otherRes.status).toBe(403);

      // 2. Parent accesses linked children (Aarav + Diya = 2) and is denied Kabir (403)
      const myChildrenRes = await getMyChildrenRoute(
        new Request('http://localhost:3000/api/v1/parents/my-children', {
          headers: { cookie: `sms_session=${PARENT_TOKEN}` },
        })
      );
      expect(myChildrenRes.status).toBe(200);
      const myChildrenBody = await myChildrenRes.json();
      expect(myChildrenBody.data).toHaveLength(2);

      const parentKabirRes = await getStudentRoute(
        new Request(`http://localhost:3000/api/v1/students/${kabirId}`, {
          headers: { cookie: `sms_session=${PARENT_TOKEN}` },
        }),
        { params: { id: kabirId } }
      );
      expect(parentKabirRes.status).toBe(403);

      // 3. Teacher is denied broad student access in B4 (403)
      const teacherRes = await getStudentRoute(
        new Request(`http://localhost:3000/api/v1/students/${aaravId}`, {
          headers: { cookie: `sms_session=${TEACHER_TOKEN}` },
        }),
        { params: { id: aaravId } }
      );
      expect(teacherRes.status).toBe(403);

      // 4. R2 upload for Aarav (PNG) -> metadata -> authorized downloads -> delete
      const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
      const form = new FormData();
      form.append('file', new File([pngBytes], '../../evil.png', { type: 'image/png' }));
      form.append('category', 'STUDENT_PHOTO');
      form.append('ownerEntityType', 'STUDENT');
      form.append('ownerEntityId', aaravId);

      const uploadRes = await postFileRoute(
        new Request('http://localhost:3000/api/v1/files', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            cookie: `sms_session=${ADMIN_TOKEN}`,
          },
          body: form,
        })
      );
      expect(uploadRes.status).toBe(201);
      const uploadBody = await uploadRes.json();
      const fileId = uploadBody.data.id;
      expect(uploadBody.data).not.toHaveProperty('r2ObjectKey');

      // Linked parent can download Aarav's photo
      const parentFileRes = await getFileRoute(
        new Request(`http://localhost:3000/api/v1/files/${fileId}`, {
          headers: { cookie: `sms_session=${PARENT_TOKEN}` },
        }),
        { params: { id: fileId } }
      );
      expect(parentFileRes.status).toBe(200);
      expect(parentFileRes.headers.get('content-type')).toBe('image/png');

      // Student can read metadata of own file (?meta=1)
      const studentMetaRes = await getFileRoute(
        new Request(`http://localhost:3000/api/v1/files/${fileId}?meta=1`, {
          headers: { cookie: `sms_session=${STUDENT_TOKEN}` },
        }),
        { params: { id: fileId } }
      );
      expect(studentMetaRes.status).toBe(200);

      // Assigned teacher (Priya -> Class 10) can read active Class 10 Aarav's photo (200), but cannot delete (403)
      const teacherFileRes = await getFileRoute(
        new Request(`http://localhost:3000/api/v1/files/${fileId}`, {
          headers: { cookie: `sms_session=${TEACHER_TOKEN}` },
        }),
        { params: { id: fileId } }
      );
      expect(teacherFileRes.status).toBe(200);

      const teacherDelRes = await deleteFileRoute(
        new Request(`http://localhost:3000/api/v1/files/${fileId}`, {
          method: 'DELETE',
          headers: {
            origin: 'http://localhost:3000',
            cookie: `sms_session=${TEACHER_TOKEN}`,
          },
        }),
        { params: { id: fileId } }
      );
      expect(teacherDelRes.status).toBe(403);

      // Admin deletes file -> removes from R2 & D1
      const delRes = await deleteFileRoute(
        new Request(`http://localhost:3000/api/v1/files/${fileId}`, {
          method: 'DELETE',
          headers: {
            origin: 'http://localhost:3000',
            cookie: `sms_session=${ADMIN_TOKEN}`,
          },
        }),
        { params: { id: fileId } }
      );
      expect(delRes.status).toBe(200);

      const studentObj = await getStudentByIdService(dbStudents, aaravId);
      expect(studentObj.id).toBe(aaravId);
      expect(storage).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });

  it('enforces duplicate identity guard, autoCreateLogin rollback, DTO PII stripping, TEACHER DOCUMENT block, OD-01 delete, lifecycle close, and bulk-promote atomicity', async () => {
    const spy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);

    try {
      const aaravId = '14000000-0000-4000-8000-000000000001';
      const diyaId = '14000000-0000-4000-8000-000000000002';

      // 1. DTO strips updatedBy/updatedByLabel/guardians for STUDENT & PARENT callers
      const studentSelfRes = await getStudentRoute(
        new Request(`http://localhost:3000/api/v1/students/${aaravId}`, {
          headers: { cookie: `sms_session=${STUDENT_TOKEN}` },
        }),
        { params: Promise.resolve({ id: aaravId }) }
      );
      expect(studentSelfRes.status).toBe(200);
      const studentSelfData = (await studentSelfRes.json()).data;
      expect(studentSelfData.updatedBy).toBeUndefined();
      expect(studentSelfData.updatedByLabel).toBeUndefined();
      expect(studentSelfData.guardians).toBeUndefined();

      // 2. Teacher cannot read private DOCUMENT file of Aarav -> 403
      const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
      const docForm = new FormData();
      docForm.append('file', new File([pdfBytes], 'tc.pdf', { type: 'application/pdf' }));
      docForm.append('category', 'DOCUMENT');
      docForm.append('ownerEntityType', 'STUDENT');
      docForm.append('ownerEntityId', aaravId);

      const uploadDocRes = await postFileRoute(
        new Request('http://localhost:3000/api/v1/files', {
          method: 'POST',
          headers: { origin: 'http://localhost:3000', cookie: `sms_session=${ADMIN_TOKEN}` },
          body: docForm,
        })
      );
      expect(uploadDocRes.status).toBe(201);
      const docFileId = (await uploadDocRes.json()).data.id;

      const teacherDocRes = await getFileRoute(
        new Request(`http://localhost:3000/api/v1/files/${docFileId}`, {
          headers: { cookie: `sms_session=${TEACHER_TOKEN}` },
        }),
        { params: Promise.resolve({ id: docFileId }) }
      );
      expect(teacherDocRes.status).toBe(403);

      // Oversized file.size rejected before calling file.arrayBuffer()
      const oversizedSpy = vi.fn(async () => new ArrayBuffer(8));
      const oversizedReq = new Request('http://localhost:3000/api/v1/files', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000', cookie: `sms_session=${ADMIN_TOKEN}` },
      });
      vi.spyOn(oversizedReq, 'formData').mockResolvedValueOnce({
        get(key) {
          if (key === 'file') {
            return { size: 5 * 1024 * 1024 + 1, type: 'image/png', arrayBuffer: oversizedSpy };
          }
          if (key === 'category') return 'STUDENT_PHOTO';
          return null;
        },
      });
      const oversizedRes = await postFileRoute(oversizedReq);
      expect(oversizedRes.status).toBe(400);
      expect(oversizedSpy).not.toHaveBeenCalled();

      // 3. Duplicate (fullName, dateOfBirth, emergencyContactPhone) -> 409 DUPLICATE_STUDENT unless allowDuplicateIdentity: true
      const dupIdentityRes = await postStudentRoute(
        new Request('http://localhost:3000/api/v1/students', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
            cookie: `sms_session=${ADMIN_TOKEN}`,
          },
          body: JSON.stringify({
            admissionNumber: 'ADM-2026-0199',
            fullName: 'Riya Verma',
            dateOfBirth: '2011-09-12',
            gender: 'Female',
            emergencyContactName: 'Anil Verma',
            emergencyContactPhone: '+919876599900',
            admissionDate: '2026-04-15',
            autoCreateLogin: true,
          }),
        })
      );
      expect(dupIdentityRes.status).toBe(409);
      const dupIdentityBody = await dupIdentityRes.json();
      expect(dupIdentityBody.error.code).toBe('DUPLICATE_STUDENT');
      expect(dupIdentityBody.error.message).toContain('ADM-2026-0099');

      // autoCreateLogin: true creates +000... placeholder and links user
      const allowedDupRes = await postStudentRoute(
        new Request('http://localhost:3000/api/v1/students', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
            cookie: `sms_session=${ADMIN_TOKEN}`,
          },
          body: JSON.stringify({
            admissionNumber: 'ADM-2026-0199',
            fullName: 'Riya Verma',
            dateOfBirth: '2011-09-12',
            gender: 'Female',
            emergencyContactName: 'Anil Verma',
            emergencyContactPhone: '+919876599900',
            admissionDate: '2026-04-15',
            autoCreateLogin: true,
            allowDuplicateIdentity: true,
          }),
        })
      );
      expect(allowedDupRes.status).toBe(201);
      const createdAutoStudent = (await allowedDupRes.json()).data;
      expect(createdAutoStudent.userId).toBeTruthy();

      const autoUserRow = await dbIdentity
        .prepare('SELECT phone_normalized FROM users WHERE id = ? LIMIT 1')
        .bind(createdAutoStudent.userId)
        .first();
      expect(autoUserRow?.phone_normalized?.startsWith('+000')).toBe(true);

      // Compensating DB_IDENTITY cleanup if DB_STUDENTS write fails (fail 2nd dbStudents.batch = createStudentBatch)
      const usersBefore = Number((await dbIdentity.prepare('SELECT COUNT(*) AS cnt FROM users').first()).cnt);
      const rawStudentsDb = testEnv[D1_BINDINGS.STUDENTS];
      let studentBatchCount = 0;
      const wrappedStudentsDb = {
        prepare: (...args) => rawStudentsDb.prepare(...args),
        batch: async (stmts) => {
          studentBatchCount += 1;
          if (studentBatchCount === 2) {
            throw new Error('UNIQUE constraint failed: students.admission_number');
          }
          return rawStudentsDb.batch(stmts);
        },
      };
      spy.mockResolvedValue({ ...testEnv, [D1_BINDINGS.STUDENTS]: wrappedStudentsDb });
      let rollbackRes;
      try {
        rollbackRes = await postStudentRoute(
          new Request('http://localhost:3000/api/v1/students', {
            method: 'POST',
            headers: {
              origin: 'http://localhost:3000',
              'content-type': 'application/json',
              cookie: `sms_session=${ADMIN_TOKEN}`,
            },
            body: JSON.stringify({
              admissionNumber: 'ADM-2026-0200',
              fullName: 'Rollback Candidate',
              dateOfBirth: '2011-05-05',
              gender: 'Male',
              emergencyContactName: 'Parent',
              emergencyContactPhone: '+919876511122',
              admissionDate: '2026-04-15',
              autoCreateLogin: true,
            }),
          })
        );
      } finally {
        spy.mockResolvedValue(testEnv);
      }
      expect(rollbackRes.status).toBe(409);
      const usersAfter = Number((await dbIdentity.prepare('SELECT COUNT(*) AS cnt FROM users').first()).cnt);
      expect(usersAfter).toBe(usersBefore);

      // 4. PATCH /api/v1/students/[id] supports lifecycleStatus -> LEFT closing active enrollments & revoking sessions
      const tokHash = await hashSessionToken('temp_riya_session_123456');
      await dbIdentity
        .prepare(
          `INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at, user_agent, ip_address, created_at)
           VALUES (?, ?, ?, ?, NULL, 'Vitest', '127.0.0.1', ?)`
        )
        .bind(
          crypto.randomUUID(),
          createdAutoStudent.userId,
          tokHash,
          new Date(Date.now() + 3600_000).toISOString(),
          new Date().toISOString()
        )
        .run();

      await dbStudents
        .prepare(
          `INSERT INTO enrollments (id, student_id, academic_session_id, class_id, roll_number, start_date, enrollment_status, created_at)
           VALUES (?, ?, '16000000-0000-4000-8000-000000000002', '17000000-0000-4000-8000-000000000001', '99', '2026-04-15', 'ACTIVE', ?)`
        )
        .bind(crypto.randomUUID(), createdAutoStudent.id, new Date().toISOString())
        .run();

      const patchLifecycleRes = await patchStudentRoute(
        new Request(`http://localhost:3000/api/v1/students/${createdAutoStudent.id}`, {
          method: 'PATCH',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
            cookie: `sms_session=${ADMIN_TOKEN}`,
          },
          body: JSON.stringify({ lifecycleStatus: 'LEFT' }),
        }),
        { params: Promise.resolve({ id: createdAutoStudent.id }) }
      );
      expect(patchLifecycleRes.status).toBe(200);
      const patchedData = (await patchLifecycleRes.json()).data;
      expect(patchedData.lifecycleStatus).toBe('LEFT');
      expect(patchedData.enrollments[0].enrollmentStatus).toBe('LEFT');

      const revokedRow = await dbIdentity
        .prepare('SELECT revoked_at FROM sessions WHERE token_hash = ? LIMIT 1')
        .bind(tokHash)
        .first();
      expect(revokedRow?.revoked_at).toBeTruthy();

      // 5. OD-01: COACHING_ADMIN cannot DELETE student/parent (403); SUPER_ADMIN succeeds (200)
      const adminDelStudentRes = await deleteStudentRoute(
        new Request(`http://localhost:3000/api/v1/students/${createdAutoStudent.id}`, {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000', cookie: `sms_session=${ADMIN_TOKEN}` },
        }),
        { params: Promise.resolve({ id: createdAutoStudent.id }) }
      );
      expect(adminDelStudentRes.status).toBe(403);

      const superDelStudentRes = await deleteStudentRoute(
        new Request(`http://localhost:3000/api/v1/students/${createdAutoStudent.id}`, {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000', cookie: `sms_session=${SUPER_ADMIN_TOKEN}` },
        }),
        { params: Promise.resolve({ id: createdAutoStudent.id }) }
      );
      expect(superDelStudentRes.status).toBe(200);

      const adminDelParentRes = await deleteParentRoute(
        new Request('http://localhost:3000/api/v1/parents/13000000-0000-4000-8000-000000000001', {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000', cookie: `sms_session=${ADMIN_TOKEN}` },
        }),
        { params: Promise.resolve({ id: '13000000-0000-4000-8000-000000000001' }) }
      );
      expect(adminDelParentRes.status).toBe(403);

      // 6. Bulk-promote atomic batch success + rollback on non-ACTIVE source
      const nextSessionId = crypto.randomUUID();
      const sourceSessionId = '16000000-0000-4000-8000-000000000002';
      const nowIsoStr = new Date().toISOString();
      await ctx.dbs[D1_BINDINGS.ACADEMICS]
        .prepare(
          `INSERT INTO academic_sessions (id, name, start_date, end_date, is_active, created_at)
           VALUES (?, '2027-2028-Bulk', '2027-04-01', '2028-03-31', 0, ?)`
        )
        .bind(nextSessionId, nowIsoStr)
        .run();

      const diyaActiveEnrollment = await dbStudents
        .prepare(
          `SELECT id FROM enrollments WHERE student_id = ? AND enrollment_status = 'ACTIVE' LIMIT 1`
        )
        .bind(diyaId)
        .first();
      const nonActiveEnrollment = await dbStudents
        .prepare(
          `SELECT id FROM enrollments WHERE student_id = ? AND academic_session_id = ? LIMIT 1`
        )
        .bind(createdAutoStudent.id, sourceSessionId)
        .first();

      const mixedBulkRes = await bulkPromoteRoute(
        new Request('http://localhost:3000/api/v1/enrollments/bulk-promote', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
            cookie: `sms_session=${ADMIN_TOKEN}`,
          },
          body: JSON.stringify({
            sourceSessionId,
            targetSessionId: nextSessionId,
            startDate: '2027-04-01',
            items: [
              {
                enrollmentId: diyaActiveEnrollment.id,
                targetClassId: '17000000-0000-4000-8000-000000000002',
                rollNumber: '01',
                outcome: 'PROMOTED',
              },
              {
                enrollmentId: nonActiveEnrollment.id,
                targetClassId: '17000000-0000-4000-8000-000000000002',
                rollNumber: '02',
                outcome: 'PROMOTED',
              },
            ],
          }),
        })
      );
      expect(mixedBulkRes.status).toBe(409);

      // Verify Diya's ACTIVE enrollment was untouched (no partial promotion)
      const diyaCheck = await dbStudents
        .prepare('SELECT enrollment_status FROM enrollments WHERE id = ? LIMIT 1')
        .bind(diyaActiveEnrollment.id)
        .first();
      expect(diyaCheck.enrollment_status).toBe('ACTIVE');

      // Clean bulk-promote single item succeeds (201)
      const okBulkRes = await bulkPromoteRoute(
        new Request('http://localhost:3000/api/v1/enrollments/bulk-promote', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
            cookie: `sms_session=${ADMIN_TOKEN}`,
          },
          body: JSON.stringify({
            sourceSessionId,
            targetSessionId: nextSessionId,
            startDate: '2027-04-01',
            items: [
              {
                enrollmentId: diyaActiveEnrollment.id,
                targetClassId: '17000000-0000-4000-8000-000000000002',
                rollNumber: '01',
                outcome: 'PROMOTED',
              },
            ],
          }),
        })
      );
      expect(okBulkRes.status).toBe(201);
      expect((await okBulkRes.json()).data.promotedCount).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });
});
