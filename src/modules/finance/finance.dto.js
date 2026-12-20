/**
 * Role-scoped Data Transfer Object (DTO) mappers for the Finance domain.
 * All monetary amounts are strictly integer paise (`*Paise`).
 * Role-scoped projections strip internal audit/staff IDs from parent/teacher views
 * while preserving every existing API field contract.
 */

/**
 * @typedef {Object} FeeComponentDto
 * @property {string} id
 * @property {'COACHING' | 'MESS' | 'OTHER'} code
 * @property {string} name
 * @property {string | null} description
 */

/**
 * @typedef {Object} FeeStructureDto
 * @property {string} id
 * @property {string} academicSessionId
 * @property {string} classId
 * @property {string} feeComponentId
 * @property {string} componentCode
 * @property {string} componentName
 * @property {number} defaultAmountPaise
 * @property {string} effectiveFrom
 */

/**
 * @typedef {Object} StudentFeeAssignmentDto
 * @property {string} id
 * @property {string | null} [studentId]
 * @property {string | null} [studentName]
 * @property {string | null} [admissionNumber]
 * @property {string | null} [classId]
 * @property {string | null} [className]
 * @property {string | null} [academicSessionId]
 * @property {string | null} [sessionName]
 * @property {string} enrollmentId
 * @property {string} feeComponentId
 * @property {string} componentCode
 * @property {string} componentName
 * @property {number} customAmountPaise
 * @property {string | null} reason
 * @property {string} effectiveFrom
 */

/**
 * @typedef {Object} InvoiceDto
 * @property {string} id
 * @property {string} invoiceNumber
 * @property {string} studentId
 * @property {string | null} [studentName]
 * @property {string | null} [admissionNumber]
 * @property {string} enrollmentId
 * @property {string | null} [classId]
 * @property {string | null} [className]
 * @property {number} billingMonth
 * @property {number} billingYear
 * @property {'COMBINED' | 'SEPARATE_COACHING' | 'SEPARATE_MESS'} invoiceType
 * @property {number} totalAmountPaise
 * @property {number} [paidPaise]
 * @property {number} [adjustmentsPaise]
 * @property {number} [netPayablePaise]
 * @property {number} [outstandingPaise]
 * @property {string} dueDate
 * @property {'PAID' | 'PARTIALLY_PAID' | 'UNPAID'} status
 * @property {boolean} [isOverdue]
 * @property {string} createdAt
 * @property {Array<Record<string, any>>} [items]
 * @property {Array<Record<string, any>>} [allocations]
 * @property {Array<Record<string, any>>} [adjustments]
 */

/**
 * @typedef {Object} PaymentDto
 * @property {string} id
 * @property {string} studentId
 * @property {string | null} [studentName]
 * @property {string | null} [admissionNumber]
 * @property {number} amountPaidPaise
 * @property {number} [allocatedTotalPaise]
 * @property {number} [unallocatedPaise]
 * @property {'CASH' | 'UPI' | 'BANK_TRANSFER'} paymentMethod
 * @property {string | null} transactionReference
 * @property {string | null} [idempotencyKey]
 * @property {'POSTED' | 'REVERSED'} status
 * @property {string} paymentDate
 * @property {string | null} [notes]
 * @property {string | null} [recordedByUserId]
 * @property {string} createdAt
 * @property {Array<Record<string, any>>} [allocations]
 * @property {Record<string, any> | null} [receipt]
 * @property {Record<string, any> | null} [reversal]
 */

/**
 * @typedef {Object} StudentBalanceDto
 * @property {string} studentId
 * @property {number} totalBilledPaise
 * @property {number} totalAdjustmentsPaise
 * @property {number} netPayablePaise
 * @property {number} totalPaidPaise
 * @property {number} outstandingPaise
 * @property {number} unallocatedCreditPaise
 */

/**
 * @typedef {Object} TeacherPaymentDto
 * @property {string} id
 * @property {string} voucherNumber
 * @property {string} teacherProfileId
 * @property {string | null} teacherName
 * @property {string | null} teacherEmployeeCode
 * @property {string | null} academicSessionId
 * @property {number} billingMonth
 * @property {number} billingYear
 * @property {number} amountPaise
 * @property {string} paymentDate
 * @property {'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE'} paymentMethod
 * @property {string | null} referenceNumber
 * @property {string | null} notes
 * @property {'POSTED' | 'REVERSED'} status
 * @property {string | null} [recordedByUserId]
 * @property {string | null} [reversedByUserId]
 * @property {string | null} reversedAt
 * @property {string | null} reversalReason
 * @property {string | null} [idempotencyKey]
 * @property {string} createdAt
 */

function resolveRoles(sessionOrRoles) {
  if (Array.isArray(sessionOrRoles)) {
    return sessionOrRoles;
  }
  if (sessionOrRoles?.activeRole) {
    return [sessionOrRoles.activeRole];
  }
  return Array.isArray(sessionOrRoles?.roles) ? sessionOrRoles.roles : [];
}

function isFinanceAdmin(sessionOrRoles) {
  const roles = resolveRoles(sessionOrRoles);
  return roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');
}

/** @param {Record<string, any>} item @returns {FeeComponentDto} */
export function toFeeComponentDto(item) {
  return {
    id: item.id,
    code: item.code,
    name: item.name,
    description: item.description ?? null,
  };
}

/** @param {Record<string, any>} item @returns {FeeStructureDto} */
export function toFeeStructureDto(item) {
  return {
    id: item.id,
    academicSessionId: item.academicSessionId,
    classId: item.classId,
    feeComponentId: item.feeComponentId,
    componentCode: item.componentCode,
    componentName: item.componentName,
    defaultAmountPaise: Number(item.defaultAmountPaise),
    effectiveFrom: item.effectiveFrom,
  };
}

/** @param {Record<string, any>} item @returns {StudentFeeAssignmentDto} */
export function toStudentFeeAssignmentDto(item) {
  const dto = {
    id: item.id,
    enrollmentId: item.enrollmentId,
    feeComponentId: item.feeComponentId,
    componentCode: item.componentCode,
    componentName: item.componentName,
    customAmountPaise: Number(item.customAmountPaise),
    reason: item.reason ?? null,
    effectiveFrom: item.effectiveFrom,
  };
  for (const key of [
    'studentId',
    'studentName',
    'admissionNumber',
    'classId',
    'className',
    'academicSessionId',
    'sessionName',
  ]) {
    if (Object.prototype.hasOwnProperty.call(item, key)) {
      dto[key] = item[key] ?? null;
    }
  }
  return dto;
}

/** @param {Record<string, any>} item @returns {InvoiceDto} */
export function toInvoiceDto(item) {
  return { ...item };
}

/**
 * Project a payment record, stripping internal staff/idempotency fields for non-admins.
 *
 * @param {Record<string, any>} payment
 * @param {unknown} [sessionOrRoles]
 * @returns {PaymentDto}
 */
export function toPaymentDto(payment, sessionOrRoles) {
  if (isFinanceAdmin(sessionOrRoles)) {
    return { ...payment };
  }
  const publicFields = { ...payment };
  delete publicFields.idempotencyKey;
  delete publicFields.recordedByUserId;
  return publicFields;
}

/**
 * Project a payment allocation record, preserving any enriched fields and nested invoice DTO.
 *
 * @param {Record<string, any>} allocation
 */
export function toAllocationDto(allocation) {
  const dto = {
    ...allocation,
    allocatedAmountPaise: Number(allocation.allocatedAmountPaise),
  };
  if (Object.prototype.hasOwnProperty.call(allocation, 'invoice')) {
    dto.invoice = allocation.invoice ? toInvoiceDto(allocation.invoice) : null;
  }
  return dto;
}

/**
 * Project a fee adjustment, stripping internal staff/audit fields for non-admins.
 *
 * @param {Record<string, any>} adjustment
 * @param {unknown} [sessionOrRoles]
 */
export function toAdjustmentDto(adjustment, sessionOrRoles) {
  if (isFinanceAdmin(sessionOrRoles)) {
    return { ...adjustment };
  }
  const publicFields = { ...adjustment };
  delete publicFields.idempotencyKey;
  delete publicFields.approvedByUserId;
  delete publicFields.voidedByUserId;
  delete publicFields.requestId;
  return publicFields;
}

/**
 * Project a payment reversal record, preserving enriched payment/student/actor labels.
 *
 * @param {Record<string, any>} reversal
 */
export function toReversalDto(reversal) {
  return { ...reversal };
}

/**
 * Project a receipt record, preserving enriched student and allocation fields.
 *
 * @param {Record<string, any>} receipt
 */
export function toReceiptDto(receipt) {
  return { ...receipt };
}

/**
 * Project student fee balance summary.
 *
 * @param {Record<string, any>} summary
 * @returns {StudentBalanceDto}
 */
export function toStudentBalanceDto(summary) {
  return {
    studentId: summary.studentId,
    totalBilledPaise: Number(summary.totalBilledPaise ?? 0),
    totalAdjustmentsPaise: Number(summary.totalAdjustmentsPaise ?? 0),
    netPayablePaise: Number(summary.netPayablePaise ?? 0),
    totalPaidPaise: Number(summary.totalPaidPaise ?? 0),
    outstandingPaise: Number(summary.outstandingPaise ?? 0),
    unallocatedCreditPaise: Number(summary.unallocatedCreditPaise ?? 0),
  };
}

/**
 * Project a teacher payment record, stripping internal admin user IDs for `TEACHER` callers.
 *
 * @param {Record<string, any>} payment
 * @param {unknown} [sessionOrRoles]
 * @returns {TeacherPaymentDto}
 */
export function toTeacherPaymentDto(payment, sessionOrRoles) {
  if (isFinanceAdmin(sessionOrRoles)) {
    return { ...payment };
  }
  const teacherFields = { ...payment };
  delete teacherFields.recordedByUserId;
  delete teacherFields.reversedByUserId;
  delete teacherFields.idempotencyKey;
  return teacherFields;
}
