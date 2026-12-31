import crypto from 'crypto';
import {
  AssignmentWorkType,
  AttendanceStatus,
  BillingCycle,
  BillingProviderCode,
  ClientServiceStatus,
  ClientStatus,
  ClientType,
  DocumentCategory,
  DocumentRequestStatus,
  DocumentStatus,
  GSTFilingFrequency,
  GSTFilingStatus,
  GSTRegistrationStatus,
  GSTRegistrationType,
  GSTReturnType,
  ITREVerificationStatus,
  ITRFilingNature,
  ITRFilingStatus,
  ITRReturnType,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ReminderPriority,
  ReminderStatus,
  ReminderType,
  RoleCode,
  ServiceCategory,
  ServiceQuarter,
  SubscriptionPaymentStatus,
  SubscriptionPlanCode,
  SubscriptionStatus,
  WorkAssignmentStatus,
} from '../../src/generated/prisma';

interface RoleRecord {
  id: string;
  code: RoleCode;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface OfficeRecord {
  id: string;
  name: string;
  code: string;
  email: string;
  phone: string | null;
  address: string | null;
  isActive: boolean;
  isSuspended: boolean;
  suspendedReason: string | null;
  suspendedAt: Date | null;
  onboardingStep: number;
  onboardingCompletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface PlatformAdminRecord {
  id: string;
  fullName: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface PlatformRefreshTokenRecord {
  id: string;
  adminId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

interface PlatformAuditLogRecord {
  id: string;
  adminId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  targetOfficeId: string | null;
  metadata: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

interface SubscriptionPlanRecord {
  id: string;
  code: SubscriptionPlanCode;
  name: string;
  description: string | null;
  monthlyPriceInr: string;
  annualPriceInr: string;
  trialDays: number;
  gracePeriodDays: number;
  maxClients: number;
  maxStaff: number;
  maxStorageBytes: bigint;
  allowAdvancedReports: boolean;
  allowCsvExport: boolean;
  featuresJson: unknown;
  isActive: boolean;
  isDefaultTrial: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

interface OfficeSubscriptionRecord {
  id: string;
  officeId: string;
  planId: string;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  trialStartsAt: Date | null;
  trialEndsAt: Date | null;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  graceEndsAt: Date | null;
  cancelledAt: Date | null;
  autoRenew: boolean;
  renewalCount: number;
  lastPaymentAt: Date | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface SubscriptionHistoryRecord {
  id: string;
  officeId: string;
  subscriptionId: string;
  eventType: string;
  fromPlanCode: SubscriptionPlanCode | null;
  toPlanCode: SubscriptionPlanCode | null;
  fromStatus: SubscriptionStatus | null;
  toStatus: SubscriptionStatus | null;
  actorType: string;
  actorId: string | null;
  reason: string | null;
  createdAt: Date;
}

interface SubscriptionPaymentRecord {
  id: string;
  officeId: string;
  subscriptionId: string;
  planId: string;
  provider: BillingProviderCode;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  idempotencyKey: string;
  amount: string;
  currency: string;
  billingCycle: BillingCycle;
  status: SubscriptionPaymentStatus;
  paidAt: Date | null;
  refundedAt: Date | null;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface BillingWebhookEventRecord {
  id: string;
  provider: BillingProviderCode;
  externalEventId: string;
  eventType: string;
  payloadHash: string;
  signatureValid: boolean;
  processed: boolean;
  processedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
}

interface UserRecord {
  id: string;
  officeId: string;
  roleId: string;
  fullName: string;
  email: string;
  phone: string | null;
  employeeCode: string | null;
  designation: string | null;
  joiningDate: Date | null;
  notes: string | null;
  passwordHash: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface RefreshTokenRecord {
  id: string;
  officeId: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
}

interface EmailOtpRecord {
  id: string;
  officeId: string;
  userId: string;
  email: string;
  otpHash: string;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  ipAddress: string | null;
  createdAt: Date;
}

interface AuditLogRecord {
  id: string;
  officeId: string;
  actorUserId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

interface ClientRecord {
  id: string;
  officeId: string;
  clientCode: string;
  name: string;
  mobile: string;
  alternateMobile: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  panNumber: string | null;
  gstin: string | null;
  clientType: ClientType;
  notes: string | null;
  status: ClientStatus;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

interface GSTRegistrationRecord {
  id: string;
  officeId: string;
  clientId: string;
  gstin: string;
  legalName: string | null;
  tradeName: string | null;
  registrationType: GSTRegistrationType | null;
  status: GSTRegistrationStatus;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

interface GSTReturnRecord {
  id: string;
  officeId: string;
  clientId: string;
  gstRegistrationId: string;
  returnType: GSTReturnType;
  filingFrequency: GSTFilingFrequency;
  financialYear: string;
  taxPeriod: string;
  dueDate: Date;
  filingStatus: GSTFilingStatus;
  filingDate: Date | null;
  arn: string | null;
  assignedToId: string | null;
  notes: string | null;
  agreedFeeAmount: string;
  feeUpdatedAt: Date | null;
  feeUpdatedById: string | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

interface ClientPaymentRecord {
  id: string;
  officeId: string;
  clientId: string;
  receiptNumber: string;
  amount: string;
  paymentMethod: PaymentMethod;
  transactionReference: string | null;
  receivedAt: Date;
  notes: string | null;
  status: PaymentStatus;
  voidReason: string | null;
  voidedAt: Date | null;
  voidedById: string | null;
  receivedById: string;
  createdAt: Date;
  updatedAt: Date;
}

interface PaymentAllocationRecord {
  id: string;
  officeId: string;
  paymentId: string;
  clientServiceId: string;
  allocatedAmount: string;
  createdAt: Date;
}

interface IncomeTaxReturnRecord {
  id: string;
  officeId: string;
  clientId: string;
  returnType: ITRReturnType;
  financialYear: string;
  assessmentYear: string;
  filingNature: ITRFilingNature;
  revisionNumber: number;
  filingStatus: ITRFilingStatus;
  dueDate: Date;
  assignedToId: string | null;
  filingDate: Date | null;
  acknowledgementNumber: string | null;
  eVerificationStatus: ITREVerificationStatus;
  eVerificationDate: Date | null;
  notes: string | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

interface OfficeServiceRecord {
  id: string;
  officeId: string;
  category: ServiceCategory;
  serviceName: string;
  description: string | null;
  isActive: boolean;
  isSystemDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface ClientServiceRecord {
  id: string;
  officeId: string;
  clientId: string;
  officeServiceId: string;
  serviceNameSnapshot: string;
  serviceReference: string | null;
  financialYear: string | null;
  quarter: ServiceQuarter | null;
  applicationReference: string | null;
  filingStatus: ClientServiceStatus;
  receivedDate: Date;
  dueDate: Date | null;
  completionDate: Date | null;
  assignedToId: string | null;
  notes: string | null;
  agreedFeeAmount: string;
  feeUpdatedAt: Date | null;
  feeUpdatedById: string | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

interface ClientPaymentRecord {
  id: string;
  officeId: string;
  clientId: string;
  receiptNumber: string;
  amount: string;
  paymentMethod: PaymentMethod;
  transactionReference: string | null;
  receivedAt: Date;
  notes: string | null;
  status: PaymentStatus;
  voidReason: string | null;
  voidedAt: Date | null;
  voidedById: string | null;
  receivedById: string;
  createdAt: Date;
  updatedAt: Date;
}

interface PaymentAllocationRecord {
  id: string;
  officeId: string;
  paymentId: string;
  clientServiceId: string;
  allocatedAmount: string;
  createdAt: Date;
}

interface ClientDocumentRecord {
  id: string;
  officeId: string;
  clientId: string;
  documentName: string;
  category: DocumentCategory;
  originalFileName: string;
  storageKey: string;
  mimeType: string;
  fileSize: number;
  financialYear: string | null;
  issueDate: Date | null;
  expiryDate: Date | null;
  description: string | null;
  status: DocumentStatus;
  uploadedById: string;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface ClientDocumentRequestRecord {
  id: string;
  officeId: string;
  clientId: string;
  documentName: string;
  category: DocumentCategory;
  description: string | null;
  templateType: string | null;
  requestedById: string;
  assignedToId: string | null;
  dueDate: Date | null;
  status: DocumentRequestStatus;
  receivedDocumentId: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface WorkAssignmentRecord {
  id: string;
  officeId: string;
  clientId: string | null;
  workType: AssignmentWorkType;
  gstReturnId: string | null;
  incomeTaxReturnId: string | null;
  clientServiceId: string | null;
  documentRequestId: string | null;
  reminderId: string | null;
  title: string;
  assignedToId: string;
  assignedById: string;
  status: WorkAssignmentStatus;
  dueDate: Date | null;
  notes: string | null;
  staffNotes: string | null;
  reassignedFromId: string | null;
  completedAt: Date | null;
  completedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface StaffAttendanceRecord {
  id: string;
  officeId: string;
  staffUserId: string;
  attendanceDateKey: string;
  attendanceDate: Date;
  status: AttendanceStatus;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  notes: string | null;
  markedById: string;
  createdAt: Date;
  updatedAt: Date;
}

interface ReminderRecord {
  id: string;
  officeId: string;
  clientId: string | null;
  title: string;
  description: string | null;
  followUpNotes: string | null;
  reminderType: ReminderType;
  priority: ReminderPriority;
  dueAt: Date;
  status: ReminderStatus;
  assignedToId: string | null;
  createdById: string;
  completedAt: Date | null;
  completedById: string | null;
  gstReturnId: string | null;
  incomeTaxReturnId: string | null;
  clientServiceId: string | null;
  documentRequestId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function createInMemoryPrisma() {
  const state = {
    roles: [] as RoleRecord[],
    offices: [] as OfficeRecord[],
    users: [] as UserRecord[],
    refreshTokens: [] as RefreshTokenRecord[],
    emailOtps: [] as EmailOtpRecord[],
    auditLogs: [] as AuditLogRecord[],
    clients: [] as ClientRecord[],
    gstRegistrations: [] as GSTRegistrationRecord[],
    gstReturns: [] as GSTReturnRecord[],
    incomeTaxReturns: [] as IncomeTaxReturnRecord[],
    officeServices: [] as OfficeServiceRecord[],
    clientServices: [] as ClientServiceRecord[],
    clientPayments: [] as ClientPaymentRecord[],
    paymentAllocations: [] as PaymentAllocationRecord[],
    clientDocuments: [] as ClientDocumentRecord[],
    clientDocumentRequests: [] as ClientDocumentRequestRecord[],
    reminders: [] as ReminderRecord[],
    workAssignments: [] as WorkAssignmentRecord[],
    staffAttendances: [] as StaffAttendanceRecord[],
    platformAdmins: [] as PlatformAdminRecord[],
    platformRefreshTokens: [] as PlatformRefreshTokenRecord[],
    platformAuditLogs: [] as PlatformAuditLogRecord[],
    subscriptionPlans: [] as SubscriptionPlanRecord[],
    officeSubscriptions: [] as OfficeSubscriptionRecord[],
    subscriptionHistories: [] as SubscriptionHistoryRecord[],
    subscriptionPayments: [] as SubscriptionPaymentRecord[],
    billingWebhookEvents: [] as BillingWebhookEventRecord[],
  };

  let txQueue: Promise<unknown> = Promise.resolve();

  const toDecimalString = (val: unknown): string => {
    if (val === null || val === undefined) return '0.00';
    if (typeof val === 'object' && val !== null && 'toFixed' in val) {
      return (val as { toFixed: (n: number) => string }).toFixed(2);
    }
    return String(val);
  };

  const reset = () => {
    state.roles = [];
    state.offices = [];
    state.users = [];
    state.refreshTokens = [];
    state.emailOtps = [];
    state.auditLogs = [];
    state.clients = [];
    state.gstRegistrations = [];
    state.gstReturns = [];
    state.incomeTaxReturns = [];
    state.officeServices = [];
    state.clientServices = [];
    state.clientPayments = [];
    state.paymentAllocations = [];
    state.clientDocuments = [];
    state.clientDocumentRequests = [];
    state.reminders = [];
    state.workAssignments = [];
    state.staffAttendances = [];
    state.platformAdmins = [];
    state.platformRefreshTokens = [];
    state.platformAuditLogs = [];
    state.subscriptionPlans = [];
    state.officeSubscriptions = [];
    state.subscriptionHistories = [];
    state.subscriptionPayments = [];
    state.billingWebhookEvents = [];
  };

  const hydrateUser = (
    user: UserRecord,
    include?: { role?: boolean; office?: any },
    select?: Record<string, any>
  ) => {
    if (select) {
      const out = pickFields(user, select) ?? {};
      if (select.role) {
        const r = state.roles.find((rl) => rl.id === user.roleId) ?? null;
        out.role = typeof select.role === 'object' ? pickFields(r, select.role.select) : r;
      }
      if (select.office) {
        const o = state.offices.find((ofc) => ofc.id === user.officeId) ?? null;
        out.office = typeof select.office === 'object' ? pickFields(o, select.office.select) : o;
      }
      return out;
    }
    const out: Record<string, unknown> = { ...user };
    if (include?.role) {
      out.role = state.roles.find((r) => r.id === user.roleId) ?? null;
    }
    if (include?.office) {
      const o = state.offices.find((ofc) => ofc.id === user.officeId) ?? null;
      out.office =
        typeof include.office === 'object' && include.office.select
          ? pickFields(o, include.office.select)
          : o;
    }
    return out;
  };

  const matchesUserWhere = (
    user: UserRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined) {
      if (typeof where.id === 'object' && where.id.not !== undefined) {
        if (user.id === where.id.not) return false;
      } else if (user.id !== where.id) {
        return false;
      }
    }
    if (where.officeId !== undefined && user.officeId !== where.officeId) return false;
    if (where.roleId !== undefined && user.roleId !== where.roleId) return false;
    if (where.email !== undefined && user.email !== where.email) return false;
    if (where.employeeCode !== undefined && user.employeeCode !== where.employeeCode) {
      return false;
    }
    if (where.designation?.contains && !matchesContains(user.designation, where.designation.contains)) {
      return false;
    }
    if (where.isActive !== undefined && user.isActive !== where.isActive) return false;
    if (where.role && typeof where.role === 'object') {
      const roleFilter = where.role as { code?: RoleCode | { in?: RoleCode[] } };
      const role = state.roles.find((r) => r.id === user.roleId);
      if (roleFilter.code) {
        if (typeof roleFilter.code === 'object' && Array.isArray(roleFilter.code.in)) {
          if (!role || !roleFilter.code.in.includes(role.code)) return false;
        } else if (role?.code !== roleFilter.code) {
          return false;
        }
      }
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.fullName?.contains) return matchesContains(user.fullName, clause.fullName.contains);
        if (clause.email?.contains) return matchesContains(user.email, clause.email.contains);
        if (clause.employeeCode?.contains) return matchesContains(user.employeeCode, clause.employeeCode.contains);
        if (clause.designation?.contains) return matchesContains(user.designation, clause.designation.contains);
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const matchesContains = (
    fieldVal: string | null | undefined,
    needle: string
  ): boolean => {
    if (!fieldVal) return false;
    return fieldVal.toLowerCase().includes(needle.toLowerCase());
  };

  const matchesClientWhere = (
    c: ClientRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined) {
      if (typeof where.id === 'object' && where.id !== null) {
        if (where.id.not !== undefined && c.id === where.id.not) return false;
      } else if (c.id !== where.id) {
        return false;
      }
    }
    if (where.officeId !== undefined && c.officeId !== where.officeId) return false;
    if (where.clientCode !== undefined && c.clientCode !== where.clientCode) return false;
    if (where.panNumber !== undefined && c.panNumber !== where.panNumber) return false;
    if (where.gstin !== undefined && c.gstin !== where.gstin) return false;
    if (where.status !== undefined && c.status !== where.status) return false;
    if (where.clientType !== undefined && c.clientType !== where.clientType) return false;
    if (where.createdAt && typeof where.createdAt === 'object') {
      const ts = c.createdAt.getTime();
      if (where.createdAt.gte !== undefined && !(ts >= where.createdAt.gte.getTime())) return false;
      if (where.createdAt.lte !== undefined && !(ts <= where.createdAt.lte.getTime())) return false;
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const orMatched = where.OR.some((clause: Record<string, any>) => {
        if (clause.name?.contains) return matchesContains(c.name, clause.name.contains);
        if (clause.mobile?.contains) return matchesContains(c.mobile, clause.mobile.contains);
        if (clause.panNumber?.contains) return matchesContains(c.panNumber, clause.panNumber.contains);
        if (clause.gstin?.contains) return matchesContains(c.gstin, clause.gstin.contains);
        if (clause.clientCode?.contains) return matchesContains(c.clientCode, clause.clientCode.contains);
        return false;
      });
      if (!orMatched) return false;
    }
    return true;
  };

  const hydrateClient = (
    c: ClientRecord,
    args?: { select?: Record<string, any>; include?: { createdBy?: any } }
  ) => {
    if (args?.select) {
      const selected: Record<string, unknown> = {};
      for (const [key, enabled] of Object.entries(args.select)) {
        if (enabled && key in c) {
          selected[key] = (c as unknown as Record<string, unknown>)[key];
        }
      }
      if (args.select._count?.select) {
        selected._count = {
          gstReturns: state.gstReturns.filter((g) => g.clientId === c.id).length,
          incomeTaxReturns: state.incomeTaxReturns.filter((i) => i.clientId === c.id).length,
          clientServices: state.clientServices.filter((s) => s.clientId === c.id).length,
        };
      }
      return selected;
    }
    const out: Record<string, unknown> = { ...c };
    if (args?.include?.createdBy) {
      const creator = state.users.find((u) => u.id === c.createdById) ?? null;
      if (!creator) {
        out.createdBy = null;
      } else if (args.include.createdBy.select) {
        const picked: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(args.include.createdBy.select)) {
          if (v && k in creator) {
            picked[k] = (creator as unknown as Record<string, unknown>)[k];
          }
        }
        out.createdBy = picked;
      } else {
        out.createdBy = { ...creator };
      }
    }
    return out;
  };

  const pickFields = (
    obj: Record<string, any> | null,
    select?: Record<string, boolean>
  ) => {
    if (!obj) return null;
    if (!select) return { ...obj };
    const picked: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(select)) {
      if (v && k in obj) picked[k] = obj[k];
    }
    return picked;
  };

  const sumPaiseString = (items: Array<Record<string, any>>, field: string): string => {
    let totalCents = 0;
    for (const item of items) {
      const str = String(item[field] ?? '0');
      const [intPart = '0', fracPart = ''] = str.split('.');
      const cents =
        Number.parseInt(intPart, 10) * 100 +
        Number.parseInt(fracPart.padEnd(2, '0').slice(0, 2), 10);
      if (Number.isFinite(cents)) totalCents += cents;
    }
    return (totalCents / 100).toFixed(2);
  };

  const runGroupBy = (
    rows: Array<Record<string, any>>,
    by: string[],
    sumSpec?: Record<string, boolean>
  ) => {
    const groups = new Map<string, Array<Record<string, any>>>();
    for (const r of rows) {
      const key = by.map((k) => String(r[k])).join('|');
      const list = groups.get(key) ?? [];
      list.push(r);
      groups.set(key, list);
    }
    return Array.from(groups.values()).map((items) => {
      const obj: Record<string, any> = {
        _count: { _all: items.length },
      };
      for (const k of by) obj[k] = items[0]![k];
      if (sumSpec) {
        const sumOut: Record<string, string> = {};
        for (const [f, enabled] of Object.entries(sumSpec)) {
          if (enabled) sumOut[f] = sumPaiseString(items, f);
        }
        obj._sum = sumOut;
      }
      return obj;
    });
  };

  const matchesGSTRegistrationWhere = (
    r: GSTRegistrationRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined && r.id !== where.id) return false;
    if (where.officeId !== undefined && r.officeId !== where.officeId) return false;
    if (where.clientId !== undefined && r.clientId !== where.clientId) return false;
    if (where.gstin !== undefined && r.gstin !== where.gstin) return false;
    if (where.status !== undefined && r.status !== where.status) return false;
    if (where.registrationType !== undefined && r.registrationType !== where.registrationType) return false;
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const c = state.clients.find((cl) => cl.id === r.clientId);
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.gstin?.contains) return matchesContains(r.gstin, clause.gstin.contains);
        if (clause.legalName?.contains) return matchesContains(r.legalName, clause.legalName.contains);
        if (clause.tradeName?.contains) return matchesContains(r.tradeName, clause.tradeName.contains);
        if (clause.client?.name?.contains) return matchesContains(c?.name, clause.client.name.contains);
        if (clause.client?.clientCode?.contains) return matchesContains(c?.clientCode, clause.client.clientCode.contains);
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateGSTRegistration = (
    r: GSTRegistrationRecord,
    args?: { select?: Record<string, boolean>; include?: Record<string, any> }
  ) => {
    if (args?.select) return pickFields(r, args.select);
    const out: Record<string, unknown> = { ...r };
    if (args?.include?.client) {
      const c = state.clients.find((cl) => cl.id === r.clientId) ?? null;
      out.client = pickFields(c, args.include.client.select);
    }
    if (args?.include?.createdBy) {
      const u = state.users.find((us) => us.id === r.createdById) ?? null;
      out.createdBy = pickFields(u, args.include.createdBy.select);
    }
    if (args?.include?._count?.select?.returns) {
      out._count = {
        returns: state.gstReturns.filter((ret) => ret.gstRegistrationId === r.id).length,
      };
    }
    return out;
  };

  const matchesGSTReturnWhere = (
    ret: GSTReturnRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined && ret.id !== where.id) return false;
    if (where.officeId !== undefined && ret.officeId !== where.officeId) return false;
    if (where.clientId !== undefined && ret.clientId !== where.clientId) return false;
    if (where.gstRegistrationId !== undefined && ret.gstRegistrationId !== where.gstRegistrationId) return false;
    if (where.returnType !== undefined && ret.returnType !== where.returnType) return false;
    if (where.financialYear !== undefined && ret.financialYear !== where.financialYear) return false;
    if (where.taxPeriod !== undefined && ret.taxPeriod !== where.taxPeriod) return false;
    if (where.assignedToId !== undefined && ret.assignedToId !== where.assignedToId) return false;
    if (where.filingStatus !== undefined) {
      if (typeof where.filingStatus === 'object' && Array.isArray(where.filingStatus.in)) {
        if (!where.filingStatus.in.includes(ret.filingStatus)) return false;
      } else if (ret.filingStatus !== where.filingStatus) {
        return false;
      }
    }
    if (where.receivedDate && typeof where.receivedDate === 'object') {
      const recTs = cs.receivedDate.getTime();
      if (where.receivedDate.gte !== undefined && !(recTs >= where.receivedDate.gte.getTime())) return false;
      if (where.receivedDate.lte !== undefined && !(recTs <= where.receivedDate.lte.getTime())) return false;
    }
    if (where.dueDate && typeof where.dueDate === 'object') {
      const dueTs = ret.dueDate.getTime();
      if (where.dueDate.lt !== undefined && !(dueTs < where.dueDate.lt.getTime())) return false;
      if (where.dueDate.lte !== undefined && !(dueTs <= where.dueDate.lte.getTime())) return false;
      if (where.dueDate.gt !== undefined && !(dueTs > where.dueDate.gt.getTime())) return false;
      if (where.dueDate.gte !== undefined && !(dueTs >= where.dueDate.gte.getTime())) return false;
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const c = state.clients.find((cl) => cl.id === ret.clientId);
      const reg = state.gstRegistrations.find((g) => g.id === ret.gstRegistrationId);
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.arn?.contains) return matchesContains(ret.arn, clause.arn.contains);
        if (clause.gstRegistration?.gstin?.contains) return matchesContains(reg?.gstin, clause.gstRegistration.gstin.contains);
        if (clause.client?.name?.contains) return matchesContains(c?.name, clause.client.name.contains);
        if (clause.client?.clientCode?.contains) return matchesContains(c?.clientCode, clause.client.clientCode.contains);
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateGSTReturn = (
    ret: GSTReturnRecord,
    args?: { select?: Record<string, any>; include?: Record<string, any> }
  ) => {
    const spec = args?.select ?? args?.include;
    if (args?.select) {
      const out = pickFields(ret, args.select) ?? {};
      if (spec?.client) {
        const c = state.clients.find((cl) => cl.id === ret.clientId) ?? null;
        out.client = pickFields(c, spec.client.select);
      }
      if (spec?.gstRegistration) {
        const reg = state.gstRegistrations.find((g) => g.id === ret.gstRegistrationId) ?? null;
        out.gstRegistration = pickFields(reg, spec.gstRegistration.select);
      }
      if (spec?.assignedTo) {
        const u = ret.assignedToId ? state.users.find((us) => us.id === ret.assignedToId) ?? null : null;
        out.assignedTo = pickFields(u, spec.assignedTo.select);
      }
      return out;
    }
    const out: Record<string, unknown> = { ...ret };
    if (args?.include?.client) {
      const c = state.clients.find((cl) => cl.id === ret.clientId) ?? null;
      out.client = pickFields(c, args.include.client.select);
    }
    if (args?.include?.gstRegistration) {
      const reg = state.gstRegistrations.find((g) => g.id === ret.gstRegistrationId) ?? null;
      out.gstRegistration = pickFields(reg, args.include.gstRegistration.select);
    }
    if (args?.include?.assignedTo) {
      const u = ret.assignedToId ? state.users.find((us) => us.id === ret.assignedToId) ?? null : null;
      out.assignedTo = pickFields(u, args.include.assignedTo.select);
    }
    if (args?.include?.createdBy) {
      const u = state.users.find((us) => us.id === ret.createdById) ?? null;
      out.createdBy = pickFields(u, args.include.createdBy.select);
    }
    return out;
  };

  const matchesITRWhere = (
    itr: IncomeTaxReturnRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined && itr.id !== where.id) return false;
    if (where.officeId !== undefined && itr.officeId !== where.officeId) return false;
    if (where.clientId !== undefined && itr.clientId !== where.clientId) return false;
    if (where.returnType !== undefined && itr.returnType !== where.returnType) return false;
    if (where.financialYear !== undefined && itr.financialYear !== where.financialYear) return false;
    if (where.assessmentYear !== undefined && itr.assessmentYear !== where.assessmentYear) return false;
    if (where.filingNature !== undefined && itr.filingNature !== where.filingNature) return false;
    if (where.revisionNumber !== undefined && itr.revisionNumber !== where.revisionNumber) return false;
    if (where.assignedToId !== undefined && itr.assignedToId !== where.assignedToId) return false;
    if (where.filingStatus !== undefined) {
      if (typeof where.filingStatus === 'object' && Array.isArray(where.filingStatus.in)) {
        if (!where.filingStatus.in.includes(itr.filingStatus)) return false;
      } else if (itr.filingStatus !== where.filingStatus) {
        return false;
      }
    }
    if (where.eVerificationStatus !== undefined) {
      if (
        typeof where.eVerificationStatus === 'object' &&
        Array.isArray(where.eVerificationStatus.in)
      ) {
        if (!where.eVerificationStatus.in.includes(itr.eVerificationStatus)) return false;
      } else if (itr.eVerificationStatus !== where.eVerificationStatus) {
        return false;
      }
    }
    if (where.receivedDate && typeof where.receivedDate === 'object') {
      const recTs = cs.receivedDate.getTime();
      if (where.receivedDate.gte !== undefined && !(recTs >= where.receivedDate.gte.getTime())) return false;
      if (where.receivedDate.lte !== undefined && !(recTs <= where.receivedDate.lte.getTime())) return false;
    }
    if (where.dueDate && typeof where.dueDate === 'object') {
      const dueTs = itr.dueDate.getTime();
      if (where.dueDate.lt !== undefined && !(dueTs < where.dueDate.lt.getTime())) return false;
      if (where.dueDate.lte !== undefined && !(dueTs <= where.dueDate.lte.getTime())) return false;
      if (where.dueDate.gt !== undefined && !(dueTs > where.dueDate.gt.getTime())) return false;
      if (where.dueDate.gte !== undefined && !(dueTs >= where.dueDate.gte.getTime())) return false;
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const c = state.clients.find((cl) => cl.id === itr.clientId);
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.acknowledgementNumber?.contains) {
          return matchesContains(itr.acknowledgementNumber, clause.acknowledgementNumber.contains);
        }
        if (clause.client?.name?.contains) return matchesContains(c?.name, clause.client.name.contains);
        if (clause.client?.panNumber?.contains) return matchesContains(c?.panNumber, clause.client.panNumber.contains);
        if (clause.client?.clientCode?.contains) return matchesContains(c?.clientCode, clause.client.clientCode.contains);
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateITR = (
    itr: IncomeTaxReturnRecord,
    args?: { select?: Record<string, any>; include?: Record<string, any> }
  ) => {
    if (args?.select) {
      const out = pickFields(itr, args.select) ?? {};
      if (args.select.client) {
        const c = state.clients.find((cl) => cl.id === itr.clientId) ?? null;
        out.client = pickFields(c, args.select.client.select);
      }
      if (args.select.assignedTo) {
        const u = itr.assignedToId ? state.users.find((us) => us.id === itr.assignedToId) ?? null : null;
        out.assignedTo = pickFields(u, args.select.assignedTo.select);
      }
      return out;
    }
    const out: Record<string, unknown> = { ...itr };
    if (args?.include?.client) {
      const c = state.clients.find((cl) => cl.id === itr.clientId) ?? null;
      out.client = pickFields(c, args.include.client.select);
    }
    if (args?.include?.assignedTo) {
      const u = itr.assignedToId ? state.users.find((us) => us.id === itr.assignedToId) ?? null : null;
      out.assignedTo = pickFields(u, args.include.assignedTo.select);
    }
    if (args?.include?.createdBy) {
      const u = state.users.find((us) => us.id === itr.createdById) ?? null;
      out.createdBy = pickFields(u, args.include.createdBy.select);
    }
    return out;
  };

  const matchesOfficeServiceWhere = (
    svc: OfficeServiceRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined) {
      if (typeof where.id === 'object' && where.id.not !== undefined) {
        if (svc.id === where.id.not) return false;
      } else if (svc.id !== where.id) {
        return false;
      }
    }
    if (where.officeId !== undefined && svc.officeId !== where.officeId) return false;
    if (where.category !== undefined && svc.category !== where.category) return false;
    if (where.serviceName !== undefined && svc.serviceName !== where.serviceName) return false;
    if (where.isActive !== undefined && svc.isActive !== where.isActive) return false;
    if (where.isSystemDefault !== undefined && svc.isSystemDefault !== where.isSystemDefault) {
      return false;
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.serviceName?.contains) {
          return matchesContains(svc.serviceName, clause.serviceName.contains);
        }
        if (clause.description?.contains) {
          return matchesContains(svc.description, clause.description.contains);
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateOfficeService = (
    svc: OfficeServiceRecord,
    args?: { select?: Record<string, boolean>; include?: Record<string, any> }
  ) => {
    if (args?.select) return pickFields(svc, args.select);
    const out: Record<string, unknown> = { ...svc };
    if (args?.include?._count?.select?.clientServices) {
      out._count = {
        clientServices: state.clientServices.filter(
          (cs) => cs.officeServiceId === svc.id
        ).length,
      };
    }
    return out;
  };

  const matchesClientServiceWhere = (
    cs: ClientServiceRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined) {
      if (typeof where.id === 'object') {
        if (where.id.not !== undefined && cs.id === where.id.not) return false;
        if (Array.isArray(where.id.in) && !where.id.in.includes(cs.id)) {
          return false;
        }
      } else if (cs.id !== where.id) {
        return false;
      }
    }
    if (where.officeId !== undefined && cs.officeId !== where.officeId) return false;
    if (where.clientId !== undefined && cs.clientId !== where.clientId) return false;
    if (where.client && Array.isArray(where.client.OR) && where.client.OR.length > 0) {
      const c = state.clients.find((cl) => cl.id === cs.clientId);
      const matched = where.client.OR.some((clause: Record<string, any>) => {
        if (clause.name?.contains) return matchesContains(c?.name, clause.name.contains);
        if (clause.clientCode?.contains) return matchesContains(c?.clientCode, clause.clientCode.contains);
        return false;
      });
      if (!matched) return false;
    }
    if (where.officeServiceId !== undefined && cs.officeServiceId !== where.officeServiceId) {
      return false;
    }
    if (where.serviceReference !== undefined && cs.serviceReference !== where.serviceReference) {
      return false;
    }
    if (where.financialYear !== undefined && cs.financialYear !== where.financialYear) {
      return false;
    }
    if (where.quarter !== undefined && cs.quarter !== where.quarter) return false;
    if (where.assignedToId !== undefined) {
      if (typeof where.assignedToId === 'object' && where.assignedToId.not === null) {
        if (cs.assignedToId === null) return false;
      } else if (cs.assignedToId !== where.assignedToId) {
        return false;
      }
    }
    if (where.filingStatus !== undefined) {
      if (typeof where.filingStatus === 'object') {
        if (Array.isArray(where.filingStatus.in)) {
          if (!where.filingStatus.in.includes(cs.filingStatus)) return false;
        }
        if (where.filingStatus.not !== undefined) {
          if (cs.filingStatus === where.filingStatus.not) return false;
        }
      } else if (cs.filingStatus !== where.filingStatus) {
        return false;
      }
    }
    if (where.officeService && typeof where.officeService === 'object') {
      const catItem = state.officeServices.find((o) => o.id === cs.officeServiceId);
      if (
        where.officeService.category !== undefined &&
        catItem?.category !== where.officeService.category
      ) {
        return false;
      }
    }
    if (where.receivedDate && typeof where.receivedDate === 'object') {
      const recTs = cs.receivedDate.getTime();
      if (where.receivedDate.gte !== undefined && !(recTs >= where.receivedDate.gte.getTime())) return false;
      if (where.receivedDate.lte !== undefined && !(recTs <= where.receivedDate.lte.getTime())) return false;
    }
    if (where.dueDate && typeof where.dueDate === 'object') {
      if (!cs.dueDate) return false;
      const dueTs = cs.dueDate.getTime();
      if (where.dueDate.lt !== undefined && !(dueTs < where.dueDate.lt.getTime())) return false;
      if (where.dueDate.lte !== undefined && !(dueTs <= where.dueDate.lte.getTime())) return false;
      if (where.dueDate.gt !== undefined && !(dueTs > where.dueDate.gt.getTime())) return false;
      if (where.dueDate.gte !== undefined && !(dueTs >= where.dueDate.gte.getTime())) return false;
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const c = state.clients.find((cl) => cl.id === cs.clientId);
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.serviceNameSnapshot?.contains) {
          return matchesContains(cs.serviceNameSnapshot, clause.serviceNameSnapshot.contains);
        }
        if (clause.serviceReference?.contains) {
          return matchesContains(cs.serviceReference, clause.serviceReference.contains);
        }
        if (clause.applicationReference?.contains) {
          return matchesContains(cs.applicationReference, clause.applicationReference.contains);
        }
        if (clause.client?.name?.contains) {
          return matchesContains(c?.name, clause.client.name.contains);
        }
        if (clause.client?.clientCode?.contains) {
          return matchesContains(c?.clientCode, clause.client.clientCode.contains);
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateClientService = (
    cs: ClientServiceRecord,
    args?: { select?: Record<string, any>; include?: Record<string, any> }
  ) => {
    if (args?.select) {
      const out = pickFields(cs, args.select) ?? {};
      if (args.select.client) {
        const c = state.clients.find((cl) => cl.id === cs.clientId) ?? null;
        out.client = pickFields(c, args.select.client.select);
      }
      if (args.select.officeService) {
        const cat = state.officeServices.find((o) => o.id === cs.officeServiceId) ?? null;
        out.officeService = pickFields(cat, args.select.officeService.select);
      }
      if (args.select.assignedTo) {
        const u = cs.assignedToId ? state.users.find((us) => us.id === cs.assignedToId) ?? null : null;
        out.assignedTo = pickFields(u, args.select.assignedTo.select);
      }
      return out;
    }
    const out: Record<string, unknown> = { ...cs };
    if (args?.include?.client) {
      const c = state.clients.find((cl) => cl.id === cs.clientId) ?? null;
      out.client = pickFields(c, args.include.client.select);
    }
    if (args?.include?.officeService) {
      const cat = state.officeServices.find((o) => o.id === cs.officeServiceId) ?? null;
      out.officeService = args.include.officeService === true
        ? cat
        : pickFields(cat, args.include.officeService.select);
    }
    if (args?.include?.assignedTo) {
      const u = cs.assignedToId ? state.users.find((us) => us.id === cs.assignedToId) ?? null : null;
      out.assignedTo = pickFields(u, args.include.assignedTo.select);
    }
    if (args?.include?.feeUpdatedBy) {
      const u = cs.feeUpdatedById ? state.users.find((us) => us.id === cs.feeUpdatedById) ?? null : null;
      out.feeUpdatedBy = pickFields(u, args.include.feeUpdatedBy.select);
    }
    if (args?.include?.createdBy) {
      const u = state.users.find((us) => us.id === cs.createdById) ?? null;
      out.createdBy = pickFields(u, args.include.createdBy.select);
    }
    return out;
  };

  const matchesPaymentWhere = (
    p: ClientPaymentRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined && p.id !== where.id) return false;
    if (where.officeId !== undefined && p.officeId !== where.officeId) return false;
    if (where.clientId !== undefined && p.clientId !== where.clientId) return false;
    if (where.paymentMethod !== undefined && p.paymentMethod !== where.paymentMethod) {
      return false;
    }
    if (where.status !== undefined && p.status !== where.status) return false;
    if (where.receiptNumber && typeof where.receiptNumber === 'object') {
      if (
        where.receiptNumber.startsWith &&
        !p.receiptNumber.startsWith(where.receiptNumber.startsWith)
      ) {
        return false;
      }
    } else if (where.receiptNumber !== undefined && p.receiptNumber !== where.receiptNumber) {
      return false;
    }
    if (where.receivedAt && typeof where.receivedAt === 'object') {
      const ts = p.receivedAt.getTime();
      if (where.receivedAt.gte !== undefined && !(ts >= where.receivedAt.gte.getTime())) {
        return false;
      }
      if (where.receivedAt.lte !== undefined && !(ts <= where.receivedAt.lte.getTime())) {
        return false;
      }
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const c = state.clients.find((cl) => cl.id === p.clientId);
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.receiptNumber?.contains) {
          return matchesContains(p.receiptNumber, clause.receiptNumber.contains);
        }
        if (clause.transactionReference?.contains) {
          return matchesContains(
            p.transactionReference,
            clause.transactionReference.contains
          );
        }
        if (clause.client?.name?.contains) {
          return matchesContains(c?.name, clause.client.name.contains);
        }
        if (clause.client?.clientCode?.contains) {
          return matchesContains(c?.clientCode, clause.client.clientCode.contains);
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateAllocation = (
    alloc: PaymentAllocationRecord,
    args?: { select?: Record<string, boolean>; include?: Record<string, any> }
  ) => {
    if (args?.select) {
      return pickFields(alloc, args.select);
    }
    const out: Record<string, unknown> = { ...alloc };
    if (args?.include?.clientService) {
      const cs = state.clientServices.find((s) => s.id === alloc.clientServiceId) ?? null;
      if (!cs) {
        out.clientService = null;
      } else {
        const csOut: Record<string, unknown> = args.include.clientService.select
          ? (pickFields(cs, args.include.clientService.select) ?? {})
          : { ...cs };
        if (args.include.clientService.select?.officeService) {
          const os = state.officeServices.find((o) => o.id === cs.officeServiceId) ?? null;
          csOut.officeService = pickFields(
            os,
            args.include.clientService.select.officeService.select
          );
        }
        out.clientService = csOut;
      }
    }
    return out;
  };

  const hydratePayment = (
    p: ClientPaymentRecord,
    args?: { select?: Record<string, any>; include?: Record<string, any> }
  ) => {
    if (args?.select) {
      const out: Record<string, unknown> = pickFields(p, args.select) ?? {};
      if (args.select.client) {
        const c = state.clients.find((cl) => cl.id === p.clientId) ?? null;
        out.client = pickFields(c, args.select.client.select);
      }
      if (args.select.receivedBy) {
        const u = state.users.find((us) => us.id === p.receivedById) ?? null;
        out.receivedBy = pickFields(u, args.select.receivedBy.select);
      }
      if (args.select.allocations) {
        const allocs = state.paymentAllocations.filter((a) => a.paymentId === p.id);
        out.allocations = allocs.map((a) =>
          hydrateAllocation(a, typeof args.select?.allocations === 'object' ? (args.select.allocations as any) : undefined)
        );
      }
      return out;
    }
    const out: Record<string, unknown> = { ...p };
    if (args?.include?.office) {
      const o = state.offices.find((ofc) => ofc.id === p.officeId) ?? null;
      out.office = pickFields(o, args.include.office.select);
    }
    if (args?.include?.client) {
      const c = state.clients.find((cl) => cl.id === p.clientId) ?? null;
      out.client = pickFields(c, args.include.client.select);
    }
    if (args?.include?.receivedBy) {
      const u = state.users.find((us) => us.id === p.receivedById) ?? null;
      out.receivedBy = pickFields(u, args.include.receivedBy.select);
    }
    if (args?.include?.voidedBy) {
      const u = p.voidedById ? state.users.find((us) => us.id === p.voidedById) ?? null : null;
      out.voidedBy = pickFields(u, args.include.voidedBy.select);
    }
    if (args?.include?.allocations) {
      const allocs = state.paymentAllocations.filter((a) => a.paymentId === p.id);
      out.allocations = allocs.map((a) =>
        hydrateAllocation(
          a,
          typeof args.include?.allocations === 'object' ? args.include.allocations : undefined
        )
      );
    }
    return out;
  };

  const matchesAllocationWhere = (
    alloc: PaymentAllocationRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.officeId !== undefined && alloc.officeId !== where.officeId) return false;
    if (where.paymentId !== undefined && alloc.paymentId !== where.paymentId) return false;
    if (where.clientServiceId !== undefined) {
      if (typeof where.clientServiceId === 'object' && Array.isArray(where.clientServiceId.in)) {
        if (!where.clientServiceId.in.includes(alloc.clientServiceId)) return false;
      } else if (alloc.clientServiceId !== where.clientServiceId) {
        return false;
      }
    }
    if (where.payment && where.payment.status !== undefined) {
      const p = state.clientPayments.find((pay) => pay.id === alloc.paymentId);
      if (!p || p.status !== where.payment.status) return false;
    }
    return true;
  };

  const matchesDocumentWhere = (
    doc: ClientDocumentRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined && doc.id !== where.id) return false;
    if (where.officeId !== undefined && doc.officeId !== where.officeId) return false;
    if (where.clientId !== undefined && doc.clientId !== where.clientId) return false;
    if (where.category !== undefined && doc.category !== where.category) return false;
    if (where.financialYear !== undefined && doc.financialYear !== where.financialYear) {
      return false;
    }
    if (where.status !== undefined && doc.status !== where.status) return false;
    if (where.expiryDate && typeof where.expiryDate === 'object') {
      if (!doc.expiryDate) return false;
      const ts = doc.expiryDate.getTime();
      if (where.expiryDate.lt !== undefined && !(ts < where.expiryDate.lt.getTime())) {
        return false;
      }
      if (where.expiryDate.gte !== undefined && !(ts >= where.expiryDate.gte.getTime())) {
        return false;
      }
      if (where.expiryDate.lte !== undefined && !(ts <= where.expiryDate.lte.getTime())) {
        return false;
      }
    }
    if (where.createdAt && typeof where.createdAt === 'object') {
      const ts = doc.createdAt.getTime();
      if (where.createdAt.gte !== undefined && !(ts >= where.createdAt.gte.getTime())) {
        return false;
      }
      if (where.createdAt.lte !== undefined && !(ts <= where.createdAt.lte.getTime())) {
        return false;
      }
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const c = state.clients.find((cl) => cl.id === doc.clientId);
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.documentName?.contains) {
          return matchesContains(doc.documentName, clause.documentName.contains);
        }
        if (clause.originalFileName?.contains) {
          return matchesContains(doc.originalFileName, clause.originalFileName.contains);
        }
        if (clause.client?.name?.contains) {
          return matchesContains(c?.name, clause.client.name.contains);
        }
        if (clause.client?.clientCode?.contains) {
          return matchesContains(c?.clientCode, clause.client.clientCode.contains);
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateDocument = (
    doc: ClientDocumentRecord,
    args?: { select?: Record<string, any>; include?: Record<string, any> }
  ) => {
    if (args?.select) {
      const out = pickFields(doc, args.select) ?? {};
      if (args.select.client) {
        const c = state.clients.find((cl) => cl.id === doc.clientId) ?? null;
        out.client = pickFields(c, args.select.client.select);
      }
      if (args.select.uploadedBy) {
        const u = state.users.find((us) => us.id === doc.uploadedById) ?? null;
        out.uploadedBy = pickFields(u, args.select.uploadedBy.select);
      }
      return out;
    }
    const out: Record<string, unknown> = { ...doc };
    if (args?.include?.client) {
      const c = state.clients.find((cl) => cl.id === doc.clientId) ?? null;
      out.client = pickFields(c, args.include.client.select);
    }
    if (args?.include?.uploadedBy) {
      const u = state.users.find((us) => us.id === doc.uploadedById) ?? null;
      out.uploadedBy = pickFields(u, args.include.uploadedBy.select);
    }
    return out;
  };

  const matchesDocumentRequestWhere = (
    req: ClientDocumentRequestRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined && req.id !== where.id) return false;
    if (where.officeId !== undefined && req.officeId !== where.officeId) return false;
    if (where.clientId !== undefined && req.clientId !== where.clientId) return false;
    if (where.assignedToId !== undefined && req.assignedToId !== where.assignedToId) return false;
    if (where.category !== undefined && req.category !== where.category) return false;
    if (where.templateType !== undefined && req.templateType !== where.templateType) return false;
    if (where.status !== undefined && req.status !== where.status) return false;
    if (where.receivedDate && typeof where.receivedDate === 'object') {
      const recTs = cs.receivedDate.getTime();
      if (where.receivedDate.gte !== undefined && !(recTs >= where.receivedDate.gte.getTime())) return false;
      if (where.receivedDate.lte !== undefined && !(recTs <= where.receivedDate.lte.getTime())) return false;
    }
    if (where.dueDate && typeof where.dueDate === 'object') {
      if (!req.dueDate) return false;
      const ts = req.dueDate.getTime();
      if (where.dueDate.lt !== undefined && !(ts < where.dueDate.lt.getTime())) return false;
      if (where.dueDate.lte !== undefined && !(ts <= where.dueDate.lte.getTime())) return false;
      if (where.dueDate.gte !== undefined && !(ts >= where.dueDate.gte.getTime())) return false;
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const c = state.clients.find((cl) => cl.id === req.clientId);
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.documentName?.contains) {
          return matchesContains(req.documentName, clause.documentName.contains);
        }
        if (clause.client?.name?.contains) {
          return matchesContains(c?.name, clause.client.name.contains);
        }
        if (clause.client?.clientCode?.contains) {
          return matchesContains(c?.clientCode, clause.client.clientCode.contains);
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateDocumentRequest = (
    req: ClientDocumentRequestRecord,
    args?: { select?: Record<string, any>; include?: Record<string, any> }
  ) => {
    if (args?.select) {
      const out = pickFields(req, args.select) ?? {};
      if (args.select.client) {
        const c = state.clients.find((cl) => cl.id === req.clientId) ?? null;
        out.client = pickFields(c, args.select.client.select);
      }
      if (args.select.assignedTo) {
        const u = req.assignedToId ? state.users.find((us) => us.id === req.assignedToId) ?? null : null;
        out.assignedTo = pickFields(u, args.select.assignedTo.select);
      }
      return out;
    }
    const out: Record<string, unknown> = { ...req };
    if (args?.include?.client) {
      const c = state.clients.find((cl) => cl.id === req.clientId) ?? null;
      out.client = pickFields(c, args.include.client.select);
    }
    if (args?.include?.requestedBy) {
      const u = state.users.find((us) => us.id === req.requestedById) ?? null;
      out.requestedBy = pickFields(u, args.include.requestedBy.select);
    }
    if (args?.include?.receivedDocument) {
      const d = req.receivedDocumentId
        ? state.clientDocuments.find((doc) => doc.id === req.receivedDocumentId) ?? null
        : null;
      out.receivedDocument = pickFields(d, args.include.receivedDocument.select);
    }
    return out;
  };

  const matchesReminderWhere = (
    rem: ReminderRecord,
    where: Record<string, any> = {}
  ): boolean => {
    if (where.id !== undefined && rem.id !== where.id) return false;
    if (where.officeId !== undefined && rem.officeId !== where.officeId) return false;
    if (where.clientId !== undefined && rem.clientId !== where.clientId) return false;
    if (where.reminderType !== undefined && rem.reminderType !== where.reminderType) {
      return false;
    }
    if (where.priority !== undefined && rem.priority !== where.priority) return false;
    if (where.status !== undefined && rem.status !== where.status) return false;
    if (where.assignedToId !== undefined && rem.assignedToId !== where.assignedToId) {
      return false;
    }
    if (where.dueAt && typeof where.dueAt === 'object') {
      const ts = rem.dueAt.getTime();
      if (where.dueAt.lt !== undefined && !(ts < where.dueAt.lt.getTime())) return false;
      if (where.dueAt.lte !== undefined && !(ts <= where.dueAt.lte.getTime())) return false;
      if (where.dueAt.gt !== undefined && !(ts > where.dueAt.gt.getTime())) return false;
      if (where.dueAt.gte !== undefined && !(ts >= where.dueAt.gte.getTime())) return false;
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const c = rem.clientId ? state.clients.find((cl) => cl.id === rem.clientId) : null;
      const matched = where.OR.some((clause: Record<string, any>) => {
        if (clause.title?.contains) return matchesContains(rem.title, clause.title.contains);
        if (clause.description?.contains) {
          return matchesContains(rem.description, clause.description.contains);
        }
        if (clause.client?.name?.contains) {
          return matchesContains(c?.name, clause.client.name.contains);
        }
        if (clause.client?.clientCode?.contains) {
          return matchesContains(c?.clientCode, clause.client.clientCode.contains);
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateReminder = (
    rem: ReminderRecord,
    args?: { select?: Record<string, any>; include?: Record<string, any> }
  ) => {
    if (args?.select) {
      const out = pickFields(rem, args.select) ?? {};
      if (args.select.client) {
        const c = rem.clientId ? state.clients.find((cl) => cl.id === rem.clientId) ?? null : null;
        out.client = pickFields(c, args.select.client.select);
      }
      if (args.select.assignedTo) {
        const u = rem.assignedToId ? state.users.find((us) => us.id === rem.assignedToId) ?? null : null;
        out.assignedTo = pickFields(u, args.select.assignedTo.select);
      }
      return out;
    }
    const out: Record<string, unknown> = { ...rem };
    if (args?.include?.client) {
      const c = rem.clientId ? state.clients.find((cl) => cl.id === rem.clientId) ?? null : null;
      out.client = pickFields(c, args.include.client.select);
    }
    if (args?.include?.assignedTo) {
      const u = rem.assignedToId ? state.users.find((us) => us.id === rem.assignedToId) ?? null : null;
      out.assignedTo = pickFields(u, args.include.assignedTo.select);
    }
    if (args?.include?.createdBy) {
      const u = state.users.find((us) => us.id === rem.createdById) ?? null;
      out.createdBy = pickFields(u, args.include.createdBy.select);
    }
    if (args?.include?.completedBy) {
      const u = rem.completedById ? state.users.find((us) => us.id === rem.completedById) ?? null : null;
      out.completedBy = pickFields(u, args.include.completedBy.select);
    }
    if (args?.include?.gstReturn) {
      const g = rem.gstReturnId ? state.gstReturns.find((gr) => gr.id === rem.gstReturnId) ?? null : null;
      out.gstReturn = pickFields(g, args.include.gstReturn.select);
    }
    if (args?.include?.incomeTaxReturn) {
      const itr = rem.incomeTaxReturnId
        ? state.incomeTaxReturns.find((i) => i.id === rem.incomeTaxReturnId) ?? null
        : null;
      out.incomeTaxReturn = pickFields(itr, args.include.incomeTaxReturn.select);
    }
    if (args?.include?.clientService) {
      const cs = rem.clientServiceId
        ? state.clientServices.find((s) => s.id === rem.clientServiceId) ?? null
        : null;
      out.clientService = pickFields(cs, args.include.clientService.select);
    }
    if (args?.include?.documentRequest) {
      const dr = rem.documentRequestId
        ? state.clientDocumentRequests.find((r) => r.id === rem.documentRequestId) ?? null
        : null;
      out.documentRequest = pickFields(dr, args.include.documentRequest.select);
    }
    return out;
  };

  const client: any = {
    _state: state,
    _reset: reset,
    $queryRaw: async () => [{ 1: 1 }],
    $disconnect: async () => {},
    $transaction: async (
      fn: (tx: any) => Promise<any>,
      _options?: { maxWait?: number; timeout?: number }
    ) => {
      const run = async () => {
        const snapshot = structuredClone(state);
        try {
          return await fn(client);
        } catch (err) {
          state.roles = snapshot.roles;
          state.offices = snapshot.offices;
          state.users = snapshot.users;
          state.refreshTokens = snapshot.refreshTokens;
          state.auditLogs = snapshot.auditLogs;
          state.clients = snapshot.clients;
          state.gstRegistrations = snapshot.gstRegistrations;
          state.gstReturns = snapshot.gstReturns;
          state.incomeTaxReturns = snapshot.incomeTaxReturns;
          state.officeServices = snapshot.officeServices;
          state.clientServices = snapshot.clientServices;
          state.clientPayments = snapshot.clientPayments;
          state.paymentAllocations = snapshot.paymentAllocations;
          state.clientDocuments = snapshot.clientDocuments;
          state.clientDocumentRequests = snapshot.clientDocumentRequests;
          state.reminders = snapshot.reminders;
          state.workAssignments = snapshot.workAssignments;
          state.staffAttendances = snapshot.staffAttendances;
          throw err;
        }
      };
      const next = txQueue.then(run, run);
      txQueue = next.catch(() => {});
      return next;
    },

    role: {
      findUnique: async ({ where }: { where: { code: RoleCode } }) => {
        return state.roles.find((r) => r.code === where.code) ?? null;
      },
      upsert: async ({
        where,
        create,
      }: {
        where: { code: RoleCode };
        create: { code: RoleCode; name: string; description?: string };
      }) => {
        const existing = state.roles.find((r) => r.code === where.code);
        if (existing) return existing;
        const now = new Date();
        const created: RoleRecord = {
          id: crypto.randomUUID(),
          code: create.code,
          name: create.name,
          description: create.description ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.roles.push(created);
        return created;
      },
    },

    office: {
      findUnique: async (args: any) => {
        const { where, include, select } = args ?? {};
        const office = state.offices.find(
          (o) =>
            (where?.id !== undefined && o.id === where.id) ||
            (where?.email !== undefined && o.email === where.email) ||
            (where?.code !== undefined && o.code === where.code)
        );
        if (!office) return null;
        if (select) return pickFields(office, select);
        const out: Record<string, any> = { ...office };
        if (include?._count?.select) {
          out._count = {};
          if (include._count.select.users) {
            out._count.users = state.users.filter((u) => u.officeId === office.id).length;
          }
          if (include._count.select.clients) {
            out._count.clients = state.clients.filter((c) => c.officeId === office.id).length;
          }
          if (include._count.select.clientDocuments) {
            out._count.clientDocuments = state.clientDocuments.filter(
              (d) => d.officeId === office.id
            ).length;
          }
        }
        if (include?.subscription) {
          const sub = state.officeSubscriptions.find((s) => s.officeId === office.id) ?? null;
          if (sub && typeof include.subscription === 'object' && include.subscription.include?.plan) {
            out.subscription = {
              ...sub,
              plan: state.subscriptionPlans.find((p) => p.id === sub.planId) ?? null,
            };
          } else {
            out.subscription = sub ? { ...sub } : null;
          }
        }
        return out;
      },
      findMany: async (args: any = {}) => {
        const { where, include, orderBy } = args;
        let items = state.offices.filter((o) => {
          if (where?.isSuspended !== undefined && o.isSuspended !== where.isSuspended) {
            return false;
          }
          if (Array.isArray(where?.OR) && where.OR.length > 0) {
            const matched = where.OR.some((clause: Record<string, any>) => {
              if (clause.name?.contains) return matchesContains(o.name, clause.name.contains);
              if (clause.code?.contains) return matchesContains(o.code, clause.code.contains);
              if (clause.email?.contains) return matchesContains(o.email, clause.email.contains);
              return false;
            });
            if (!matched) return false;
          }
          return true;
        });
        if (orderBy?.some?.((ob: any) => ob.createdAt === 'desc')) {
          items = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        return items.map((office) => {
          const out: Record<string, any> = { ...office };
          if (include?._count?.select) {
            out._count = {};
            if (include._count.select.users) {
              out._count.users = state.users.filter((u) => u.officeId === office.id).length;
            }
            if (include._count.select.clients) {
              out._count.clients = state.clients.filter((c) => c.officeId === office.id).length;
            }
            if (include._count.select.clientDocuments) {
              out._count.clientDocuments = state.clientDocuments.filter(
                (d) => d.officeId === office.id
              ).length;
            }
          }
          if (include?.subscription) {
            const sub = state.officeSubscriptions.find((s) => s.officeId === office.id) ?? null;
            if (sub && typeof include.subscription === 'object' && include.subscription.include?.plan) {
              out.subscription = {
                ...sub,
                plan: state.subscriptionPlans.find((p) => p.id === sub.planId) ?? null,
              };
            } else {
              out.subscription = sub ? { ...sub } : null;
            }
          }
          return out;
        });
      },
      create: async ({ data }: { data: any }) => {
        const dup = state.offices.find(
          (o) => o.email === data.email || o.code === data.code
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on Office',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date(Date.now() + state.offices.length);
        const created: OfficeRecord = {
          id: crypto.randomUUID(),
          name: data.name,
          code: data.code,
          email: data.email,
          phone: data.phone ?? null,
          address: data.address ?? null,
          isActive: data.isActive ?? true,
          isSuspended: data.isSuspended ?? false,
          suspendedReason: data.suspendedReason ?? null,
          suspendedAt: data.suspendedAt ?? null,
          onboardingStep: data.onboardingStep ?? 1,
          onboardingCompletedAt: data.onboardingCompletedAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.offices.push(created);
        return { ...created };
      },
      update: async ({ where, data, include }: any) => {
        const office = state.offices.find((o) => o.id === where.id);
        if (!office) throw new Error('Office not found');
        Object.assign(office, data, { updatedAt: new Date() });
        return client.office.findUnique({ where: { id: office.id }, include });
      },
    },

    user: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; email?: string };
        include?: { role?: boolean; office?: boolean };
      }) => {
        const user = state.users.find(
          (u) =>
            (where.id !== undefined && u.id === where.id) ||
            (where.email !== undefined && u.email === where.email)
        );
        return user ? hydrateUser(user, include) : null;
      },
      findFirst: async ({
        where,
        include,
        select,
      }: {
        where: Record<string, unknown>;
        include?: { role?: boolean; office?: any };
        select?: Record<string, any>;
      }) => {
        const user = state.users.find((u) => matchesUserWhere(u, where));
        return user ? hydrateUser(user, include, select) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.user.findFirst(args);
        if (!found) throw new Error('User not found');
        return found;
      },
      findMany: async ({
        where,
        include,
        select,
        skip,
        take,
      }: {
        where?: Record<string, unknown>;
        include?: { role?: boolean; office?: any };
        select?: Record<string, any>;
        skip?: number;
        take?: number;
      }) => {
        let items = state.users.filter((u) => matchesUserWhere(u, where));
        items = [...items].sort((a, b) => a.fullName.localeCompare(b.fullName));
        const s = skip ?? 0;
        const sliced = take !== undefined ? items.slice(s, s + take) : items.slice(s);
        return sliced.map((u) => hydrateUser(u, include, select));
      },
      count: async ({ where }: { where?: Record<string, unknown> }) => {
        return state.users.filter((u) => matchesUserWhere(u, where)).length;
      },
      create: async ({
        data,
        include,
      }: {
        data: {
          officeId: string;
          roleId: string;
          fullName: string;
          email: string;
          phone?: string | null;
          employeeCode?: string | null;
          designation?: string | null;
          joiningDate?: Date | null;
          notes?: string | null;
          passwordHash: string;
          isActive?: boolean;
          lastLoginAt?: Date | null;
        };
        include?: { role?: boolean; office?: any };
      }) => {
        if (data.employeeCode) {
          const dupCode = state.users.find(
            (u) => u.officeId === data.officeId && u.employeeCode === data.employeeCode
          );
          if (dupCode) {
            throw new Prisma.PrismaClientKnownRequestError(
              'Unique constraint failed on employeeCode',
              { code: 'P2002', clientVersion: 'test' }
            );
          }
        }
        const now = new Date();
        const created: UserRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          roleId: data.roleId,
          fullName: data.fullName,
          email: data.email,
          phone: data.phone ?? null,
          employeeCode: data.employeeCode ?? null,
          designation: data.designation ?? null,
          joiningDate: data.joiningDate ?? null,
          notes: data.notes ?? null,
          passwordHash: data.passwordHash,
          isActive: data.isActive ?? true,
          lastLoginAt: data.lastLoginAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.users.push(created);
        return hydrateUser(created, include);
      },
      update: async ({
        where,
        data,
        include,
      }: {
        where: { id: string };
        data: Partial<UserRecord>;
        include?: { role?: boolean; office?: any };
      }) => {
        const user = state.users.find((u) => u.id === where.id);
        if (!user) throw new Error('User not found');
        if (data.employeeCode) {
          const dupCode = state.users.find(
            (u) =>
              u.id !== user.id &&
              u.officeId === user.officeId &&
              u.employeeCode === data.employeeCode
          );
          if (dupCode) {
            throw new Prisma.PrismaClientKnownRequestError(
              'Unique constraint failed on employeeCode',
              { code: 'P2002', clientVersion: 'test' }
            );
          }
        }
        Object.assign(user, data, { updatedAt: new Date() });
        return hydrateUser(user, include);
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Partial<UserRecord>;
      }) => {
        let count = 0;
        for (const user of state.users) {
          if (matchesUserWhere(user, where)) {
            Object.assign(user, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    emailOtp: {
      findFirst: async ({
        where,
        orderBy,
      }: {
        where?: {
          id?: string;
          userId?: string;
          email?: string;
          consumedAt?: Date | null;
          createdAt?: { gte?: Date };
        };
        orderBy?: { createdAt?: 'asc' | 'desc' };
      }) => {
        let rows = state.emailOtps.filter((o) => {
          if (where?.id !== undefined && o.id !== where.id) return false;
          if (where?.userId !== undefined && o.userId !== where.userId) return false;
          if (where?.email !== undefined && o.email !== where.email) return false;
          if (where?.consumedAt !== undefined && o.consumedAt !== where.consumedAt) {
            return false;
          }
          if (
            where?.createdAt?.gte !== undefined &&
            o.createdAt.getTime() < where.createdAt.gte.getTime()
          ) {
            return false;
          }
          return true;
        });
        if (orderBy?.createdAt === 'desc') {
          rows = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        } else if (orderBy?.createdAt === 'asc') {
          rows = rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        }
        return rows[0] ? { ...rows[0] } : null;
      },
      create: async ({
        data,
      }: {
        data: Omit<EmailOtpRecord, 'id' | 'attempts' | 'consumedAt' | 'createdAt'>;
      }) => {
        const created: EmailOtpRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          userId: data.userId,
          email: data.email,
          otpHash: data.otpHash,
          attempts: 0,
          expiresAt: data.expiresAt,
          consumedAt: null,
          ipAddress: data.ipAddress ?? null,
          createdAt: new Date(),
        };
        state.emailOtps.push(created);
        return { ...created };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<EmailOtpRecord>;
      }) => {
        const row = state.emailOtps.find((o) => o.id === where.id);
        if (!row) throw new Error('EmailOtp not found');
        Object.assign(row, data);
        return { ...row };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where?: {
          id?: string;
          userId?: string;
          consumedAt?: Date | null;
        };
        data: Partial<EmailOtpRecord>;
      }) => {
        let count = 0;
        for (const o of state.emailOtps) {
          if (where?.id !== undefined && o.id !== where.id) continue;
          if (where?.userId !== undefined && o.userId !== where.userId) continue;
          if (where?.consumedAt !== undefined && o.consumedAt !== where.consumedAt) {
            continue;
          }
          Object.assign(o, data);
          count += 1;
        }
        return { count };
      },
    },

    refreshToken: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; tokenHash?: string };
        include?: { user?: { include?: { role?: boolean; office?: boolean } } };
      }) => {
        const rt = state.refreshTokens.find(
          (t) =>
            (where.id !== undefined && t.id === where.id) ||
            (where.tokenHash !== undefined && t.tokenHash === where.tokenHash)
        );
        if (!rt) return null;
        const out: Record<string, unknown> = { ...rt };
        if (include?.user) {
          const user = state.users.find((u) => u.id === rt.userId);
          out.user = user ? hydrateUser(user, include.user.include) : null;
        }
        return out;
      },
      create: async ({
        data,
      }: {
        data: Omit<RefreshTokenRecord, 'id' | 'revokedAt' | 'replacedByTokenId' | 'createdAt'>;
      }) => {
        const created: RefreshTokenRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          userId: data.userId,
          tokenHash: data.tokenHash,
          familyId: data.familyId,
          expiresAt: data.expiresAt,
          revokedAt: null,
          replacedByTokenId: null,
          userAgent: data.userAgent ?? null,
          ipAddress: data.ipAddress ?? null,
          createdAt: new Date(),
        };
        state.refreshTokens.push(created);
        return { ...created };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<RefreshTokenRecord>;
      }) => {
        const rt = state.refreshTokens.find((t) => t.id === where.id);
        if (!rt) throw new Error('RefreshToken not found');
        Object.assign(rt, data);
        return { ...rt };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id?: string;
          userId?: string;
          officeId?: string;
          familyId?: string;
          revokedAt?: null;
        };
        data: Partial<RefreshTokenRecord>;
      }) => {
        let count = 0;
        for (const rt of state.refreshTokens) {
          if (where.id !== undefined && rt.id !== where.id) continue;
          if (where.userId !== undefined && rt.userId !== where.userId) continue;
          if (where.officeId !== undefined && rt.officeId !== where.officeId) continue;
          if (where.familyId !== undefined && rt.familyId !== where.familyId) continue;
          if (where.revokedAt === null && rt.revokedAt !== null) continue;
          Object.assign(rt, data);
          count += 1;
        }
        return { count };
      },
    },

    auditLog: {
      findMany: async (args: any) => {
        let items = state.auditLogs.filter((ev) => {
          const w = args?.where ?? {};
          if (w.officeId !== undefined && ev.officeId !== w.officeId) return false;
          if (w.actorUserId !== undefined && ev.actorUserId !== w.actorUserId) return false;
          if (w.action !== undefined && ev.action !== w.action) return false;
          if (w.createdAt && typeof w.createdAt === 'object') {
            const ts = ev.createdAt.getTime();
            if (w.createdAt.gte && !(ts >= w.createdAt.gte.getTime())) return false;
            if (w.createdAt.lte && !(ts <= w.createdAt.lte.getTime())) return false;
          }
          if (Array.isArray(w.OR) && w.OR.length > 0) {
            const matched = w.OR.some((clause: any) => {
              if (clause.action?.contains) return matchesContains(ev.action, clause.action.contains);
              if (clause.targetType?.contains) return matchesContains(ev.targetType, clause.targetType.contains);
              return false;
            });
            if (!matched) return false;
          }
          return true;
        });
        items = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced = take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((ev) => {
          const out: Record<string, any> = args?.select ? pickFields(ev, args.select) ?? {} : { ...ev };
          if (args?.select?.actorUser) {
            const u = ev.actorUserId ? state.users.find((us) => us.id === ev.actorUserId) ?? null : null;
            if (!u) {
              out.actorUser = null;
            } else {
              const uOut = pickFields(u, args.select.actorUser.select) ?? {};
              if (args.select.actorUser.select?.role) {
                const rl = state.roles.find((r) => r.id === u.roleId) ?? null;
                uOut.role = pickFields(rl, args.select.actorUser.select.role.select);
              }
              out.actorUser = uOut;
            }
          }
          return out;
        });
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        const rows = await client.auditLog.findMany({ where });
        return rows.length;
      },
      create: async ({ data }: { data: Omit<AuditLogRecord, 'id' | 'createdAt'> }) => {
        const created: AuditLogRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          actorUserId: data.actorUserId ?? null,
          action: data.action,
          targetType: data.targetType ?? null,
          targetId: data.targetId ?? null,
          metadata: data.metadata ?? null,
          ipAddress: data.ipAddress ?? null,
          userAgent: data.userAgent ?? null,
          createdAt: new Date(),
        };
        state.auditLogs.push(created);
        return { ...created };
      },
    },

    client: {
      findFirst: async (args: {
        where?: Record<string, any>;
        select?: Record<string, boolean>;
        include?: { createdBy?: any };
      }) => {
        const found = state.clients.find((c) => matchesClientWhere(c, args?.where));
        return found ? hydrateClient(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.client.findFirst(args);
        if (!found) throw new Error('Client not found');
        return found;
      },
      findMany: async (args: {
        where?: Record<string, any>;
        select?: Record<string, boolean>;
        include?: { createdBy?: any };
        orderBy?: Array<Record<string, 'asc' | 'desc'>>;
        skip?: number;
        take?: number;
      }) => {
        let items = state.clients.filter((c) => matchesClientWhere(c, args?.where));
        items = [...items].sort((a, b) => {
          const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
          if (timeDiff !== 0) return timeDiff;
          return a.name.localeCompare(b.name);
        });
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced =
          take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((c) => hydrateClient(c, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.clients.filter((c) => matchesClientWhere(c, where)).length;
      },
      groupBy: async ({ by, where }: { by: string[]; where?: Record<string, any> }) => {
        const rows = state.clients.filter((c) => matchesClientWhere(c, where));
        const groups = new Map<string, { item: any; count: number }>();
        for (const r of rows) {
          const key = by.map((k) => String((r as any)[k])).join('|');
          const entry = groups.get(key) ?? { item: r, count: 0 };
          entry.count += 1;
          groups.set(key, entry);
        }
        return Array.from(groups.values()).map(({ item, count }) => {
          const obj: Record<string, any> = { _count: { _all: count } };
          for (const k of by) obj[k] = (item as any)[k];
          return obj;
        });
      },
      create: async ({
        data,
        include,
      }: {
        data: Omit<ClientRecord, 'id' | 'createdAt' | 'updatedAt'>;
        include?: { createdBy?: any };
      }) => {
        const dup = state.clients.find(
          (c) => c.officeId === data.officeId && c.clientCode === data.clientCode
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on the fields: (`officeId`,`clientCode`)',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date(Date.now() + state.clients.length);
        const created: ClientRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientCode: data.clientCode,
          name: data.name,
          mobile: data.mobile,
          alternateMobile: data.alternateMobile ?? null,
          email: data.email ?? null,
          address: data.address ?? null,
          city: data.city ?? null,
          state: data.state ?? null,
          pincode: data.pincode ?? null,
          panNumber: data.panNumber ?? null,
          gstin: data.gstin ?? null,
          clientType: data.clientType,
          notes: data.notes ?? null,
          status: data.status,
          createdById: data.createdById,
          createdAt: now,
          updatedAt: now,
        };
        state.clients.push(created);
        return hydrateClient(created, { include });
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, any>;
        data: Partial<ClientRecord>;
      }) => {
        let count = 0;
        for (const c of state.clients) {
          if (matchesClientWhere(c, where)) {
            if (data.clientCode && data.clientCode !== c.clientCode) {
              const dup = state.clients.find(
                (other) =>
                  other.id !== c.id &&
                  other.officeId === c.officeId &&
                  other.clientCode === data.clientCode
              );
              if (dup) {
                throw new Prisma.PrismaClientKnownRequestError(
                  'Unique constraint failed on the fields: (`officeId`,`clientCode`)',
                  { code: 'P2002', clientVersion: 'test' }
                );
              }
            }
            Object.assign(c, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    gSTRegistration: {
      findFirst: async (args: any) => {
        const found = state.gstRegistrations.find((r) =>
          matchesGSTRegistrationWhere(r, args?.where)
        );
        return found ? hydrateGSTRegistration(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.gSTRegistration.findFirst(args);
        if (!found) throw new Error('GSTRegistration not found');
        return found;
      },
      findMany: async (args: any) => {
        let items = state.gstRegistrations.filter((r) =>
          matchesGSTRegistrationWhere(r, args?.where)
        );
        items = [...items].sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
        );
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced =
          take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((r) => hydrateGSTRegistration(r, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.gstRegistrations.filter((r) =>
          matchesGSTRegistrationWhere(r, where)
        ).length;
      },
      create: async ({ data, include }: any) => {
        const dup = state.gstRegistrations.find(
          (r) => r.officeId === data.officeId && r.gstin === data.gstin
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on the fields: (`officeId`,`gstin`)',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date(Date.now() + state.gstRegistrations.length);
        const created: GSTRegistrationRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientId: data.clientId,
          gstin: data.gstin,
          legalName: data.legalName ?? null,
          tradeName: data.tradeName ?? null,
          registrationType: data.registrationType ?? null,
          status: data.status ?? GSTRegistrationStatus.ACTIVE,
          createdById: data.createdById,
          createdAt: now,
          updatedAt: now,
        };
        state.gstRegistrations.push(created);
        return hydrateGSTRegistration(created, { include });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const r of state.gstRegistrations) {
          if (matchesGSTRegistrationWhere(r, where)) {
            if (data.gstin && data.gstin !== r.gstin) {
              const dup = state.gstRegistrations.find(
                (other) =>
                  other.id !== r.id &&
                  other.officeId === r.officeId &&
                  other.gstin === data.gstin
              );
              if (dup) {
                throw new Prisma.PrismaClientKnownRequestError(
                  'Unique constraint failed on the fields: (`officeId`,`gstin`)',
                  { code: 'P2002', clientVersion: 'test' }
                );
              }
            }
            Object.assign(r, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    gSTReturn: {
      findFirst: async (args: any) => {
        const found = state.gstReturns.find((ret) =>
          matchesGSTReturnWhere(ret, args?.where)
        );
        return found ? hydrateGSTReturn(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.gSTReturn.findFirst(args);
        if (!found) throw new Error('GSTReturn not found');
        return found;
      },
      findMany: async (args: any) => {
        let items = state.gstReturns.filter((ret) =>
          matchesGSTReturnWhere(ret, args?.where)
        );
        items = [...items].sort((a, b) => {
          const dueDiff = a.dueDate.getTime() - b.dueDate.getTime();
          if (dueDiff !== 0) return dueDiff;
          return b.createdAt.getTime() - a.createdAt.getTime();
        });
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced =
          take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((ret) => hydrateGSTReturn(ret, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.gstReturns.filter((ret) =>
          matchesGSTReturnWhere(ret, where)
        ).length;
      },
      groupBy: async ({ by, where }: { by: string[]; where?: Record<string, any> }) => {
        const rows = state.gstReturns.filter((ret) => matchesGSTReturnWhere(ret, where));
        const groups = new Map<string, { item: any; count: number }>();
        for (const r of rows) {
          const key = by.map((k) => String((r as any)[k])).join('|');
          const entry = groups.get(key) ?? { item: r, count: 0 };
          entry.count += 1;
          groups.set(key, entry);
        }
        return Array.from(groups.values()).map(({ item, count }) => {
          const obj: Record<string, any> = { _count: { _all: count } };
          for (const k of by) obj[k] = (item as any)[k];
          return obj;
        });
      },
      create: async ({ data, include }: any) => {
        const dup = state.gstReturns.find(
          (ret) =>
            ret.officeId === data.officeId &&
            ret.gstRegistrationId === data.gstRegistrationId &&
            ret.returnType === data.returnType &&
            ret.financialYear === data.financialYear &&
            ret.taxPeriod === data.taxPeriod
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on GST return',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date(Date.now() + state.gstReturns.length);
        const created: GSTReturnRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientId: data.clientId,
          gstRegistrationId: data.gstRegistrationId,
          returnType: data.returnType,
          filingFrequency: data.filingFrequency,
          financialYear: data.financialYear,
          taxPeriod: data.taxPeriod,
          dueDate: data.dueDate,
          filingStatus: data.filingStatus ?? GSTFilingStatus.NOT_STARTED,
          filingDate: data.filingDate ?? null,
          arn: data.arn ?? null,
          assignedToId: data.assignedToId ?? null,
          notes: data.notes ?? null,
          agreedFeeAmount: toDecimalString(data.agreedFeeAmount ?? '0.00'),
          feeUpdatedAt: data.feeUpdatedAt ?? null,
          feeUpdatedById: data.feeUpdatedById ?? null,
          createdById: data.createdById,
          createdAt: now,
          updatedAt: now,
        };
        state.gstReturns.push(created);
        return hydrateGSTReturn(created, { include });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const ret of state.gstReturns) {
          if (matchesGSTReturnWhere(ret, where)) {
            Object.assign(ret, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    incomeTaxReturn: {
      findFirst: async (args: any) => {
        const found = state.incomeTaxReturns.find((itr) =>
          matchesITRWhere(itr, args?.where)
        );
        return found ? hydrateITR(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.incomeTaxReturn.findFirst(args);
        if (!found) throw new Error('IncomeTaxReturn not found');
        return found;
      },
      findMany: async (args: any) => {
        let items = state.incomeTaxReturns.filter((itr) =>
          matchesITRWhere(itr, args?.where)
        );
        items = [...items].sort((a, b) => {
          const dueDiff = a.dueDate.getTime() - b.dueDate.getTime();
          if (dueDiff !== 0) return dueDiff;
          return b.createdAt.getTime() - a.createdAt.getTime();
        });
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced =
          take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((itr) => hydrateITR(itr, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.incomeTaxReturns.filter((itr) =>
          matchesITRWhere(itr, where)
        ).length;
      },
      groupBy: async ({ by, where }: { by: string[]; where?: Record<string, any> }) => {
        const rows = state.incomeTaxReturns.filter((itr) => matchesITRWhere(itr, where));
        return runGroupBy(rows, by);
      },
      create: async ({ data, include }: any) => {
        const dup = state.incomeTaxReturns.find(
          (itr) =>
            itr.officeId === data.officeId &&
            itr.clientId === data.clientId &&
            itr.assessmentYear === data.assessmentYear &&
            itr.filingNature === data.filingNature &&
            itr.revisionNumber === (data.revisionNumber ?? 0)
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on IncomeTaxReturn',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date(Date.now() + state.incomeTaxReturns.length);
        const created: IncomeTaxReturnRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientId: data.clientId,
          returnType: data.returnType,
          financialYear: data.financialYear,
          assessmentYear: data.assessmentYear,
          filingNature: data.filingNature ?? ITRFilingNature.ORIGINAL,
          revisionNumber: data.revisionNumber ?? 0,
          filingStatus: data.filingStatus ?? ITRFilingStatus.NOT_STARTED,
          dueDate: data.dueDate,
          assignedToId: data.assignedToId ?? null,
          filingDate: data.filingDate ?? null,
          acknowledgementNumber: data.acknowledgementNumber ?? null,
          eVerificationStatus:
            data.eVerificationStatus ?? ITREVerificationStatus.NOT_STARTED,
          eVerificationDate: data.eVerificationDate ?? null,
          notes: data.notes ?? null,
          createdById: data.createdById,
          createdAt: now,
          updatedAt: now,
        };
        state.incomeTaxReturns.push(created);
        return hydrateITR(created, { include });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const itr of state.incomeTaxReturns) {
          if (matchesITRWhere(itr, where)) {
            Object.assign(itr, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    officeService: {
      findFirst: async (args: any) => {
        const found = state.officeServices.find((svc) =>
          matchesOfficeServiceWhere(svc, args?.where)
        );
        return found ? hydrateOfficeService(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.officeService.findFirst(args);
        if (!found) throw new Error('OfficeService not found');
        return found;
      },
      findMany: async (args: any) => {
        const items = state.officeServices.filter((svc) =>
          matchesOfficeServiceWhere(svc, args?.where)
        );
        const sorted = [...items].sort((a, b) => {
          const catCmp = a.category.localeCompare(b.category);
          if (catCmp !== 0) return catCmp;
          if (a.isSystemDefault !== b.isSystemDefault) {
            return a.isSystemDefault ? -1 : 1;
          }
          return a.serviceName.localeCompare(b.serviceName);
        });
        return sorted.map((svc) => hydrateOfficeService(svc, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.officeServices.filter((svc) =>
          matchesOfficeServiceWhere(svc, where)
        ).length;
      },
      create: async ({ data, include }: any) => {
        const dup = state.officeServices.find(
          (svc) =>
            svc.officeId === data.officeId &&
            svc.category === data.category &&
            svc.serviceName === data.serviceName
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on OfficeService',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date(Date.now() + state.officeServices.length);
        const created: OfficeServiceRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          category: data.category,
          serviceName: data.serviceName,
          description: data.description ?? null,
          isActive: data.isActive ?? true,
          isSystemDefault: data.isSystemDefault ?? false,
          createdAt: now,
          updatedAt: now,
        };
        state.officeServices.push(created);
        return hydrateOfficeService(created, { include });
      },
      createMany: async ({ data, skipDuplicates }: any) => {
        let count = 0;
        for (const item of data) {
          const dup = state.officeServices.find(
            (svc) =>
              svc.officeId === item.officeId &&
              svc.category === item.category &&
              svc.serviceName === item.serviceName
          );
          if (dup) {
            if (skipDuplicates) continue;
            throw new Prisma.PrismaClientKnownRequestError(
              'Unique constraint failed on OfficeService',
              { code: 'P2002', clientVersion: 'test' }
            );
          }
          const now = new Date(Date.now() + state.officeServices.length);
          state.officeServices.push({
            id: crypto.randomUUID(),
            officeId: item.officeId,
            category: item.category,
            serviceName: item.serviceName,
            description: item.description ?? null,
            isActive: item.isActive ?? true,
            isSystemDefault: item.isSystemDefault ?? false,
            createdAt: now,
            updatedAt: now,
          });
          count += 1;
        }
        return { count };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const svc of state.officeServices) {
          if (matchesOfficeServiceWhere(svc, where)) {
            if (data.serviceName && data.serviceName !== svc.serviceName) {
              const dup = state.officeServices.find(
                (other) =>
                  other.id !== svc.id &&
                  other.officeId === svc.officeId &&
                  other.category === svc.category &&
                  other.serviceName === data.serviceName
              );
              if (dup) {
                throw new Prisma.PrismaClientKnownRequestError(
                  'Unique constraint failed on OfficeService',
                  { code: 'P2002', clientVersion: 'test' }
                );
              }
            }
            Object.assign(svc, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    clientService: {
      findFirst: async (args: any) => {
        const found = state.clientServices.find((cs) =>
          matchesClientServiceWhere(cs, args?.where)
        );
        return found ? hydrateClientService(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.clientService.findFirst(args);
        if (!found) throw new Error('ClientService not found');
        return found;
      },
      findMany: async (args: any) => {
        let items = state.clientServices.filter((cs) =>
          matchesClientServiceWhere(cs, args?.where)
        );
        items = [...items].sort((a, b) => {
          const aDue = a.dueDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
          const bDue = b.dueDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
          if (aDue !== bDue) return aDue - bDue;
          const recDiff = b.receivedDate.getTime() - a.receivedDate.getTime();
          if (recDiff !== 0) return recDiff;
          return b.createdAt.getTime() - a.createdAt.getTime();
        });
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced =
          take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((cs) => hydrateClientService(cs, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.clientServices.filter((cs) =>
          matchesClientServiceWhere(cs, where)
        ).length;
      },
      groupBy: async ({ by, where }: { by: string[]; where?: Record<string, any> }) => {
        const rows = state.clientServices.filter((cs) => matchesClientServiceWhere(cs, where));
        return runGroupBy(rows, by);
      },
      create: async ({ data, include }: any) => {
        if (data.serviceReference) {
          const dup = state.clientServices.find(
            (cs) =>
              cs.officeId === data.officeId &&
              cs.serviceReference === data.serviceReference
          );
          if (dup) {
            throw new Prisma.PrismaClientKnownRequestError(
              'Unique constraint failed on ClientService',
              { code: 'P2002', clientVersion: 'test' }
            );
          }
        }
        const now = new Date(Date.now() + state.clientServices.length);
        const created: ClientServiceRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientId: data.clientId,
          officeServiceId: data.officeServiceId,
          serviceNameSnapshot: data.serviceNameSnapshot,
          serviceReference: data.serviceReference ?? null,
          financialYear: data.financialYear ?? null,
          quarter: data.quarter ?? null,
          applicationReference: data.applicationReference ?? null,
          filingStatus: data.filingStatus ?? ClientServiceStatus.NOT_STARTED,
          receivedDate: data.receivedDate,
          dueDate: data.dueDate ?? null,
          completionDate: data.completionDate ?? null,
          assignedToId: data.assignedToId ?? null,
          notes: data.notes ?? null,
          agreedFeeAmount: toDecimalString(data.agreedFeeAmount ?? '0.00'),
          feeUpdatedAt: data.feeUpdatedAt ?? null,
          feeUpdatedById: data.feeUpdatedById ?? null,
          createdById: data.createdById,
          createdAt: now,
          updatedAt: now,
        };
        state.clientServices.push(created);
        return hydrateClientService(created, { include });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const cs of state.clientServices) {
          if (matchesClientServiceWhere(cs, where)) {
            if (data.serviceReference && data.serviceReference !== cs.serviceReference) {
              const dup = state.clientServices.find(
                (other) =>
                  other.id !== cs.id &&
                  other.officeId === cs.officeId &&
                  other.serviceReference === data.serviceReference
              );
              if (dup) {
                throw new Prisma.PrismaClientKnownRequestError(
                  'Unique constraint failed on ClientService',
                  { code: 'P2002', clientVersion: 'test' }
                );
              }
            }
            Object.assign(
              cs,
              data,
              data.agreedFeeAmount !== undefined
                ? { agreedFeeAmount: toDecimalString(data.agreedFeeAmount) }
                : {},
              { updatedAt: new Date() }
            );
            count += 1;
          }
        }
        return { count };
      },
    },

    clientPayment: {
      findFirst: async (args: any) => {
        const found = state.clientPayments.find((p) =>
          matchesPaymentWhere(p, args?.where)
        );
        return found ? hydratePayment(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.clientPayment.findFirst(args);
        if (!found) throw new Error('ClientPayment not found');
        return found;
      },
      findMany: async (args: any) => {
        let items = state.clientPayments.filter((p) =>
          matchesPaymentWhere(p, args?.where)
        );
        items = [...items].sort((a, b) => {
          const recDiff = b.receivedAt.getTime() - a.receivedAt.getTime();
          if (recDiff !== 0) return recDiff;
          return b.createdAt.getTime() - a.createdAt.getTime();
        });
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced =
          take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((p) => hydratePayment(p, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.clientPayments.filter((p) =>
          matchesPaymentWhere(p, where)
        ).length;
      },
      aggregate: async ({ where, _sum }: { where?: Record<string, any>; _sum?: Record<string, boolean> }) => {
        const rows = state.clientPayments.filter((p) => matchesPaymentWhere(p, where));
        const sumOut: Record<string, string | null> = {};
        if (_sum) {
          for (const [f, enabled] of Object.entries(_sum)) {
            if (enabled) sumOut[f] = rows.length > 0 ? sumPaiseString(rows, f) : null;
          }
        }
        return {
          _count: { _all: rows.length },
          _sum: sumOut,
        };
      },
      groupBy: async ({
        by,
        where,
        _sum,
      }: {
        by: string[];
        where?: Record<string, any>;
        _sum?: Record<string, boolean>;
      }) => {
        const rows = state.clientPayments.filter((p) => matchesPaymentWhere(p, where));
        return runGroupBy(rows, by, _sum);
      },
      create: async ({ data, include }: any) => {
        const dup = state.clientPayments.find(
          (p) =>
            p.officeId === data.officeId &&
            p.receiptNumber === data.receiptNumber
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on ClientPayment',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date(Date.now() + state.clientPayments.length);
        const created: ClientPaymentRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientId: data.clientId,
          receiptNumber: data.receiptNumber,
          amount: toDecimalString(data.amount),
          paymentMethod: data.paymentMethod,
          transactionReference: data.transactionReference ?? null,
          receivedAt: data.receivedAt,
          notes: data.notes ?? null,
          status: data.status ?? PaymentStatus.ACTIVE,
          voidReason: data.voidReason ?? null,
          voidedAt: data.voidedAt ?? null,
          voidedById: data.voidedById ?? null,
          receivedById: data.receivedById,
          createdAt: now,
          updatedAt: now,
        };
        state.clientPayments.push(created);
        return hydratePayment(created, { include });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const p of state.clientPayments) {
          if (matchesPaymentWhere(p, where)) {
            Object.assign(p, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    paymentAllocation: {
      findMany: async (args: any) => {
        const items = state.paymentAllocations.filter((a) =>
          matchesAllocationWhere(a, args?.where)
        );
        return items.map((a) => hydrateAllocation(a, args));
      },
      groupBy: async ({
        by,
        where,
        _sum,
      }: {
        by: string[];
        where?: Record<string, any>;
        _sum?: Record<string, boolean>;
      }) => {
        const rows = state.paymentAllocations.filter((a) => matchesAllocationWhere(a, where));
        return runGroupBy(rows, by, _sum);
      },
      create: async ({ data, include }: any) => {
        const dup = state.paymentAllocations.find(
          (a) =>
            a.paymentId === data.paymentId &&
            a.clientServiceId === data.clientServiceId
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on PaymentAllocation',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const created: PaymentAllocationRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          paymentId: data.paymentId,
          clientServiceId: data.clientServiceId,
          allocatedAmount: toDecimalString(data.allocatedAmount),
          createdAt: new Date(Date.now() + state.paymentAllocations.length),
        };
        state.paymentAllocations.push(created);
        return hydrateAllocation(created, { include });
      },
    },

    clientDocument: {
      findFirst: async (args: any) => {
        const found = state.clientDocuments.find((d) =>
          matchesDocumentWhere(d, args?.where)
        );
        return found ? hydrateDocument(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.clientDocument.findFirst(args);
        if (!found) throw new Error('ClientDocument not found');
        return found;
      },
      findMany: async (args: any) => {
        let items = state.clientDocuments.filter((d) =>
          matchesDocumentWhere(d, args?.where)
        );
        items = [...items].sort((a, b) => {
          if (args?.orderBy?.some?.((o: any) => o.expiryDate === 'asc')) {
            const aExp = a.expiryDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
            const bExp = b.expiryDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
            if (aExp !== bExp) return aExp - bExp;
          }
          return b.createdAt.getTime() - a.createdAt.getTime();
        });
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced =
          take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((d) => hydrateDocument(d, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.clientDocuments.filter((d) =>
          matchesDocumentWhere(d, where)
        ).length;
      },
      groupBy: async ({ by, where }: { by: string[]; where?: Record<string, any> }) => {
        const rows = state.clientDocuments.filter((d) => matchesDocumentWhere(d, where));
        return runGroupBy(rows, by);
      },
      create: async ({ data, include }: any) => {
        const dup = state.clientDocuments.find(
          (d) => d.storageKey === data.storageKey
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on ClientDocument',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date(Date.now() + state.clientDocuments.length);
        const created: ClientDocumentRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientId: data.clientId,
          documentName: data.documentName,
          category: data.category,
          originalFileName: data.originalFileName,
          storageKey: data.storageKey,
          mimeType: data.mimeType,
          fileSize: data.fileSize,
          financialYear: data.financialYear ?? null,
          issueDate: data.issueDate ?? null,
          expiryDate: data.expiryDate ?? null,
          description: data.description ?? null,
          status: data.status ?? DocumentStatus.ACTIVE,
          uploadedById: data.uploadedById,
          archivedAt: data.archivedAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.clientDocuments.push(created);
        return hydrateDocument(created, { include });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const d of state.clientDocuments) {
          if (matchesDocumentWhere(d, where)) {
            Object.assign(d, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
      aggregate: async ({ where, _sum }: any) => {
        const rows = state.clientDocuments.filter((d) =>
          matchesDocumentWhere(d, where)
        );
        if (_sum?.fileSize) {
          const total = rows.reduce((acc, r) => acc + r.fileSize, 0);
          return { _sum: { fileSize: total } };
        }
        return { _sum: {} };
      },
    },

    clientDocumentRequest: {
      findFirst: async (args: any) => {
        const found = state.clientDocumentRequests.find((r) =>
          matchesDocumentRequestWhere(r, args?.where)
        );
        return found ? hydrateDocumentRequest(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.clientDocumentRequest.findFirst(args);
        if (!found) throw new Error('ClientDocumentRequest not found');
        return found;
      },
      findMany: async (args: any) => {
        let items = state.clientDocumentRequests.filter((r) =>
          matchesDocumentRequestWhere(r, args?.where)
        );
        items = [...items].sort((a, b) => {
          const aDue = a.dueDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
          const bDue = b.dueDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
          if (aDue !== bDue) return aDue - bDue;
          return b.createdAt.getTime() - a.createdAt.getTime();
        });
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced =
          take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((r) => hydrateDocumentRequest(r, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.clientDocumentRequests.filter((r) =>
          matchesDocumentRequestWhere(r, where)
        ).length;
      },
      create: async ({ data, include }: any) => {
        const now = new Date(Date.now() + state.clientDocumentRequests.length);
        const created: ClientDocumentRequestRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientId: data.clientId,
          documentName: data.documentName,
          category: data.category,
          description: data.description ?? null,
          templateType: data.templateType ?? null,
          requestedById: data.requestedById,
          assignedToId: data.assignedToId ?? null,
          dueDate: data.dueDate ?? null,
          status: data.status ?? DocumentRequestStatus.REQUESTED,
          receivedDocumentId: data.receivedDocumentId ?? null,
          completedAt: data.completedAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.clientDocumentRequests.push(created);
        return hydrateDocumentRequest(created, { include });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const r of state.clientDocumentRequests) {
          if (matchesDocumentRequestWhere(r, where)) {
            Object.assign(r, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    reminder: {
      findFirst: async (args: any) => {
        const found = state.reminders.find((r) =>
          matchesReminderWhere(r, args?.where)
        );
        return found ? hydrateReminder(found, args) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.reminder.findFirst(args);
        if (!found) throw new Error('Reminder not found');
        return found;
      },
      findMany: async (args: any) => {
        let items = state.reminders.filter((r) =>
          matchesReminderWhere(r, args?.where)
        );
        items = [...items].sort((a, b) => {
          const dueDiff = a.dueAt.getTime() - b.dueAt.getTime();
          if (dueDiff !== 0) return dueDiff;
          return b.createdAt.getTime() - a.createdAt.getTime();
        });
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced =
          take !== undefined ? items.slice(skip, skip + take) : items.slice(skip);
        return sliced.map((r) => hydrateReminder(r, args));
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        return state.reminders.filter((r) =>
          matchesReminderWhere(r, where)
        ).length;
      },
      groupBy: async ({ by, where }: { by: string[]; where?: Record<string, any> }) => {
        const rows = state.reminders.filter((r) => matchesReminderWhere(r, where));
        return runGroupBy(rows, by);
      },
      create: async ({ data, include }: any) => {
        const now = new Date(Date.now() + state.reminders.length);
        const created: ReminderRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientId: data.clientId ?? null,
          title: data.title,
          description: data.description ?? null,
          followUpNotes: data.followUpNotes ?? null,
          reminderType: data.reminderType ?? ReminderType.GENERAL,
          priority: data.priority ?? ReminderPriority.MEDIUM,
          dueAt: data.dueAt,
          status: data.status ?? ReminderStatus.PENDING,
          assignedToId: data.assignedToId ?? null,
          createdById: data.createdById,
          completedAt: data.completedAt ?? null,
          completedById: data.completedById ?? null,
          gstReturnId: data.gstReturnId ?? null,
          incomeTaxReturnId: data.incomeTaxReturnId ?? null,
          clientServiceId: data.clientServiceId ?? null,
          documentRequestId: data.documentRequestId ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.reminders.push(created);
        return hydrateReminder(created, { include });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const r of state.reminders) {
          if (matchesReminderWhere(r, where)) {
            Object.assign(r, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    workAssignment: {
      findFirst: async (args: any) => {
        const matches = (w: WorkAssignmentRecord, where: Record<string, any> = {}): boolean => {
          if (where.id !== undefined && w.id !== where.id) return false;
          if (where.officeId !== undefined && w.officeId !== where.officeId) return false;
          if (where.assignedToId !== undefined && w.assignedToId !== where.assignedToId) return false;
          if (where.clientId !== undefined && w.clientId !== where.clientId) return false;
          if (where.workType !== undefined && w.workType !== where.workType) return false;
          if (where.gstReturnId !== undefined && w.gstReturnId !== where.gstReturnId) return false;
          if (where.incomeTaxReturnId !== undefined && w.incomeTaxReturnId !== where.incomeTaxReturnId) return false;
          if (where.clientServiceId !== undefined && w.clientServiceId !== where.clientServiceId) return false;
          if (where.documentRequestId !== undefined && w.documentRequestId !== where.documentRequestId) return false;
          if (where.reminderId !== undefined && w.reminderId !== where.reminderId) return false;
          if (where.assignedTo?.role?.code) {
            const u = state.users.find((us) => us.id === w.assignedToId);
            const r = u ? state.roles.find((rl) => rl.id === u.roleId) : null;
            if (r?.code !== where.assignedTo.role.code) return false;
          }
          if (where.status !== undefined) {
            if (typeof where.status === 'object') {
              if (Array.isArray(where.status.in) && !where.status.in.includes(w.status)) return false;
              if (where.status.not !== undefined && w.status === where.status.not) return false;
            } else if (w.status !== where.status) {
              return false;
            }
          }
          if (where.dueDate && typeof where.dueDate === 'object') {
            if (!w.dueDate) return false;
            const ts = w.dueDate.getTime();
            if (where.dueDate.lt !== undefined && !(ts < where.dueDate.lt.getTime())) return false;
          }
          if (Array.isArray(where.OR) && where.OR.length > 0) {
            const c = w.clientId ? state.clients.find((cl) => cl.id === w.clientId) : null;
            const matched = where.OR.some((clause: Record<string, any>) => {
              if (clause.title?.contains) return matchesContains(w.title, clause.title.contains);
              if (clause.client?.name?.contains) return matchesContains(c?.name, clause.client.name.contains);
              if (clause.client?.clientCode?.contains) return matchesContains(c?.clientCode, clause.client.clientCode.contains);
              return false;
            });
            if (!matched) return false;
          }
          return true;
        };
        const hydrate = (w: WorkAssignmentRecord, a?: { select?: any; include?: any }) => {
          if (a?.select) return pickFields(w, a.select);
          const out: Record<string, any> = { ...w };
          if (a?.include?.client) {
            const c = w.clientId ? state.clients.find((cl) => cl.id === w.clientId) ?? null : null;
            out.client = pickFields(c, a.include.client.select);
          }
          if (a?.include?.assignedTo) {
            const u = state.users.find((us) => us.id === w.assignedToId) ?? null;
            if (!u) {
              out.assignedTo = null;
            } else {
              const uOut = pickFields(u, a.include.assignedTo.select) ?? {};
              if (a.include.assignedTo.select?.role) {
                const r = state.roles.find((rl) => rl.id === u.roleId) ?? null;
                uOut.role = pickFields(r, a.include.assignedTo.select.role.select);
              }
              out.assignedTo = uOut;
            }
          }
          if (a?.include?.assignedBy) {
            const u = state.users.find((us) => us.id === w.assignedById) ?? null;
            out.assignedBy = pickFields(u, a.include.assignedBy.select);
          }
          if (a?.include?.completedBy) {
            const u = w.completedById ? state.users.find((us) => us.id === w.completedById) ?? null : null;
            out.completedBy = pickFields(u, a.include.completedBy.select);
          }
          if (a?.include?.gstReturn) {
            const g = w.gstReturnId ? state.gstReturns.find((x) => x.id === w.gstReturnId) ?? null : null;
            out.gstReturn = pickFields(g, a.include.gstReturn.select);
          }
          if (a?.include?.incomeTaxReturn) {
            const i = w.incomeTaxReturnId ? state.incomeTaxReturns.find((x) => x.id === w.incomeTaxReturnId) ?? null : null;
            out.incomeTaxReturn = pickFields(i, a.include.incomeTaxReturn.select);
          }
          if (a?.include?.clientService) {
            const s = w.clientServiceId ? state.clientServices.find((x) => x.id === w.clientServiceId) ?? null : null;
            out.clientService = pickFields(s, a.include.clientService.select);
          }
          if (a?.include?.documentRequest) {
            const dr = w.documentRequestId ? state.clientDocumentRequests.find((x) => x.id === w.documentRequestId) ?? null : null;
            out.documentRequest = pickFields(dr, a.include.documentRequest.select);
          }
          if (a?.include?.reminder) {
            const rem = w.reminderId ? state.reminders.find((x) => x.id === w.reminderId) ?? null : null;
            out.reminder = pickFields(rem, a.include.reminder.select);
          }
          return out;
        };
        const found = state.workAssignments.find((w) => matches(w, args?.where));
        return found ? hydrate(found, args) : null;
      },
      findMany: async (args: any) => {
        const items = state.workAssignments.filter((w) => {
          const where = args?.where ?? {};
          if (where.officeId !== undefined && w.officeId !== where.officeId) return false;
          if (where.assignedToId !== undefined && w.assignedToId !== where.assignedToId) return false;
          if (where.clientId !== undefined && w.clientId !== where.clientId) return false;
          if (where.workType !== undefined && w.workType !== where.workType) return false;
          if (where.status !== undefined) {
            if (typeof where.status === 'object') {
              if (Array.isArray(where.status.in) && !where.status.in.includes(w.status)) return false;
              if (where.status.not !== undefined && w.status === where.status.not) return false;
            } else if (w.status !== where.status) {
              return false;
            }
          }
          if (where.dueDate && typeof where.dueDate === 'object') {
            if (!w.dueDate) return false;
            const ts = w.dueDate.getTime();
            if (where.dueDate.lt !== undefined && !(ts < where.dueDate.lt.getTime())) return false;
          }
          if (Array.isArray(where.OR) && where.OR.length > 0) {
            const c = w.clientId ? state.clients.find((cl) => cl.id === w.clientId) : null;
            const matched = where.OR.some((clause: Record<string, any>) => {
              if (clause.title?.contains) return matchesContains(w.title, clause.title.contains);
              if (clause.client?.name?.contains) return matchesContains(c?.name, clause.client.name.contains);
              if (clause.client?.clientCode?.contains) return matchesContains(c?.clientCode, clause.client.clientCode.contains);
              return false;
            });
            if (!matched) return false;
          }
          return true;
        });
        const sorted = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced = take !== undefined ? sorted.slice(skip, skip + take) : sorted.slice(skip);
        return Promise.all(
          sliced.map((w) =>
            client.workAssignment.findFirst({ ...args, where: { id: w.id } })
          )
        );
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        const list = await client.workAssignment.findMany({ where });
        return list.length;
      },
      create: async ({ data, include }: any) => {
        const now = new Date(Date.now() + state.workAssignments.length);
        const created: WorkAssignmentRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          clientId: data.clientId ?? null,
          workType: data.workType,
          gstReturnId: data.gstReturnId ?? null,
          incomeTaxReturnId: data.incomeTaxReturnId ?? null,
          clientServiceId: data.clientServiceId ?? null,
          documentRequestId: data.documentRequestId ?? null,
          reminderId: data.reminderId ?? null,
          title: data.title,
          assignedToId: data.assignedToId,
          assignedById: data.assignedById,
          status: data.status ?? WorkAssignmentStatus.PENDING,
          dueDate: data.dueDate ?? null,
          notes: data.notes ?? null,
          staffNotes: data.staffNotes ?? null,
          reassignedFromId: data.reassignedFromId ?? null,
          completedAt: data.completedAt ?? null,
          completedById: data.completedById ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.workAssignments.push(created);
        return client.workAssignment.findFirst({ where: { id: created.id }, include });
      },
      update: async ({ where, data, include }: any) => {
        const existing = state.workAssignments.find((w) => w.id === where.id);
        if (!existing) throw new Error('WorkAssignment not found');
        Object.assign(existing, data, { updatedAt: new Date() });
        return client.workAssignment.findFirst({ where: { id: existing.id }, include });
      },
    },

    staffAttendance: {
      findFirst: async (args: any) => {
        const where = args?.where ?? {};
        const found = state.staffAttendances.find((a) => {
          if (where.id !== undefined && a.id !== where.id) return false;
          if (where.officeId !== undefined && a.officeId !== where.officeId) return false;
          if (where.staffUserId !== undefined && a.staffUserId !== where.staffUserId) return false;
          if (where.status !== undefined && a.status !== where.status) return false;
          if (where.attendanceDateKey !== undefined) {
            if (typeof where.attendanceDateKey === 'object') {
              if (where.attendanceDateKey.startsWith && !a.attendanceDateKey.startsWith(where.attendanceDateKey.startsWith)) return false;
              if (where.attendanceDateKey.gte && a.attendanceDateKey < where.attendanceDateKey.gte) return false;
              if (where.attendanceDateKey.lte && a.attendanceDateKey > where.attendanceDateKey.lte) return false;
            } else if (a.attendanceDateKey !== where.attendanceDateKey) {
              return false;
            }
          }
          return true;
        });
        if (!found) return null;
        if (args?.select) return pickFields(found, args.select);
        const out: Record<string, any> = { ...found };
        if (args?.include?.staffUser) {
          const u = state.users.find((us) => us.id === found.staffUserId) ?? null;
          out.staffUser = pickFields(u, args.include.staffUser.select);
        }
        if (args?.include?.markedBy) {
          const u = state.users.find((us) => us.id === found.markedById) ?? null;
          out.markedBy = pickFields(u, args.include.markedBy.select);
        }
        return out;
      },
      findMany: async (args: any) => {
        const where = args?.where ?? {};
        const items = state.staffAttendances.filter((a) => {
          if (where.officeId !== undefined && a.officeId !== where.officeId) return false;
          if (where.staffUserId !== undefined && a.staffUserId !== where.staffUserId) return false;
          if (where.status !== undefined && a.status !== where.status) return false;
          if (where.attendanceDateKey !== undefined) {
            if (typeof where.attendanceDateKey === 'object') {
              if (where.attendanceDateKey.startsWith && !a.attendanceDateKey.startsWith(where.attendanceDateKey.startsWith)) return false;
              if (where.attendanceDateKey.gte && a.attendanceDateKey < where.attendanceDateKey.gte) return false;
              if (where.attendanceDateKey.lte && a.attendanceDateKey > where.attendanceDateKey.lte) return false;
            } else if (a.attendanceDateKey !== where.attendanceDateKey) {
              return false;
            }
          }
          return true;
        });
        const sorted = [...items].sort((a, b) =>
          a.attendanceDateKey < b.attendanceDateKey
            ? 1
            : a.attendanceDateKey > b.attendanceDateKey
              ? -1
              : b.createdAt.getTime() - a.createdAt.getTime()
        );
        const skip = args?.skip ?? 0;
        const take = args?.take;
        const sliced = take !== undefined ? sorted.slice(skip, skip + take) : sorted.slice(skip);
        return sliced.map((found) => {
          const out: Record<string, any> = args?.select ? pickFields(found, args.select) ?? {} : { ...found };
          const spec = args?.select ?? args?.include;
          if (spec?.staffUser) {
            const u = state.users.find((us) => us.id === found.staffUserId) ?? null;
            out.staffUser = pickFields(u, spec.staffUser.select);
          }
          if (spec?.markedBy) {
            const u = state.users.find((us) => us.id === found.markedById) ?? null;
            out.markedBy = pickFields(u, spec.markedBy.select);
          }
          return out;
        });
      },
      count: async ({ where }: { where?: Record<string, any> }) => {
        const list = await client.staffAttendance.findMany({ where });
        return list.length;
      },
      groupBy: async ({ by, where }: { by: string[]; where?: Record<string, any> }) => {
        const rows = await client.staffAttendance.findMany({ where });
        return runGroupBy(rows, by);
      },
      create: async ({ data, include }: any) => {
        const dup = state.staffAttendances.find(
          (a) =>
            a.officeId === data.officeId &&
            a.staffUserId === data.staffUserId &&
            a.attendanceDateKey === data.attendanceDateKey
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on StaffAttendance',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date(Date.now() + state.staffAttendances.length);
        const created: StaffAttendanceRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          staffUserId: data.staffUserId,
          attendanceDateKey: data.attendanceDateKey,
          attendanceDate: data.attendanceDate,
          status: data.status,
          checkInAt: data.checkInAt ?? null,
          checkOutAt: data.checkOutAt ?? null,
          notes: data.notes ?? null,
          markedById: data.markedById,
          createdAt: now,
          updatedAt: now,
        };
        state.staffAttendances.push(created);
        return client.staffAttendance.findFirst({ where: { id: created.id }, include });
      },
      update: async ({ where, data, include }: any) => {
        const existing = state.staffAttendances.find((a) => a.id === where.id);
        if (!existing) throw new Error('StaffAttendance not found');
        Object.assign(existing, data, { updatedAt: new Date() });
        return client.staffAttendance.findFirst({ where: { id: existing.id }, include });
      },
    },

    platformAdmin: {
      findUnique: async ({ where }: any) => {
        const found = state.platformAdmins.find(
          (a) =>
            (where.id !== undefined && a.id === where.id) ||
            (where.email !== undefined && a.email === where.email)
        );
        return found ? { ...found } : null;
      },
      create: async ({ data }: any) => {
        const dup = state.platformAdmins.find((a) => a.email === data.email);
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on PlatformAdmin',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const now = new Date();
        const created: PlatformAdminRecord = {
          id: crypto.randomUUID(),
          fullName: data.fullName,
          email: data.email,
          passwordHash: data.passwordHash,
          isActive: data.isActive ?? true,
          lastLoginAt: data.lastLoginAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.platformAdmins.push(created);
        return { ...created };
      },
      update: async ({ where, data }: any) => {
        const found = state.platformAdmins.find(
          (a) =>
            (where.id !== undefined && a.id === where.id) ||
            (where.email !== undefined && a.email === where.email)
        );
        if (!found) throw new Error('PlatformAdmin not found');
        Object.assign(found, data, { updatedAt: new Date() });
        return { ...found };
      },
    },

    platformRefreshToken: {
      findUnique: async ({ where, include }: any) => {
        const found = state.platformRefreshTokens.find(
          (t) =>
            (where.id !== undefined && t.id === where.id) ||
            (where.tokenHash !== undefined && t.tokenHash === where.tokenHash)
        );
        if (!found) return null;
        const out: Record<string, any> = { ...found };
        if (include?.admin) {
          out.admin = state.platformAdmins.find((a) => a.id === found.adminId) ?? null;
        }
        return out;
      },
      create: async ({ data }: any) => {
        const created: PlatformRefreshTokenRecord = {
          id: crypto.randomUUID(),
          adminId: data.adminId,
          tokenHash: data.tokenHash,
          familyId: data.familyId,
          expiresAt: data.expiresAt,
          revokedAt: data.revokedAt ?? null,
          replacedByTokenId: data.replacedByTokenId ?? null,
          ipAddress: data.ipAddress ?? null,
          userAgent: data.userAgent ?? null,
          createdAt: new Date(),
        };
        state.platformRefreshTokens.push(created);
        return { ...created };
      },
      update: async ({ where, data }: any) => {
        const found = state.platformRefreshTokens.find((t) => t.id === where.id);
        if (!found) throw new Error('PlatformRefreshToken not found');
        Object.assign(found, data);
        return { ...found };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const t of state.platformRefreshTokens) {
          if (where?.adminId !== undefined && t.adminId !== where.adminId) continue;
          if (where?.familyId !== undefined && t.familyId !== where.familyId) continue;
          if (where?.revokedAt === null && t.revokedAt !== null) continue;
          Object.assign(t, data);
          count += 1;
        }
        return { count };
      },
    },

    platformAuditLog: {
      findMany: async (args: any = {}) => {
        let items = state.platformAuditLogs.filter((l) => {
          if (args.where?.action !== undefined && l.action !== args.where.action) {
            return false;
          }
          if (
            args.where?.targetOfficeId !== undefined &&
            l.targetOfficeId !== args.where.targetOfficeId
          ) {
            return false;
          }
          return true;
        });
        items = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const skip = args.skip ?? 0;
        const sliced =
          args.take !== undefined ? items.slice(skip, skip + args.take) : items.slice(skip);
        return sliced.map((l) => {
          const out: Record<string, any> = { ...l };
          if (args.include?.admin) {
            const adm = state.platformAdmins.find((a) => a.id === l.adminId) ?? null;
            out.admin = pickFields(adm, args.include.admin.select);
          }
          return out;
        });
      },
      count: async ({ where }: any = {}) => {
        return state.platformAuditLogs.filter((l) => {
          if (where?.action !== undefined && l.action !== where.action) return false;
          if (
            where?.targetOfficeId !== undefined &&
            l.targetOfficeId !== where.targetOfficeId
          ) {
            return false;
          }
          return true;
        }).length;
      },
      create: async ({ data }: any) => {
        const created: PlatformAuditLogRecord = {
          id: crypto.randomUUID(),
          adminId: data.adminId ?? null,
          action: data.action,
          targetType: data.targetType ?? null,
          targetId: data.targetId ?? null,
          targetOfficeId: data.targetOfficeId ?? null,
          metadata: data.metadata ?? null,
          ipAddress: data.ipAddress ?? null,
          userAgent: data.userAgent ?? null,
          createdAt: new Date(Date.now() + state.platformAuditLogs.length),
        };
        state.platformAuditLogs.push(created);
        return { ...created };
      },
    },

    subscriptionPlan: {
      findUnique: async ({ where }: any) => {
        const found = state.subscriptionPlans.find(
          (p) =>
            (where.id !== undefined && p.id === where.id) ||
            (where.code !== undefined && p.code === where.code)
        );
        return found ? { ...found } : null;
      },
      findUniqueOrThrow: async (args: any) => {
        const found = await client.subscriptionPlan.findUnique(args);
        if (!found) throw new Error('SubscriptionPlan not found');
        return found;
      },
      findFirst: async ({ where }: any = {}) => {
        const found = state.subscriptionPlans.find((p) => {
          if (where?.id !== undefined && p.id !== where.id) return false;
          if (where?.code !== undefined && p.code !== where.code) return false;
          if (where?.isActive !== undefined && p.isActive !== where.isActive) return false;
          if (where?.isDefaultTrial !== undefined && p.isDefaultTrial !== where.isDefaultTrial) {
            return false;
          }
          return true;
        });
        return found ? { ...found } : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.subscriptionPlan.findFirst(args);
        if (!found) throw new Error('SubscriptionPlan not found');
        return found;
      },
      findMany: async (args: any = {}) => {
        let items = state.subscriptionPlans.filter((p) => {
          if (args.where?.isActive !== undefined && p.isActive !== args.where.isActive) {
            return false;
          }
          return true;
        });
        if (args.orderBy?.some?.((ob: any) => ob.sortOrder === 'asc')) {
          items = [...items].sort((a, b) => a.sortOrder - b.sortOrder);
        }
        return items.map((p) => (args.select ? pickFields(p, args.select) : { ...p }));
      },
      upsert: async ({ where, update, create }: any) => {
        const existing = state.subscriptionPlans.find(
          (p) =>
            (where.id !== undefined && p.id === where.id) ||
            (where.code !== undefined && p.code === where.code)
        );
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return { ...existing };
        }
        const now = new Date();
        const created: SubscriptionPlanRecord = {
          id: crypto.randomUUID(),
          code: create.code,
          name: create.name,
          description: create.description ?? null,
          monthlyPriceInr: toDecimalString(create.monthlyPriceInr ?? 0),
          annualPriceInr: toDecimalString(create.annualPriceInr ?? 0),
          trialDays: create.trialDays ?? 14,
          gracePeriodDays: create.gracePeriodDays ?? 7,
          maxClients: create.maxClients ?? 25,
          maxStaff: create.maxStaff ?? 5,
          maxStorageBytes: BigInt(create.maxStorageBytes ?? 524288000),
          allowAdvancedReports: create.allowAdvancedReports ?? false,
          allowCsvExport: create.allowCsvExport ?? false,
          featuresJson: create.featuresJson ?? null,
          isActive: create.isActive ?? true,
          isDefaultTrial: create.isDefaultTrial ?? false,
          sortOrder: create.sortOrder ?? 0,
          createdAt: now,
          updatedAt: now,
        };
        state.subscriptionPlans.push(created);
        return { ...created };
      },
      update: async ({ where, data }: any) => {
        const existing = state.subscriptionPlans.find(
          (p) =>
            (where.id !== undefined && p.id === where.id) ||
            (where.code !== undefined && p.code === where.code)
        );
        if (!existing) throw new Error('SubscriptionPlan not found');
        const nextData = { ...data };
        if (nextData.monthlyPriceInr !== undefined) {
          nextData.monthlyPriceInr = toDecimalString(nextData.monthlyPriceInr);
        }
        if (nextData.annualPriceInr !== undefined) {
          nextData.annualPriceInr = toDecimalString(nextData.annualPriceInr);
        }
        if (nextData.maxStorageBytes !== undefined) {
          nextData.maxStorageBytes = BigInt(nextData.maxStorageBytes);
        }
        Object.assign(existing, nextData, { updatedAt: new Date() });
        return { ...existing };
      },
    },

    officeSubscription: {
      findUnique: async ({ where, include }: any) => {
        const sub = state.officeSubscriptions.find(
          (s) =>
            (where.id !== undefined && s.id === where.id) ||
            (where.officeId !== undefined && s.officeId === where.officeId)
        );
        if (!sub) return null;
        const out: Record<string, any> = { ...sub };
        if (include?.plan) {
          out.plan = state.subscriptionPlans.find((p) => p.id === sub.planId) ?? null;
        }
        if (include?.office) {
          const o = state.offices.find((ofc) => ofc.id === sub.officeId) ?? null;
          out.office =
            typeof include.office === 'object' && include.office.select
              ? pickFields(o, include.office.select)
              : o;
        }
        return out;
      },
      findUniqueOrThrow: async (args: any) => {
        const found = await client.officeSubscription.findUnique(args);
        if (!found) throw new Error('OfficeSubscription not found');
        return found;
      },
      findFirst: async ({ where, include }: any) => {
        const sub = state.officeSubscriptions.find((s) => {
          if (where?.id !== undefined && s.id !== where.id) return false;
          if (where?.officeId !== undefined && s.officeId !== where.officeId) return false;
          return true;
        });
        if (!sub) return null;
        return client.officeSubscription.findUnique({ where: { id: sub.id }, include });
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.officeSubscription.findFirst(args);
        if (!found) throw new Error('OfficeSubscription not found');
        return found;
      },
      create: async ({ data, include }: any) => {
        const now = new Date();
        const created: OfficeSubscriptionRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          planId: data.planId,
          status: data.status ?? SubscriptionStatus.TRIAL,
          billingCycle: data.billingCycle ?? BillingCycle.MONTHLY,
          trialStartsAt: data.trialStartsAt ?? null,
          trialEndsAt: data.trialEndsAt ?? null,
          currentPeriodStart: data.currentPeriodStart,
          currentPeriodEnd: data.currentPeriodEnd,
          graceEndsAt: data.graceEndsAt ?? null,
          cancelledAt: data.cancelledAt ?? null,
          autoRenew: data.autoRenew ?? false,
          renewalCount: data.renewalCount ?? 0,
          lastPaymentAt: data.lastPaymentAt ?? null,
          notes: data.notes ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.officeSubscriptions.push(created);
        return client.officeSubscription.findUnique({ where: { id: created.id }, include });
      },
      update: async ({ where, data, include }: any) => {
        const sub = state.officeSubscriptions.find(
          (s) =>
            (where.id !== undefined && s.id === where.id) ||
            (where.officeId !== undefined && s.officeId === where.officeId)
        );
        if (!sub) throw new Error('OfficeSubscription not found');
        const nextData = { ...data };
        if (nextData.renewalCount && typeof nextData.renewalCount === 'object' && 'increment' in nextData.renewalCount) {
          nextData.renewalCount = sub.renewalCount + nextData.renewalCount.increment;
        }
        Object.assign(sub, nextData, { updatedAt: new Date() });
        return client.officeSubscription.findUnique({ where: { id: sub.id }, include });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const s of state.officeSubscriptions) {
          if (where?.id !== undefined && s.id !== where.id) continue;
          if (where?.officeId !== undefined && s.officeId !== where.officeId) continue;
          Object.assign(s, data, { updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },

    subscriptionHistory: {
      findMany: async (args: any = {}) => {
        let items = state.subscriptionHistories.filter((h) => {
          if (args.where?.officeId !== undefined && h.officeId !== args.where.officeId) {
            return false;
          }
          return true;
        });
        items = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        if (args.take !== undefined) items = items.slice(0, args.take);
        return items.map((h) => ({ ...h }));
      },
      create: async ({ data }: any) => {
        const created: SubscriptionHistoryRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          subscriptionId: data.subscriptionId,
          eventType: data.eventType,
          fromPlanCode: data.fromPlanCode ?? null,
          toPlanCode: data.toPlanCode ?? null,
          fromStatus: data.fromStatus ?? null,
          toStatus: data.toStatus ?? null,
          actorType: data.actorType,
          actorId: data.actorId ?? null,
          reason: data.reason ?? null,
          createdAt: new Date(Date.now() + state.subscriptionHistories.length),
        };
        state.subscriptionHistories.push(created);
        return { ...created };
      },
    },

    subscriptionPayment: {
      findUnique: async ({ where, include }: any) => {
        const found = state.subscriptionPayments.find(
          (p) =>
            (where.id !== undefined && p.id === where.id) ||
            (where.idempotencyKey !== undefined && p.idempotencyKey === where.idempotencyKey)
        );
        if (!found) return null;
        const out: Record<string, any> = { ...found };
        if (include?.plan) {
          const plan = state.subscriptionPlans.find((pl) => pl.id === found.planId) ?? null;
          out.plan =
            typeof include.plan === 'object' && include.plan.select
              ? pickFields(plan, include.plan.select)
              : plan;
        }
        return out;
      },
      findFirst: async ({ where, include }: any) => {
        const found = state.subscriptionPayments.find((p) => {
          if (where?.id !== undefined && p.id !== where.id) return false;
          if (where?.officeId !== undefined && p.officeId !== where.officeId) return false;
          if (where?.provider !== undefined && p.provider !== where.provider) return false;
          if (where?.providerOrderId !== undefined && p.providerOrderId !== where.providerOrderId) {
            return false;
          }
          if (where?.providerPaymentId !== undefined && p.providerPaymentId !== where.providerPaymentId) {
            return false;
          }
          return true;
        });
        if (!found) return null;
        return client.subscriptionPayment.findUnique({ where: { id: found.id }, include });
      },
      findMany: async (args: any = {}) => {
        let items = state.subscriptionPayments.filter((p) => {
          if (args.where?.officeId !== undefined && p.officeId !== args.where.officeId) {
            return false;
          }
          if (args.where?.status !== undefined && p.status !== args.where.status) {
            return false;
          }
          return true;
        });
        items = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        if (args.take !== undefined) items = items.slice(0, args.take);
        return items.map((p) => {
          const out: Record<string, any> = { ...p };
          if (args.include?.plan) {
            const plan = state.subscriptionPlans.find((pl) => pl.id === p.planId) ?? null;
            out.plan =
              typeof args.include.plan === 'object' && args.include.plan.select
                ? pickFields(plan, args.include.plan.select)
                : plan;
          }
          return out;
        });
      },
      create: async ({ data, include }: any) => {
        const now = new Date(Date.now() + state.subscriptionPayments.length);
        const created: SubscriptionPaymentRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          subscriptionId: data.subscriptionId,
          planId: data.planId,
          provider: data.provider ?? BillingProviderCode.DEV_MOCK,
          providerOrderId: data.providerOrderId ?? null,
          providerPaymentId: data.providerPaymentId ?? null,
          idempotencyKey: data.idempotencyKey,
          amount: toDecimalString(data.amount ?? 0),
          currency: data.currency ?? 'INR',
          billingCycle: data.billingCycle ?? BillingCycle.MONTHLY,
          status: data.status ?? SubscriptionPaymentStatus.PENDING,
          paidAt: data.paidAt ?? null,
          refundedAt: data.refundedAt ?? null,
          failureReason: data.failureReason ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.subscriptionPayments.push(created);
        return client.subscriptionPayment.findUnique({ where: { id: created.id }, include });
      },
      update: async ({ where, data, include }: any) => {
        const existing = state.subscriptionPayments.find((p) => p.id === where.id);
        if (!existing) throw new Error('SubscriptionPayment not found');
        Object.assign(existing, data, { updatedAt: new Date() });
        return client.subscriptionPayment.findUnique({ where: { id: existing.id }, include });
      },
    },

    billingWebhookEvent: {
      findFirst: async ({ where }: any) => {
        const found = state.billingWebhookEvents.find((e) => {
          if (where?.provider !== undefined && e.provider !== where.provider) return false;
          if (where?.externalEventId !== undefined && e.externalEventId !== where.externalEventId) {
            return false;
          }
          return true;
        });
        return found ? { ...found } : null;
      },
      create: async ({ data }: any) => {
        const dup = state.billingWebhookEvents.find(
          (e) => e.provider === data.provider && e.externalEventId === data.externalEventId
        );
        if (dup) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on BillingWebhookEvent',
            { code: 'P2002', clientVersion: 'test' }
          );
        }
        const created: BillingWebhookEventRecord = {
          id: crypto.randomUUID(),
          provider: data.provider,
          externalEventId: data.externalEventId,
          eventType: data.eventType,
          payloadHash: data.payloadHash,
          signatureValid: data.signatureValid ?? false,
          processed: data.processed ?? false,
          processedAt: data.processedAt ?? null,
          errorMessage: data.errorMessage ?? null,
          createdAt: new Date(),
        };
        state.billingWebhookEvents.push(created);
        return { ...created };
      },
      update: async ({ where, data }: any) => {
        const existing = state.billingWebhookEvents.find((e) => e.id === where.id);
        if (!existing) throw new Error('BillingWebhookEvent not found');
        Object.assign(existing, data);
        return { ...existing };
      },
    },
  };

  return client;
}
