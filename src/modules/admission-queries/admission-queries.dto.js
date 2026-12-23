/**
 * Explicit response DTO mappers for public and Super Admin Admission Query contracts.
 */

/**
 * Map an enquiry record to the minimal public receipt returned after submission.
 *
 * @param {Record<string, unknown>} row
 * @returns {{ referenceCode: string, status: string, receivedAt: string }}
 */
export function toPublicAdmissionQueryReceiptDto(row) {
  return {
    referenceCode: String(row.reference_code ?? row.referenceCode ?? ''),
    status: String(row.status ?? 'NEW'),
    receivedAt: String(row.created_at ?? row.receivedAt ?? ''),
  };
}

/**
 * Map an `admission_queries` database row to the Super Admin DTO.
 * Explicitly omits `ip_hash`.
 *
 * @param {Record<string, unknown>} row
 * @returns {{
 *   id: string,
 *   referenceCode: string,
 *   parentName: string,
 *   studentName: string,
 *   targetClass: string,
 *   programType: string,
 *   phoneNormalized: string,
 *   message: string | null,
 *   status: string,
 *   adminNotes: string | null,
 *   handledByUserId: string | null,
 *   createdAt: string,
 *   updatedAt: string,
 * }}
 */
export function toAdminAdmissionQueryDto(row) {
  return {
    id: String(row.id),
    referenceCode: String(row.reference_code),
    parentName: String(row.parent_name),
    studentName: String(row.student_name),
    targetClass: String(row.target_class),
    programType: String(row.program_type),
    phoneNormalized: String(row.phone_normalized),
    message: row.message ?? null,
    status: String(row.status),
    adminNotes: row.admin_notes ?? null,
    handledByUserId: row.handled_by_user_id ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
