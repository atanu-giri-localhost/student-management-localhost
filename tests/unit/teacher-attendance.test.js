import { describe, expect, it } from 'vitest';
import {
  listTeacherAttendanceQuerySchema,
  markTeacherAttendanceSchema,
} from '@/modules/attendance/attendance.schemas';

const teacherA = '1f000000-0000-4000-8000-000000000001';
const teacherB = '1f000000-0000-4000-8000-000000000002';

describe('teacher attendance schemas', () => {
  it('accepts a valid mark payload', () => {
    const parsed = markTeacherAttendanceSchema.safeParse({
      attendanceDate: '2026-11-30',
      records: [
        { teacherProfileId: teacherA, status: 'PRESENT', remarks: 'On time' },
        { teacherProfileId: teacherB, status: 'LEAVE' },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects duplicate teacher entries in one payload', () => {
    const parsed = markTeacherAttendanceSchema.safeParse({
      attendanceDate: '2026-11-30',
      records: [
        { teacherProfileId: teacherA, status: 'PRESENT' },
        { teacherProfileId: teacherA, status: 'ABSENT' },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects an empty records array', () => {
    const parsed = markTeacherAttendanceSchema.safeParse({
      attendanceDate: '2026-11-30',
      records: [],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects an invalid status value', () => {
    const parsed = markTeacherAttendanceSchema.safeParse({
      attendanceDate: '2026-11-30',
      records: [{ teacherProfileId: teacherA, status: 'UNKNOWN' }],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects an inverted date range for listing', () => {
    const parsed = listTeacherAttendanceQuerySchema.safeParse({
      fromDate: '2026-12-01',
      toDate: '2026-11-01',
    });
    expect(parsed.success).toBe(false);
  });
});