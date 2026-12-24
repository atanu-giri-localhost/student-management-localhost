import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GET as listExamMarksRoute,
  POST as createExamMarkRoute,
} from '@/app/api/v1/exam-marks/route';
import {
  GET as getExamMarkRoute,
  PATCH as updateExamMarkRoute,
} from '@/app/api/v1/exam-marks/[id]/route';
import { GET as getExamResultsRoute } from '@/app/api/v1/examinations/[id]/results/route';
import {
  GET as getExaminationRoute,
  PATCH as updateExaminationRoute,
} from '@/app/api/v1/examinations/[id]/route';
import {
  GET as listExamSubjectsRoute,
  POST as createExamSubjectRoute,
} from '@/app/api/v1/examinations/[id]/subjects/route';
import {
  GET as getExamSubjectRoute,
  PATCH as updateExamSubjectRoute,
} from '@/app/api/v1/examinations/[id]/subjects/[subjectEntryId]/route';
import {
  GET as listExaminationsRoute,
  POST as createExaminationRoute,
} from '@/app/api/v1/examinations/route';
import {
  GET as getGradingScaleRoute,
  PATCH as updateGradingScaleRoute,
} from '@/app/api/v1/grading-scales/[id]/route';
import {
  GET as listGradingScalesRoute,
  POST as createGradingScaleRoute,
} from '@/app/api/v1/grading-scales/route';
import {
  GET as listPerformanceRecordsRoute,
  POST as createPerformanceRecordRoute,
} from '@/app/api/v1/performance/records/route';
import { GET as getStudentResultsRoute } from '@/app/api/v1/performance/students/[studentId]/results/route';
import { POST as bulkCreatePerformanceRecordsRoute } from '@/app/api/v1/performance/records/bulk/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import {
  getClassExamResultsService,
  getStudentExamResultsService,
  matchGradingScale,
  upsertExamMarkService,
} from '@/modules/performance/performance.service';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbAcademics;
let dbPerformance;

let workerEnvSpy;

const SUPER_ADMIN_TOKEN = 'b7_superadmin_token_123456';
const ADMIN_TOKEN = 'b7_admin_token_123456';
const TEACHER_PRIYA_TOKEN = 'b7_teacher_priya_token_123456';
const TEACHER_VIKRAM_TOKEN = 'b7_teacher_vikram_token_123456';
const STUDENT_TOKEN = 'b7_student_token_123456';
const PARENT_TOKEN = 'b7_parent_token_123456';

const SEED_SESSION_2026 = '16000000-0000-4000-8000-000000000002';
const SEED_CLASS_10 = '17000000-0000-4000-8000-000000000002';
const SEED_CLASS_11 = '17000000-0000-4000-8000-000000000003';

const SEED_MATH_10 = '18000000-0000-4000-8000-000000000001';
const SEED_SCI_10 = '18000000-0000-4000-8000-000000000002';
const SEED_ENG_10 = '18000000-0000-4000-8000-000000000003';

const SEED_TEACHER_VIKRAM = '1b000000-0000-4000-8000-000000000002';
const SEED_STUDENT_AARAV = '14000000-0000-4000-8000-000000000001';
const SEED_STUDENT_DIYA = '14000000-0000-4000-8000-000000000002';
const SEED_STUDENT_KABIR = '14000000-0000-4000-8000-000000000003';

const SEED_ENROLLMENT_AARAV_10 = '1a000000-0000-4000-8000-000000000002';
const SEED_ENROLLMENT_DIYA_09 = '1a000000-0000-4000-8000-000000000003';
const SEED_ENROLLMENT_KABIR_10 = '1a000000-0000-4000-8000-000000000004';

const SEED_EXAM_1 = '22000000-0000-4000-8000-000000000001';
const SEED_EXAM_SUBJECT_MATH_10 = '23000000-0000-4000-8000-000000000001';

function makeRequest(url, { method = 'GET', token = ADMIN_TOKEN, body } = {}) {
  const headers = new Headers();
  if (token) {
    headers.set('cookie', `sms_session=${token}`);
  }
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('origin', 'http://localhost:3000');
  }
  if (body !== undefined) {
    headers.set('content-type', 'application/json');
  }
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Phase B7 Performance Multi-D1 Integration', () => {
  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: true });
    testEnv = {
      ...ctx.env,
      SESSION_SECRET: 'integration_test_session_secret_32chars',
      ENVIRONMENT: 'test',
    };
    dbIdentity = ctx.dbs[D1_BINDINGS.IDENTITY];
    dbAcademics = ctx.dbs[D1_BINDINGS.ACADEMICS];
    dbPerformance = ctx.dbs[D1_BINDINGS.PERFORMANCE];


    workerEnvSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);

    const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();
    const now = new Date().toISOString();
    const sessionSpecs = [
      { userId: '11000000-0000-4000-8000-000000000001', token: SUPER_ADMIN_TOKEN },
      { userId: '11000000-0000-4000-8000-000000000002', token: ADMIN_TOKEN },
      { userId: '11000000-0000-4000-8000-000000000003', token: TEACHER_PRIYA_TOKEN },
      { userId: '11000000-0000-4000-8000-000000000004', token: TEACHER_VIKRAM_TOKEN },
      { userId: '11000000-0000-4000-8000-000000000005', token: STUDENT_TOKEN },
      { userId: '11000000-0000-4000-8000-000000000006', token: PARENT_TOKEN },
    ];

    await dbIdentity.batch(
      await Promise.all(
        sessionSpecs.map(async (s) =>
          dbIdentity
            .prepare(
              `INSERT INTO sessions (id, user_id, token_hash, ip_address, user_agent, expires_at, created_at)
               VALUES (?, ?, ?, '127.0.0.1', 'vitest', ?, ?)`
            )
            .bind(
              crypto.randomUUID(),
              s.userId,
              await hashSessionToken(s.token, testEnv.SESSION_SECRET),
              futureExpiry,
              now
            )
        )
      )
    );
  }, 60_000);

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    if (ctx) {
      await ctx.cleanup();
    }
  }, 30_000);

  it('supports examinations CRUD and DB_ACADEMICS session validation', async () => {
    // Reject nonexistent academic session
    const badSessionRes = await createExaminationRoute(
      makeRequest('http://localhost:3000/api/v1/examinations', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          academicSessionId: '99999999-0000-4000-8000-000000000001',
          name: 'Orphan Exam',
          examType: 'UNIT_TEST',
          startDate: '2026-09-01',
          endDate: '2026-09-02',
        },
      })
    );
    expect(badSessionRes.status).toBe(400);

    // Create unpublished examination as COACHING_ADMIN
    const createRes = await createExaminationRoute(
      makeRequest('http://localhost:3000/api/v1/examinations', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          academicSessionId: SEED_SESSION_2026,
          name: 'Half Yearly 2026',
          examType: 'HALF_YEARLY',
          startDate: '2026-10-10',
          endDate: '2026-10-15',
          isPublished: false,
        },
      })
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    const examId = createdBody.data.id;
    expect(createdBody.data.isPublished).toBe(false);



    // Retrieve examination
    const getRes = await getExaminationRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${examId}`, {
        token: TEACHER_PRIYA_TOKEN,
      }),
      { params: Promise.resolve({ id: examId }) }
    );
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).data.name).toBe('Half Yearly 2026');

    // Update isPublished = true as SUPER_ADMIN
    const patchRes = await updateExaminationRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${examId}`, {
        method: 'PATCH',
        token: SUPER_ADMIN_TOKEN,
        body: { isPublished: true },
      }),
      { params: Promise.resolve({ id: examId }) }
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).data.isPublished).toBe(true);

    // List examinations filtered by examType
    const listRes = await listExaminationsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/examinations?academicSessionId=${SEED_SESSION_2026}&examType=HALF_YEARLY`,
        { token: ADMIN_TOKEN }
      )
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.data.some((e) => e.id === examId)).toBe(true);
  });

  it('supports exam subjects creation, duplicate 409, and DB_ACADEMICS.class_subjects validation', async () => {
    // Reject unmapped class/subject (Class 11 has no class_subjects in seed)
    const unmappedRes = await createExamSubjectRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${SEED_EXAM_1}/subjects`, {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          classId: SEED_CLASS_11,
          subjectId: SEED_MATH_10,
          examDate: '2026-08-12',
          maxMarks: 100,
          passingMarks: 35,
        },
      }),
      { params: Promise.resolve({ id: SEED_EXAM_1 }) }
    );
    expect(unmappedRes.status).toBe(400);

    // Create valid exam subject (Class 10 Science in Unit Test 1)
    const createRes = await createExamSubjectRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${SEED_EXAM_1}/subjects`, {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          classId: SEED_CLASS_10,
          subjectId: SEED_SCI_10,
          examDate: '2026-08-11',
          maxMarks: 100,
          passingMarks: 35,
        },
      }),
      { params: Promise.resolve({ id: SEED_EXAM_1 }) }
    );
    expect(createRes.status).toBe(201);
    const subjectEntryId = (await createRes.json()).data.id;

    // Duplicate (examinationId, classId, subjectId) returns 409
    const dupRes = await createExamSubjectRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${SEED_EXAM_1}/subjects`, {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          classId: SEED_CLASS_10,
          subjectId: SEED_SCI_10,
          examDate: '2026-08-11',
          maxMarks: 100,
          passingMarks: 35,
        },
      }),
      { params: Promise.resolve({ id: SEED_EXAM_1 }) }
    );
    expect(dupRes.status).toBe(409);

    // Get and update exam subject
    const getRes = await getExamSubjectRoute(
      makeRequest(
        `http://localhost:3000/api/v1/examinations/${SEED_EXAM_1}/subjects/${subjectEntryId}`,
        { token: TEACHER_PRIYA_TOKEN }
      ),
      { params: Promise.resolve({ id: SEED_EXAM_1, subjectEntryId }) }
    );
    expect(getRes.status).toBe(200);

    const patchRes = await updateExamSubjectRoute(
      makeRequest(
        `http://localhost:3000/api/v1/examinations/${SEED_EXAM_1}/subjects/${subjectEntryId}`,
        {
          method: 'PATCH',
          token: ADMIN_TOKEN,
          body: { passingMarks: 40 },
        }
      ),
      { params: Promise.resolve({ id: SEED_EXAM_1, subjectEntryId }) }
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).data.passingMarks).toBe(40);

    // List exam subjects
    const listRes = await listExamSubjectsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/examinations/${SEED_EXAM_1}/subjects?classId=${SEED_CLASS_10}`,
        { token: ADMIN_TOKEN }
      ),
      { params: Promise.resolve({ id: SEED_EXAM_1 }) }
    );
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).data.length).toBeGreaterThanOrEqual(2);
  });

  it('supports exam marks validation, duplicate 409, enrollment validation, update, and published-exam lock with admin audit', async () => {
    // Create an unpublished exam + Math 10 subject so Class 10 CLASS_TEACHER Priya can enter marks before publication
    const draftExamRes = await createExaminationRoute(
      makeRequest('http://localhost:3000/api/v1/examinations', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          academicSessionId: SEED_SESSION_2026,
          name: 'Draft Quiz for Teacher Entry',
          examType: 'UNIT_TEST',
          startDate: '2026-10-10',
          endDate: '2026-10-12',
          isPublished: false,
        },
      })
    );
    expect(draftExamRes.status).toBe(201);
    const draftExamId = (await draftExamRes.json()).data.id;

    const draftSubjRes = await createExamSubjectRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${draftExamId}/subjects`, {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          classId: SEED_CLASS_10,
          subjectId: SEED_MATH_10,
          examDate: '2026-10-10',
          maxMarks: 50,
          passingMarks: 18,
        },
      }),
      { params: Promise.resolve({ id: draftExamId }) }
    );
    expect(draftSubjRes.status).toBe(201);
    const draftMathSubjId = (await draftSubjRes.json()).data.id;

    // Reject marksObtained > maxMarks (maxMarks = 50)
    const overMaxRes = await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: TEACHER_PRIYA_TOKEN,
        body: {
          examSubjectId: draftMathSubjId,
          enrollmentId: SEED_ENROLLMENT_KABIR_10,
          isAbsent: false,
          marksObtained: 55,
        },
      })
    );
    expect(overMaxRes.status).toBe(400);

    // Reject isAbsent = true with marksObtained != null
    const absentWithMarksRes = await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: TEACHER_PRIYA_TOKEN,
        body: {
          examSubjectId: draftMathSubjId,
          enrollmentId: SEED_ENROLLMENT_KABIR_10,
          isAbsent: true,
          marksObtained: 10,
        },
      })
    );
    expect(absentWithMarksRes.status).toBe(400);

    // Reject enrollment from wrong class (Diya is Class 9, exam subject is Class 10)
    const wrongClassRes = await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          examSubjectId: draftMathSubjId,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          isAbsent: false,
          marksObtained: 30,
        },
      })
    );
    expect(wrongClassRes.status).toBe(400);

    // Class 10 CLASS_TEACHER Priya records Kabir's Math 10 mark while exam is unpublished
    const createRes = await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: TEACHER_PRIYA_TOKEN,
        body: {
          examSubjectId: draftMathSubjId,
          enrollmentId: SEED_ENROLLMENT_KABIR_10,
          isAbsent: false,
          marksObtained: 41.5,
          remarks: 'Good improvement',
        },
      })
    );
    expect(createRes.status).toBe(201);
    const markId = (await createRes.json()).data.id;

    // Duplicate (examSubjectId, enrollmentId) returns 409
    const dupRes = await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: TEACHER_PRIYA_TOKEN,
        body: {
          examSubjectId: draftMathSubjId,
          enrollmentId: SEED_ENROLLMENT_KABIR_10,
          isAbsent: false,
          marksObtained: 42,
        },
      })
    );
    expect(dupRes.status).toBe(409);

    // Retrieve & update mark before publishing
    const getRes = await getExamMarkRoute(
      makeRequest(`http://localhost:3000/api/v1/exam-marks/${markId}`, {
        token: TEACHER_PRIYA_TOKEN,
      }),
      { params: Promise.resolve({ id: markId }) }
    );
    expect(getRes.status).toBe(200);

    const patchRes = await updateExamMarkRoute(
      makeRequest(`http://localhost:3000/api/v1/exam-marks/${markId}`, {
        method: 'PATCH',
        token: TEACHER_PRIYA_TOKEN,
        body: { marksObtained: 45, remarks: 'Rechecked' },
      }),
      { params: Promise.resolve({ id: markId }) }
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).data.marksObtained).toBe(45);

    // Publish exam: TEACHER writes now return 409 CONFLICT, while ADMIN override writes a CORRECTION audit_outbox row
    const publishRes = await updateExaminationRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${draftExamId}`, {
        method: 'PATCH',
        token: ADMIN_TOKEN,
        body: { isPublished: true },
      }),
      { params: Promise.resolve({ id: draftExamId }) }
    );
    expect(publishRes.status).toBe(200);

    const teacherLockedCreateRes = await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: TEACHER_PRIYA_TOKEN,
        body: {
          examSubjectId: draftMathSubjId,
          enrollmentId: SEED_ENROLLMENT_AARAV_10,
          isAbsent: false,
          marksObtained: 40,
        },
      })
    );
    expect(teacherLockedCreateRes.status).toBe(409);

    const teacherLockedPatchRes = await updateExamMarkRoute(
      makeRequest(`http://localhost:3000/api/v1/exam-marks/${markId}`, {
        method: 'PATCH',
        token: TEACHER_PRIYA_TOKEN,
        body: { marksObtained: 46 },
      }),
      { params: Promise.resolve({ id: markId }) }
    );
    expect(teacherLockedPatchRes.status).toBe(409);

    const adminCorrectionRes = await updateExamMarkRoute(
      makeRequest(`http://localhost:3000/api/v1/exam-marks/${markId}`, {
        method: 'PATCH',
        token: ADMIN_TOKEN,
        body: { marksObtained: 47, remarks: 'Admin correction after publish' },
      }),
      { params: Promise.resolve({ id: markId }) }
    );
    expect(adminCorrectionRes.status).toBe(200);

    const correctionAuditCount = await dbPerformance
      .prepare(
        "SELECT COUNT(*) AS total FROM audit_outbox WHERE entity_type = 'EXAM_MARK' AND entity_id = ? AND action = 'CORRECTION'"
      )
      .bind(markId)
      .first('total');
    expect(Number(correctionAuditCount)).toBe(1);

    // Also verify lowering maxMarks below recorded mark (47) returns 409 CONFLICT
    const lowerMaxRes = await updateExamSubjectRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${draftExamId}/subjects/${draftMathSubjId}`, {
        method: 'PATCH',
        token: ADMIN_TOKEN,
        body: { maxMarks: 40 },
      }),
      { params: Promise.resolve({ id: draftExamId, subjectEntryId: draftMathSubjId }) }
    );
    expect(lowerMaxRes.status).toBe(409);

    // List exam marks
    const listRes = await listExamMarksRoute(
      makeRequest(
        `http://localhost:3000/api/v1/exam-marks?examSubjectId=${SEED_EXAM_SUBJECT_MATH_10}`,
        { token: ADMIN_TOKEN }
      )
    );
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).data.length).toBeGreaterThanOrEqual(1);
  });

  it('supports grading scales CRUD, overlap rejection (409), and duplicate key (409)', async () => {
    // Overlapping range with seeded 'Draft Standard Scale 2026' (A+: 90-100)
    const overlapRes = await createGradingScaleRoute(
      makeRequest('http://localhost:3000/api/v1/grading-scales', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          academicSessionId: SEED_SESSION_2026,
          name: 'Draft Standard Scale 2026',
          gradeLabel: 'S',
          minPercentage: 95,
          maxPercentage: 100,
          gradePoint: 10,
          effectiveFrom: '2026-04-01',
        },
      })
    );
    expect(overlapRes.status).toBe(409);

    // Create a distinct non-overlapping scale
    const createRes = await createGradingScaleRoute(
      makeRequest('http://localhost:3000/api/v1/grading-scales', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          academicSessionId: SEED_SESSION_2026,
          name: 'Custom Merit Scale 2026',
          gradeLabel: 'DISTINCTION',
          minPercentage: 75,
          maxPercentage: 100,
          gradePoint: 10,
          isPassing: true,
          effectiveFrom: '2026-04-01',
        },
      })
    );
    expect(createRes.status).toBe(201);
    const scaleId = (await createRes.json()).data.id;

    // Duplicate (name, gradeLabel, effectiveFrom) -> 409
    const dupRes = await createGradingScaleRoute(
      makeRequest('http://localhost:3000/api/v1/grading-scales', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          academicSessionId: SEED_SESSION_2026,
          name: 'Custom Merit Scale 2026',
          gradeLabel: 'DISTINCTION',
          minPercentage: 0,
          maxPercentage: 74.99,
          effectiveFrom: '2026-04-01',
          isActive: false,
        },
      })
    );
    expect(dupRes.status).toBe(409);

    // Retrieve, update, list
    const getRes = await getGradingScaleRoute(
      makeRequest(`http://localhost:3000/api/v1/grading-scales/${scaleId}`, {
        token: ADMIN_TOKEN,
      }),
      { params: Promise.resolve({ id: scaleId }) }
    );
    expect(getRes.status).toBe(200);

    const patchRes = await updateGradingScaleRoute(
      makeRequest(`http://localhost:3000/api/v1/grading-scales/${scaleId}`, {
        method: 'PATCH',
        token: SUPER_ADMIN_TOKEN,
        body: { minPercentage: 80 },
      }),
      { params: Promise.resolve({ id: scaleId }) }
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).data.minPercentage).toBe(80);

    const listRes = await listGradingScalesRoute(
      makeRequest('http://localhost:3000/api/v1/grading-scales?name=Custom%20Merit%20Scale%202026', {
        token: ADMIN_TOKEN,
      })
    );
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).data).toHaveLength(1);
  });

  it('computes getStudentExamResultsService and getClassExamResultsService accurately (published guard, incomplete, absent=0 fail, 2-decimal percentage)', async () => {
    // Create an unpublished exam and a published exam with 2 subjects to test all edge cases
    const unpubExamRes = await createExaminationRoute(
      makeRequest('http://localhost:3000/api/v1/examinations', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          academicSessionId: SEED_SESSION_2026,
          name: 'Unpublished Quiz',
          examType: 'MONTHLY_TEST',
          startDate: '2026-11-01',
          endDate: '2026-11-02',
          isPublished: false,
        },
      })
    );
    const unpubExamId = (await unpubExamRes.json()).data.id;

    // Student cannot see unpublished exam; Admin can
    const studentVisible = await getStudentExamResultsService(
      dbPerformance,
      testEnv,
      { roles: ['STUDENT'] },
      { studentId: SEED_STUDENT_AARAV }
    );
    expect(studentVisible.results.some((r) => r.examination.id === unpubExamId)).toBe(false);

    const adminVisible = await getStudentExamResultsService(
      dbPerformance,
      testEnv,
      { roles: ['COACHING_ADMIN'] },
      { studentId: SEED_STUDENT_AARAV }
    );
    expect(adminVisible.results.some((r) => r.examination.id === unpubExamId)).toBe(true);

    // Create a published exam for Class 10 with Math (max 30, pass 12) & English (max 40, pass 15)
    const pubExamRes = await createExaminationRoute(
      makeRequest('http://localhost:3000/api/v1/examinations', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          academicSessionId: SEED_SESSION_2026,
          name: 'Monthly Test Nov 2026',
          examType: 'MONTHLY_TEST',
          startDate: '2026-11-10',
          endDate: '2026-11-12',
          isPublished: true,
        },
      })
    );
    const pubExamId = (await pubExamRes.json()).data.id;

    const mathSubRes = await createExamSubjectRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${pubExamId}/subjects`, {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          classId: SEED_CLASS_10,
          subjectId: SEED_MATH_10,
          examDate: '2026-11-10',
          maxMarks: 30,
          passingMarks: 12,
        },
      }),
      { params: Promise.resolve({ id: pubExamId }) }
    );
    const mathSubId = (await mathSubRes.json()).data.id;

    const engSubRes = await createExamSubjectRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${pubExamId}/subjects`, {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          classId: SEED_CLASS_10,
          subjectId: SEED_ENG_10,
          examDate: '2026-11-12',
          maxMarks: 40,
          passingMarks: 15,
        },
      }),
      { params: Promise.resolve({ id: pubExamId }) }
    );
    const engSubId = (await engSubRes.json()).data.id;

    // Aarav: Math = 25/30, English = MISSING -> incomplete: true, percentage = 25/30 = 83.33%
    await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          examSubjectId: mathSubId,
          enrollmentId: SEED_ENROLLMENT_AARAV_10,
          isAbsent: false,
          marksObtained: 25,
        },
      })
    );

    const aaravRes = await getStudentExamResultsService(
      dbPerformance,
      testEnv,
      { roles: ['STUDENT'] },
      { studentId: SEED_STUDENT_AARAV, examinationId: pubExamId }
    );
    expect(aaravRes.results).toHaveLength(1);
    const aaravSummary = aaravRes.results[0];
    expect(aaravSummary.incomplete).toBe(true);
    expect(aaravSummary.gradedMaxMarks).toBe(30);
    expect(aaravSummary.totalScheduledMaxMarks).toBe(70);
    expect(aaravSummary.percentage).toBe(83.33);
    expect(aaravSummary.overallPassed).toBe(false);

    // Kabir: Math = 28/30, English = ABSENT -> absent counts as 0 in denominator (28/70 = 40.00%), fail
    await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          examSubjectId: mathSubId,
          enrollmentId: SEED_ENROLLMENT_KABIR_10,
          isAbsent: false,
          marksObtained: 28,
        },
      })
    );
    await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          examSubjectId: engSubId,
          enrollmentId: SEED_ENROLLMENT_KABIR_10,
          isAbsent: true,
          marksObtained: null,
        },
      })
    );

    const kabirRes = await getStudentExamResultsService(
      dbPerformance,
      testEnv,
      { roles: ['COACHING_ADMIN'] },
      { studentId: SEED_STUDENT_KABIR, examinationId: pubExamId }
    );
    const kabirSummary = kabirRes.results[0];
    expect(kabirSummary.incomplete).toBe(false);
    expect(kabirSummary.absentCount).toBe(1);
    expect(kabirSummary.totalMarksObtained).toBe(28);
    expect(kabirSummary.gradedMaxMarks).toBe(70);
    expect(kabirSummary.percentage).toBe(40);
    expect(kabirSummary.overallPassed).toBe(false);
    expect(kabirSummary.grade?.gradeLabel).toBe('D');

    // Class exam results service
    const classResults = await getClassExamResultsService(dbPerformance, testEnv, {
      examinationId: pubExamId,
      classId: SEED_CLASS_10,
      page: 1,
      pageSize: 20,
    });
    expect(classResults.pagination.total).toBe(2);
    expect(classResults.results).toHaveLength(2);
  });

  it('enforces RBAC and isolation across all performance HTTP routes plus fail-closed DB checks', async () => {
    // 1. Unauthenticated -> 401
    expect(
      (await listExaminationsRoute(makeRequest('http://localhost:3000/api/v1/examinations', { token: null })))
        .status
    ).toBe(401);

    // 2. STUDENT / PARENT management -> 403
    expect(
      (
        await createExaminationRoute(
          makeRequest('http://localhost:3000/api/v1/examinations', {
            method: 'POST',
            token: STUDENT_TOKEN,
            body: {
              academicSessionId: SEED_SESSION_2026,
              name: 'Student Exam',
              examType: 'UNIT_TEST',
              startDate: '2026-11-01',
              endDate: '2026-11-02',
            },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await createGradingScaleRoute(
          makeRequest('http://localhost:3000/api/v1/grading-scales', {
            method: 'POST',
            token: PARENT_TOKEN,
            body: {
              name: 'Parent Scale',
              gradeLabel: 'A',
              minPercentage: 80,
              maxPercentage: 100,
              effectiveFrom: '2026-04-01',
            },
          })
        )
      ).status
    ).toBe(403);

    // 3. REGULAR_TEACHER Vikram cannot write Class 10 exam marks -> 403 (daily performance allowed)
    const unassignedMarkRes = await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: TEACHER_VIKRAM_TOKEN,
        body: {
          examSubjectId: SEED_EXAM_SUBJECT_MATH_10,
          enrollmentId: SEED_ENROLLMENT_AARAV_10,
          isAbsent: false,
          marksObtained: 40,
        },
      })
    );
    expect(unassignedMarkRes.status).toBe(403);

    // Assigned teacher Vikram creates daily performance record for Class 10 Math
    const perfRecordRes = await createPerformanceRecordRoute(
      makeRequest('http://localhost:3000/api/v1/performance/records', {
        method: 'POST',
        token: TEACHER_VIKRAM_TOKEN,
        body: {
          enrollmentId: SEED_ENROLLMENT_AARAV_10,
          subjectId: SEED_MATH_10,
          evaluationDate: '2026-11-25',
          category: 'CLASS_TEST',
          marksObtained: 19,
          maxMarks: 20,
          remarks: 'Excellent analytical speed',
        },
      })
    );
    expect(perfRecordRes.status).toBe(201);

    // Inactive teacher -> 403
    await dbAcademics
      .prepare(`UPDATE teacher_profiles SET employment_status = 'INACTIVE' WHERE id = ?`)
      .bind(SEED_TEACHER_VIKRAM)
      .run();
    try {
      const inactiveTeacherRes = await createPerformanceRecordRoute(
        makeRequest('http://localhost:3000/api/v1/performance/records', {
          method: 'POST',
          token: TEACHER_VIKRAM_TOKEN,
          body: {
            enrollmentId: SEED_ENROLLMENT_AARAV_10,
            subjectId: SEED_MATH_10,
            evaluationDate: '2026-11-26',
            category: 'HOMEWORK',
            remarks: 'Should be blocked',
          },
        })
      );
      expect(inactiveTeacherRes.status).toBe(403);
    } finally {
      await dbAcademics
        .prepare(`UPDATE teacher_profiles SET employment_status = 'ACTIVE' WHERE id = ?`)
        .bind(SEED_TEACHER_VIKRAM)
        .run();
    }

    // 4. STUDENT own results (200) vs other student (403)
    const ownResultsRes = await getStudentResultsRoute(
      makeRequest(`http://localhost:3000/api/v1/performance/students/${SEED_STUDENT_AARAV}/results`, {
        token: STUDENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_AARAV }) }
    );
    expect(ownResultsRes.status).toBe(200);

    const otherResultsRes = await getStudentResultsRoute(
      makeRequest(`http://localhost:3000/api/v1/performance/students/${SEED_STUDENT_KABIR}/results`, {
        token: STUDENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_KABIR }) }
    );
    expect(otherResultsRes.status).toBe(403);

    // 5. PARENT verified child (200) vs unlinked child (403)
    const verifiedChildRes = await getStudentResultsRoute(
      makeRequest(`http://localhost:3000/api/v1/performance/students/${SEED_STUDENT_DIYA}/results`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_DIYA }) }
    );
    expect(verifiedChildRes.status).toBe(200);

    const unlinkedChildRes = await getStudentResultsRoute(
      makeRequest(`http://localhost:3000/api/v1/performance/students/${SEED_STUDENT_KABIR}/results`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_KABIR }) }
    );
    expect(unlinkedChildRes.status).toBe(403);

    // 6. Class results route allowed for assigned teacher, denied for unassigned class
    const classResAllowed = await getExamResultsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/examinations/${SEED_EXAM_1}/results?classId=${SEED_CLASS_10}`,
        { token: TEACHER_PRIYA_TOKEN }
      ),
      { params: Promise.resolve({ id: SEED_EXAM_1 }) }
    );
    expect(classResAllowed.status).toBe(200);

    const classResDenied = await getExamResultsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/examinations/${SEED_EXAM_1}/results?classId=${SEED_CLASS_11}`,
        { token: TEACHER_PRIYA_TOKEN }
      ),
      { params: Promise.resolve({ id: SEED_EXAM_1 }) }
    );
    expect(classResDenied.status).toBe(403);

    // List performance records as student (own)
    const studentPerfListRes = await listPerformanceRecordsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/performance/records?studentId=${SEED_STUDENT_AARAV}`,
        { token: STUDENT_TOKEN }
      )
    );
    expect(studentPerfListRes.status).toBe(200);

    // 7. Fail-closed when DB_ACADEMICS / DB_STUDENTS is unavailable
    const envWithoutAcademics = { ...testEnv };
    delete envWithoutAcademics[D1_BINDINGS.ACADEMICS];
    workerEnvSpy.mockResolvedValueOnce(envWithoutAcademics);
    const failClosedAcademicsRes = await getExamResultsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/examinations/${SEED_EXAM_1}/results?classId=${SEED_CLASS_10}`,
        { token: TEACHER_PRIYA_TOKEN }
      ),
      { params: Promise.resolve({ id: SEED_EXAM_1 }) }
    );
    expect(failClosedAcademicsRes.status).toBe(403);

    const envWithoutStudents = { ...testEnv };
    delete envWithoutStudents[D1_BINDINGS.STUDENTS];
    workerEnvSpy.mockResolvedValueOnce(envWithoutStudents);
    const failClosedStudentsRes = await getStudentResultsRoute(
      makeRequest(`http://localhost:3000/api/v1/performance/students/${SEED_STUDENT_AARAV}/results`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_AARAV }) }
    );
    expect(failClosedStudentsRes.status).toBe(403);
  });

  it('prevents cross-student enrollment IDOR, pre-lookup 404 probing, unpublished/0-subject leaks, absent-mark overwrite, future-scale fallback, and >85 bulk bind crashes', async () => {
    const dbStudents = ctx.dbs[D1_BINDINGS.STUDENTS];

    // 1. CRITICAL IDOR: ?studentId=<own>&enrollmentId=<victim> returns 403 for STUDENT/PARENT, 0 rows for admin
    const studentIdorRes = await listPerformanceRecordsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/performance/records?studentId=${SEED_STUDENT_AARAV}&enrollmentId=${SEED_ENROLLMENT_DIYA_09}`,
        { token: STUDENT_TOKEN }
      )
    );
    expect(studentIdorRes.status).toBe(403);

    const parentIdorRes = await listPerformanceRecordsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/performance/records?studentId=${SEED_STUDENT_DIYA}&enrollmentId=${SEED_ENROLLMENT_AARAV_10}`,
        { token: PARENT_TOKEN }
      )
    );
    expect(parentIdorRes.status).toBe(403);

    const adminCrossRes = await listPerformanceRecordsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/performance/records?studentId=${SEED_STUDENT_AARAV}&enrollmentId=${SEED_ENROLLMENT_DIYA_09}`,
        { token: ADMIN_TOKEN }
      )
    );
    expect(adminCrossRes.status).toBe(200);
    expect((await adminCrossRes.json()).data).toEqual([]);

    // 2. Pre-lookup RBAC on /exam-marks* & /examinations/[id]/results (403, not 404, for random UUID)
    const missingId = '99999999-9999-4999-8999-999999999999';
    for (const token of [STUDENT_TOKEN, PARENT_TOKEN]) {
      expect(
        (
          await getExamMarkRoute(
            makeRequest(`http://localhost:3000/api/v1/exam-marks/${missingId}`, { token }),
            { params: Promise.resolve({ id: missingId }) }
          )
        ).status
      ).toBe(403);

      expect(
        (
          await getExamResultsRoute(
            makeRequest(`http://localhost:3000/api/v1/examinations/${missingId}/results?classId=${SEED_CLASS_10}`, {
              token,
            }),
            { params: Promise.resolve({ id: missingId }) }
          )
        ).status
      ).toBe(403);
    }

    // 3. TEACHER cannot view unpublished exams in getStudentExamResultsService; published exams with 0 class subjects are skipped
    const unpubForTeacher = await getStudentExamResultsService(
      dbPerformance,
      testEnv,
      { roles: ['TEACHER'] },
      { studentId: SEED_STUDENT_AARAV }
    );
    expect(unpubForTeacher.results.every((r) => r.examination.isPublished)).toBe(true);

    // Create published exam for Class 9 only (via direct SQL exam + subject or non-Class-10 student check):
    // SEED_STUDENT_DIYA is in Class 9, SEED_STUDENT_AARAV is in Class 10; published exam with Math 10 has 0 subjects for Diya!
    const diyaResults = await getStudentExamResultsService(
      dbPerformance,
      testEnv,
      { roles: ['STUDENT'] },
      { studentId: SEED_STUDENT_DIYA }
    );
    expect(
      diyaResults.results.some((r) => r.examination.id === SEED_EXAM_1)
    ).toBe(false);

    // 4. matchGradingScale returns null for dates prior to all effectiveFrom dates and prefers complete scale over incomplete partial scale
    expect(matchGradingScale([{ id: 's1', name: 'Future', gradeLabel: 'A', minPercentage: 0, maxPercentage: 100, isPassing: true, effectiveFrom: '2026-04-01', isActive: true, createdAt: '2026-04-01' }], 90, '2020-01-01')).toBeNull();
    const mixedScales = [
      { id: 'p1', academicSessionId: null, name: 'Partial Only', gradeLabel: 'M', minPercentage: 80, maxPercentage: 100, isPassing: true, effectiveFrom: '2026-04-01', isActive: true, createdAt: '2026-05-01' },
      { id: 'c1', academicSessionId: null, name: 'Complete Scale', gradeLabel: 'A+', minPercentage: 80, maxPercentage: 100, isPassing: true, effectiveFrom: '2026-04-01', isActive: true, createdAt: '2026-04-01' },
      { id: 'c2', academicSessionId: null, name: 'Complete Scale', gradeLabel: 'B', minPercentage: 0, maxPercentage: 79.99, isPassing: true, effectiveFrom: '2026-04-01', isActive: true, createdAt: '2026-04-01' },
    ];
    expect(matchGradingScale(mixedScales, 90, '2026-11-15')?.name).toBe('Complete Scale');
    expect(matchGradingScale(mixedScales, 50, '2026-11-15')?.gradeLabel).toBe('B');

    // 5. updateExamMark rejects marksObtained when existing mark has isAbsent: true, and upsertExamMarkService preserves existing remarks
    const absentExamRes = await createExaminationRoute(
      makeRequest('http://localhost:3000/api/v1/examinations', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          academicSessionId: SEED_SESSION_2026,
          name: 'Absent & Upsert Safeguard Exam',
          examType: 'UNIT_TEST',
          startDate: '2026-12-01',
          endDate: '2026-12-02',
          isPublished: false,
        },
      })
    );
    const absentExamId = (await absentExamRes.json()).data.id;
    const absentSubjRes = await createExamSubjectRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${absentExamId}/subjects`, {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          classId: SEED_CLASS_10,
          subjectId: SEED_MATH_10,
          examDate: '2026-12-01',
          maxMarks: 50,
          passingMarks: 18,
        },
      }),
      { params: Promise.resolve({ id: absentExamId }) }
    );
    const absentSubjId = (await absentSubjRes.json()).data.id;

    const absentMarkCreateRes = await createExamMarkRoute(
      makeRequest('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          examSubjectId: absentSubjId,
          enrollmentId: SEED_ENROLLMENT_AARAV_10,
          isAbsent: true,
          marksObtained: null,
          remarks: 'Medical leave',
        },
      })
    );
    expect(absentMarkCreateRes.status).toBe(201);
    const absentMarkId = (await absentMarkCreateRes.json()).data.id;

    const patchAbsentWithMarksRes = await updateExamMarkRoute(
      makeRequest(`http://localhost:3000/api/v1/exam-marks/${absentMarkId}`, {
        method: 'PATCH',
        token: ADMIN_TOKEN,
        body: { marksObtained: 20 },
      }),
      { params: Promise.resolve({ id: absentMarkId }) }
    );
    expect(patchAbsentWithMarksRes.status).toBe(400);

    const upsertedMark = await upsertExamMarkService(
      dbPerformance,
      testEnv,
      { userId: '11000000-0000-4000-8000-000000000002', roles: ['COACHING_ADMIN'], activeRole: 'COACHING_ADMIN' },
      {
        examSubjectId: absentSubjId,
        enrollmentId: SEED_ENROLLMENT_AARAV_10,
        isAbsent: false,
        marksObtained: 38,
      }
    );
    expect(upsertedMark.remarks).toBe('Medical leave');

    // 6. Inactive academic session blocks teacher exam mark write
    await dbAcademics
      .prepare('UPDATE academic_sessions SET is_active = 0 WHERE id = ?')
      .bind(SEED_SESSION_2026)
      .run();
    try {
      const inactiveSessionRes = await createExamMarkRoute(
        makeRequest('http://localhost:3000/api/v1/exam-marks', {
          method: 'POST',
          token: TEACHER_VIKRAM_TOKEN,
          body: {
            examSubjectId: absentSubjId,
            enrollmentId: SEED_ENROLLMENT_KABIR_10,
            isAbsent: false,
            marksObtained: 35,
          },
        })
      );
      expect(inactiveSessionRes.status).toBe(403);
    } finally {
      await dbAcademics
        .prepare('UPDATE academic_sessions SET is_active = 1 WHERE id = ?')
        .bind(SEED_SESSION_2026)
        .run();
    }

    // 7. PROMOTED enrollment included in getClassExamResultsService
    const promoStuId = '14880000-0000-4000-8000-000000000001';
    const promoEnrId = '1a880000-0000-4000-8000-000000000001';
    const ts = '2026-04-02T00:00:00.000Z';
    await dbStudents.batch([
      dbStudents
        .prepare(
          `INSERT INTO students (
             id, admission_number, full_name, date_of_birth, gender,
             emergency_contact_name, emergency_contact_phone, admission_date, created_at
           ) VALUES (?, 'PROMO-1', 'Promoted Student', '2010-03-03', 'Female', 'Parent', '+919800000099', '2025-04-01', ?)`
        )
        .bind(promoStuId, ts),
      dbStudents
        .prepare(
          `INSERT INTO enrollments (
             id, student_id, academic_session_id, class_id, roll_number, enrollment_status, start_date
           ) VALUES (?, ?, ?, ?, 99, 'PROMOTED', '2026-04-01')`
        )
        .bind(promoEnrId, promoStuId, SEED_SESSION_2026, SEED_CLASS_10),
    ]);
    const promoResults = await getClassExamResultsService(dbPerformance, testEnv, {
      examinationId: SEED_EXAM_1,
      classId: SEED_CLASS_10,
      page: 1,
      pageSize: 50,
    });
    expect(promoResults.results.some((r) => r.enrollmentId === promoEnrId)).toBe(true);

    // 8. >85 bulk performance records chunking, ON CONFLICT upsert, class_subjects check, and duplicate rejection
    const bulkStudentsBatch = [];
    const bulkEnrollmentIds = [];
    for (let i = 1; i <= 90; i += 1) {
      const sid = `14770000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      const eid = `1a770000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      bulkEnrollmentIds.push(eid);
      bulkStudentsBatch.push(
        dbStudents
          .prepare(
            `INSERT INTO students (
               id, admission_number, full_name, date_of_birth, gender,
               emergency_contact_name, emergency_contact_phone, admission_date, created_at
             ) VALUES (?, ?, ?, '2010-06-01', 'Male', 'Parent', '+919700000001', '2026-04-01', ?)`
          )
          .bind(sid, `PERF-BULK-${i}`, `Perf Bulk ${i}`, ts),
        dbStudents
          .prepare(
            `INSERT INTO enrollments (
               id, student_id, academic_session_id, class_id, roll_number, enrollment_status, start_date
             ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', '2026-04-01')`
          )
          .bind(eid, sid, SEED_SESSION_2026, SEED_CLASS_10, 200 + i)
      );
    }
    await dbStudents.batch(bulkStudentsBatch);

    // Duplicate enrollmentId in bulk payload -> 400
    const dupBulkRes = await bulkCreatePerformanceRecordsRoute(
      makeRequest('http://localhost:3000/api/v1/performance/records/bulk', {
        method: 'POST',
        token: TEACHER_VIKRAM_TOKEN,
        body: {
          academicSessionId: SEED_SESSION_2026,
          classId: SEED_CLASS_10,
          subjectId: SEED_MATH_10,
          evaluationDate: '2026-12-08',
          category: 'CLASS_TEST',
          entries: [
            { enrollmentId: SEED_ENROLLMENT_AARAV_10, marksObtained: 15, maxMarks: 20, remarks: 'Ok' },
            { enrollmentId: SEED_ENROLLMENT_AARAV_10, marksObtained: 16, maxMarks: 20, remarks: 'Dup' },
          ],
        },
      })
    );
    expect(dupBulkRes.status).toBe(400);

    // 92 entries (>85 chunk limit) create + second bulk call upserts cleanly via unique index
    const bulkPayload = {
      academicSessionId: SEED_SESSION_2026,
      classId: SEED_CLASS_10,
      subjectId: SEED_MATH_10,
      evaluationDate: '2026-12-09',
      category: 'CLASS_TEST',
      entries: [SEED_ENROLLMENT_AARAV_10, SEED_ENROLLMENT_KABIR_10, ...bulkEnrollmentIds].map(
        (eid, idx) => ({
          enrollmentId: eid,
          marksObtained: (idx % 20) + 1,
          maxMarks: 20,
          remarks: 'Bulk evaluated',
        })
      ),
    };
    const bulkRes1 = await bulkCreatePerformanceRecordsRoute(
      makeRequest('http://localhost:3000/api/v1/performance/records/bulk', {
        method: 'POST',
        token: TEACHER_VIKRAM_TOKEN,
        body: bulkPayload,
      })
    );
    expect(bulkRes1.status).toBe(201);

    const bulkRes2 = await bulkCreatePerformanceRecordsRoute(
      makeRequest('http://localhost:3000/api/v1/performance/records/bulk', {
        method: 'POST',
        token: TEACHER_VIKRAM_TOKEN,
        body: bulkPayload,
      })
    );
    expect(bulkRes2.status).toBe(201);

    const bulkListRes = await listPerformanceRecordsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/performance/records?academicSessionId=${SEED_SESSION_2026}&fromDate=2026-12-09&toDate=2026-12-09&pageSize=100`,
        { token: ADMIN_TOKEN }
      )
    );
    expect(bulkListRes.status).toBe(200);
    expect((await bulkListRes.json()).data).toHaveLength(92);
  });
});
