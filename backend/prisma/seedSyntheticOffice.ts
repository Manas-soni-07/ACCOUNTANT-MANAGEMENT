import 'dotenv/config';
import crypto from 'crypto';
import {
  ClientServiceStatus,
  ClientStatus,
  ClientType,
  DocumentCategory,
  DocumentRequestStatus,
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
  ReminderPriority,
  ReminderStatus,
  ReminderType,
  RoleCode,
  ServiceCategory,
} from '../src/generated/prisma';
import { disconnectDatabase, prisma } from '../src/config/prisma';
import { getChecklistTemplate } from '../src/utils/checklistTemplates';
import { hashPassword } from '../src/utils/password';

const SYNTH_OFFICE_CODE = 'SYNTH-OFFICE-01';
const SYNTH_OFFICE_EMAIL = 'synthetic-office@accountpro-demo.local';
const SYNTH_OWNER_EMAIL = 'synthetic-owner@accountpro-demo.local';
const SYNTH_ACCOUNTANT_EMAIL = 'synthetic-accountant@accountpro-demo.local';

function daysFromToday(offsetDays: number): Date {
  const dt = new Date();
  dt.setUTCHours(10, 0, 0, 0);
  dt.setUTCDate(dt.getUTCDate() + offsetDays);
  return dt;
}

const FICTIONAL_CLIENTS: Array<{
  code: string;
  name: string;
  mobile: string;
  type: ClientType;
  city: string;
  pan: string;
  gstin?: string;
}> = [
  { code: 'SYN-CL-0001', name: 'Aarav Demo Traders', mobile: '9000010001', type: ClientType.BUSINESS, city: 'Jaipur', pan: 'ZZZZZ1001A', gstin: '08ZZZZZ1001A1Z5' },
  { code: 'SYN-CL-0002', name: 'Kavita Sample Textiles', mobile: '9000010002', type: ClientType.BUSINESS, city: 'Surat', pan: 'ZZZZZ1002B', gstin: '24ZZZZZ1002B1Z4' },
  { code: 'SYN-CL-0003', name: 'Rohan Mock Electronics', mobile: '9000010003', type: ClientType.BUSINESS, city: 'Pune', pan: 'ZZZZZ1003C', gstin: '27ZZZZZ1003C1Z3' },
  { code: 'SYN-CL-0004', name: 'Meera Dummy Foods', mobile: '9000010004', type: ClientType.BUSINESS, city: 'Indore', pan: 'ZZZZZ1004D', gstin: '23ZZZZZ1004D1Z2' },
  { code: 'SYN-CL-0005', name: 'Vikram Test Hardware', mobile: '9000010005', type: ClientType.BUSINESS, city: 'Ahmedabad', pan: 'ZZZZZ1005E', gstin: '24ZZZZZ1005E1Z1' },
  { code: 'SYN-CL-0006', name: 'Neha Demo Pharmacy', mobile: '9000010006', type: ClientType.BUSINESS, city: 'Lucknow', pan: 'ZZZZZ1006F', gstin: '09ZZZZZ1006F1Z9' },
  { code: 'SYN-CL-0007', name: 'Sandeep Mock Logistics', mobile: '9000010007', type: ClientType.BUSINESS, city: 'Nagpur', pan: 'ZZZZZ1007G', gstin: '27ZZZZZ1007G1Z8' },
  { code: 'SYN-CL-0008', name: 'Priya Sample Interiors', mobile: '9000010008', type: ClientType.BUSINESS, city: 'Bengaluru', pan: 'ZZZZZ1008H', gstin: '29ZZZZZ1008H1Z7' },
  { code: 'SYN-CL-0009', name: 'Deepak Test Motors', mobile: '9000010009', type: ClientType.BUSINESS, city: 'Bhopal', pan: 'ZZZZZ1009J', gstin: '23ZZZZZ1009J1Z6' },
  { code: 'SYN-CL-0010', name: 'Ananya Demo Jewellery', mobile: '9000010010', type: ClientType.BUSINESS, city: 'Mumbai', pan: 'ZZZZZ1010K', gstin: '27ZZZZZ1010K1Z5' },
  { code: 'SYN-CL-0011', name: 'Arjun Fictional Salaried', mobile: '9000010011', type: ClientType.INDIVIDUAL, city: 'Delhi', pan: 'ZZZZZ1011L' },
  { code: 'SYN-CL-0012', name: 'Pooja Fictional Consultant', mobile: '9000010012', type: ClientType.INDIVIDUAL, city: 'Noida', pan: 'ZZZZZ1012M' },
  { code: 'SYN-CL-0013', name: 'Manish Mock Architect', mobile: '9000010013', type: ClientType.INDIVIDUAL, city: 'Kota', pan: 'ZZZZZ1013N' },
  { code: 'SYN-CL-0014', name: 'Sneha Demo Doctor', mobile: '9000010014', type: ClientType.INDIVIDUAL, city: 'Udaipur', pan: 'ZZZZZ1014P' },
  { code: 'SYN-CL-0015', name: 'Karan Test Engineer', mobile: '9000010015', type: ClientType.INDIVIDUAL, city: 'Jodhpur', pan: 'ZZZZZ1015Q' },
];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run synthetic dummy data seed when NODE_ENV=production.');
  }
  if (!process.argv.includes('--confirm-synthetic')) {
    throw new Error(
      'Safety check: pass --confirm-synthetic to seed the dedicated synthetic office (SYNTH-OFFICE-01). No changes made.'
    );
  }

  const [ownerRole, accountantRole] = await Promise.all([
    prisma.role.upsert({
      where: { code: RoleCode.OWNER },
      update: {},
      create: {
        code: RoleCode.OWNER,
        name: 'Owner',
        description: 'Full office administration and user management',
      },
    }),
    prisma.role.upsert({
      where: { code: RoleCode.ACCOUNTANT },
      update: {},
      create: {
        code: RoleCode.ACCOUNTANT,
        name: 'Accountant',
        description: 'Authenticated office access without user or office administration',
      },
    }),
  ]);

  // Dedicated synthetic office — NEVER touches any real office record
  const office = await prisma.office.upsert({
    where: { code: SYNTH_OFFICE_CODE },
    update: {},
    create: {
      name: 'AccountPro Synthetic Demo Office',
      code: SYNTH_OFFICE_CODE,
      email: SYNTH_OFFICE_EMAIL,
      phone: '9000000000',
      address: 'Synthetic Test Park (Non-Production Only)',
      isActive: true,
    },
  });

  if (office.code !== SYNTH_OFFICE_CODE) {
    throw new Error('Safety abort: resolved office is not SYNTH-OFFICE-01.');
  }

  // Generate random password only if env var not provided (never printed)
  const rawSeedPassword =
    process.env.SYNTHETIC_OFFICE_PASSWORD ||
    `Synth!${crypto.randomBytes(12).toString('hex')}`;
  const passwordHash = await hashPassword(rawSeedPassword);

  const owner = await prisma.user.upsert({
    where: { email: SYNTH_OWNER_EMAIL },
    update: {},
    create: {
      officeId: office.id,
      roleId: ownerRole.id,
      fullName: 'Synthetic Demo Owner',
      email: SYNTH_OWNER_EMAIL,
      passwordHash,
      isActive: true,
    },
  });

  await prisma.user.upsert({
    where: { email: SYNTH_ACCOUNTANT_EMAIL },
    update: {},
    create: {
      officeId: office.id,
      roleId: accountantRole.id,
      fullName: 'Synthetic Demo Accountant',
      email: SYNTH_ACCOUNTANT_EMAIL,
      passwordHash,
      isActive: true,
    },
  });

  // 1. 15 fictional clients
  const clientByCode = new Map<string, { id: string; name: string; clientCode: string }>();
  for (const c of FICTIONAL_CLIENTS) {
    const row = await prisma.client.upsert({
      where: {
        officeId_clientCode: {
          officeId: office.id,
          clientCode: c.code,
        },
      },
      update: {},
      create: {
        officeId: office.id,
        clientCode: c.code,
        name: c.name,
        mobile: c.mobile,
        clientType: c.type,
        city: c.city,
        panNumber: c.pan,
        gstin: c.gstin ?? null,
        status: ClientStatus.ACTIVE,
        notes: 'Fictional synthetic record for testing only.',
        createdById: owner.id,
      },
      select: { id: true, name: true, clientCode: true },
    });
    clientByCode.set(c.code, row);
  }

  // 2. 10 GST registrations + 10 GST return work records
  const gstStatuses: Array<{
    status: GSTFilingStatus;
    dueOffset: number;
    period: string;
    type: GSTReturnType;
  }> = [
    { status: GSTFilingStatus.FILED, dueOffset: -20, period: 'OCT', type: GSTReturnType.GSTR1 },
    { status: GSTFilingStatus.FILED, dueOffset: -12, period: 'OCT', type: GSTReturnType.GSTR3B },
    { status: GSTFilingStatus.NOT_STARTED, dueOffset: -5, period: 'NOV', type: GSTReturnType.GSTR1 },
    { status: GSTFilingStatus.IN_PROGRESS, dueOffset: -2, period: 'NOV', type: GSTReturnType.GSTR3B },
    { status: GSTFilingStatus.READY_TO_FILE, dueOffset: 1, period: 'NOV', type: GSTReturnType.GSTR1 },
    { status: GSTFilingStatus.NOT_STARTED, dueOffset: 4, period: 'NOV', type: GSTReturnType.GSTR3B },
    { status: GSTFilingStatus.IN_PROGRESS, dueOffset: 8, period: 'DEC', type: GSTReturnType.GSTR1 },
    { status: GSTFilingStatus.NOT_STARTED, dueOffset: 12, period: 'Q3', type: GSTReturnType.CMP08 },
    { status: GSTFilingStatus.READY_TO_FILE, dueOffset: 6, period: 'DEC', type: GSTReturnType.GSTR3B },
    { status: GSTFilingStatus.FILED, dueOffset: -30, period: 'SEP', type: GSTReturnType.GSTR1 },
  ];

  for (let i = 0; i < 10; i += 1) {
    const cDef = FICTIONAL_CLIENTS[i]!;
    const client = clientByCode.get(cDef.code)!;
    const gstin = cDef.gstin!;

    const reg = await prisma.gSTRegistration.upsert({
      where: {
        officeId_gstin: {
          officeId: office.id,
          gstin,
        },
      },
      update: {},
      create: {
        officeId: office.id,
        clientId: client.id,
        gstin,
        legalName: cDef.name,
        registrationType: GSTRegistrationType.REGULAR,
        status: GSTRegistrationStatus.ACTIVE,
        createdById: owner.id,
      },
    });

    const spec = gstStatuses[i]!;
    const isFiled = spec.status === GSTFilingStatus.FILED;
    await prisma.gSTReturn.upsert({
      where: {
        officeId_gstRegistrationId_returnType_financialYear_taxPeriod: {
          officeId: office.id,
          gstRegistrationId: reg.id,
          returnType: spec.type,
          financialYear: '2026-27',
          taxPeriod: spec.period,
        },
      },
      update: {},
      create: {
        officeId: office.id,
        clientId: client.id,
        gstRegistrationId: reg.id,
        returnType: spec.type,
        filingFrequency:
          spec.period === 'Q3' ? GSTFilingFrequency.QUARTERLY : GSTFilingFrequency.MONTHLY,
        financialYear: '2026-27',
        taxPeriod: spec.period,
        dueDate: daysFromToday(spec.dueOffset),
        filingStatus: spec.status,
        filingDate: isFiled ? daysFromToday(spec.dueOffset - 1) : null,
        arn: isFiled ? `AA08112600000${i}` : null,
        notes: 'Synthetic GST test record',
        createdById: owner.id,
      },
    });
  }

  // 3. 8 ITR records
  const itrSpecs: Array<{
    clientCode: string;
    type: ITRReturnType;
    status: ITRFilingStatus;
    dueOffset: number;
  }> = [
    { clientCode: 'SYN-CL-0011', type: ITRReturnType.ITR1, status: ITRFilingStatus.FILED, dueOffset: -18 },
    { clientCode: 'SYN-CL-0012', type: ITRReturnType.ITR4, status: ITRFilingStatus.IN_PROGRESS, dueOffset: 3 },
    { clientCode: 'SYN-CL-0013', type: ITRReturnType.ITR3, status: ITRFilingStatus.INFORMATION_PENDING, dueOffset: -4 },
    { clientCode: 'SYN-CL-0014', type: ITRReturnType.ITR2, status: ITRFilingStatus.READY_TO_FILE, dueOffset: 5 },
    { clientCode: 'SYN-CL-0015', type: ITRReturnType.ITR1, status: ITRFilingStatus.NOT_STARTED, dueOffset: 10 },
    { clientCode: 'SYN-CL-0001', type: ITRReturnType.ITR3, status: ITRFilingStatus.INFORMATION_PENDING, dueOffset: -1 },
    { clientCode: 'SYN-CL-0002', type: ITRReturnType.ITR3, status: ITRFilingStatus.FILED, dueOffset: -25 },
    { clientCode: 'SYN-CL-0003', type: ITRReturnType.ITR4, status: ITRFilingStatus.NOT_STARTED, dueOffset: 9 },
  ];

  for (let i = 0; i < itrSpecs.length; i += 1) {
    const spec = itrSpecs[i]!;
    const client = clientByCode.get(spec.clientCode)!;
    const isFiled = spec.status === ITRFilingStatus.FILED;
    await prisma.incomeTaxReturn.upsert({
      where: {
        officeId_clientId_assessmentYear_filingNature_revisionNumber: {
          officeId: office.id,
          clientId: client.id,
          assessmentYear: '2026-27',
          filingNature: ITRFilingNature.ORIGINAL,
          revisionNumber: 0,
        },
      },
      update: {},
      create: {
        officeId: office.id,
        clientId: client.id,
        returnType: spec.type,
        financialYear: '2025-26',
        assessmentYear: '2026-27',
        filingNature: ITRFilingNature.ORIGINAL,
        revisionNumber: 0,
        filingStatus: spec.status,
        dueDate: daysFromToday(spec.dueOffset),
        filingDate: isFiled ? daysFromToday(spec.dueOffset - 2) : null,
        acknowledgementNumber: isFiled ? `99001122334455${i}` : null,
        eVerificationStatus: isFiled
          ? ITREVerificationStatus.VERIFIED
          : ITREVerificationStatus.NOT_STARTED,
        eVerificationDate: isFiled ? daysFromToday(spec.dueOffset - 1) : null,
        notes: 'Synthetic ITR test record',
        createdById: owner.id,
      },
    });
  }

  // 4. 5 Other Service records with agreed fees
  const serviceSpecs = [
    { ref: 'SYN-SRV-0001', clientCode: 'SYN-CL-0004', category: ServiceCategory.TDS, name: 'TDS Quarterly Return (26Q)', status: ClientServiceStatus.IN_PROGRESS, fee: '6000.00', dueOffset: 2 },
    { ref: 'SYN-SRV-0002', clientCode: 'SYN-CL-0005', category: ServiceCategory.PAN, name: 'New PAN Application', status: ClientServiceStatus.COMPLETED, fee: '1500.00', dueOffset: -10 },
    { ref: 'SYN-SRV-0003', clientCode: 'SYN-CL-0006', category: ServiceCategory.TAN, name: 'TAN Registration', status: ClientServiceStatus.INFORMATION_PENDING, fee: '2500.00', dueOffset: -3 },
    { ref: 'SYN-SRV-0004', clientCode: 'SYN-CL-0007', category: ServiceCategory.BUSINESS_REGISTRATION, name: 'Firm Registration Consultancy', status: ClientServiceStatus.NOT_STARTED, fee: '12000.00', dueOffset: 11 },
    { ref: 'SYN-SRV-0005', clientCode: 'SYN-CL-0008', category: ServiceCategory.MSME_UDYAM, name: 'MSME Udyam Registration', status: ClientServiceStatus.COMPLETED, fee: '2000.00', dueOffset: -7 },
  ];

  const createdServices: Array<{ id: string; clientId: string }> = [];
  for (const s of serviceSpecs) {
    const svcCatalog = await prisma.officeService.upsert({
      where: {
        officeId_category_serviceName: {
          officeId: office.id,
          category: s.category,
          serviceName: s.name,
        },
      },
      update: {},
      create: {
        officeId: office.id,
        category: s.category,
        serviceName: s.name,
        isSystemDefault: false,
        isActive: true,
      },
    });

    const client = clientByCode.get(s.clientCode)!;
    const svc = await prisma.clientService.upsert({
      where: {
        officeId_serviceReference: {
          officeId: office.id,
          serviceReference: s.ref,
        },
      },
      update: {},
      create: {
        officeId: office.id,
        clientId: client.id,
        officeServiceId: svcCatalog.id,
        serviceNameSnapshot: s.name,
        serviceReference: s.ref,
        financialYear: '2026-27',
        filingStatus: s.status,
        receivedDate: daysFromToday(-15),
        dueDate: daysFromToday(s.dueOffset),
        completionDate:
          s.status === ClientServiceStatus.COMPLETED ? daysFromToday(-5) : null,
        agreedFeeAmount: s.fee,
        notes: 'Synthetic office service record',
        createdById: owner.id,
      },
      select: { id: true, clientId: true },
    });
    createdServices.push(svc);
  }

  // 5. 10 realistic payments & allocations (leaving realistic pending fees & advances)
  const paymentSpecs = [
    { rcpt: 'SYN-RCPT-2026-0001', clientCode: 'SYN-CL-0004', amount: '2500.00', method: PaymentMethod.UPI, offset: -12, svcIdx: 0, alloc: '2500.00' },
    { rcpt: 'SYN-RCPT-2026-0002', clientCode: 'SYN-CL-0004', amount: '1500.00', method: PaymentMethod.CASH, offset: -6, svcIdx: 0, alloc: '1500.00' },
    { rcpt: 'SYN-RCPT-2026-0003', clientCode: 'SYN-CL-0005', amount: '1500.00', method: PaymentMethod.UPI, offset: -9, svcIdx: 1, alloc: '1500.00' },
    { rcpt: 'SYN-RCPT-2026-0004', clientCode: 'SYN-CL-0006', amount: '1000.00', method: PaymentMethod.BANK_TRANSFER, offset: -8, svcIdx: 2, alloc: '1000.00' },
    { rcpt: 'SYN-RCPT-2026-0005', clientCode: 'SYN-CL-0007', amount: '5000.00', method: PaymentMethod.CHEQUE, offset: -5, svcIdx: 3, alloc: '4000.00' },
    { rcpt: 'SYN-RCPT-2026-0006', clientCode: 'SYN-CL-0008', amount: '2000.00', method: PaymentMethod.UPI, offset: -7, svcIdx: 4, alloc: '2000.00' },
    { rcpt: 'SYN-RCPT-2026-0007', clientCode: 'SYN-CL-0001', amount: '3500.00', method: PaymentMethod.BANK_TRANSFER, offset: -4, svcIdx: null, alloc: null },
    { rcpt: 'SYN-RCPT-2026-0008', clientCode: 'SYN-CL-0002', amount: '2200.00', method: PaymentMethod.CASH, offset: -3, svcIdx: null, alloc: null },
    { rcpt: 'SYN-RCPT-2026-0009', clientCode: 'SYN-CL-0009', amount: '4000.00', method: PaymentMethod.UPI, offset: -2, svcIdx: null, alloc: null },
    { rcpt: 'SYN-RCPT-2026-0010', clientCode: 'SYN-CL-0010', amount: '1800.00', method: PaymentMethod.OTHER, offset: -1, svcIdx: null, alloc: null },
  ];

  for (const p of paymentSpecs) {
    const client = clientByCode.get(p.clientCode)!;
    const payment = await prisma.clientPayment.upsert({
      where: {
        officeId_receiptNumber: {
          officeId: office.id,
          receiptNumber: p.rcpt,
        },
      },
      update: {},
      create: {
        officeId: office.id,
        clientId: client.id,
        receiptNumber: p.rcpt,
        amount: p.amount,
        paymentMethod: p.method,
        receivedAt: daysFromToday(p.offset),
        status: PaymentStatus.ACTIVE,
        notes: 'Synthetic payment record',
        receivedById: owner.id,
      },
    });

    if (p.svcIdx !== null && p.alloc) {
      const targetSvc = createdServices[p.svcIdx]!;
      await prisma.paymentAllocation.upsert({
        where: {
          paymentId_clientServiceId: {
            paymentId: payment.id,
            clientServiceId: targetSvc.id,
          },
        },
        update: {},
        create: {
          officeId: office.id,
          paymentId: payment.id,
          clientServiceId: targetSvc.id,
          allocatedAmount: p.alloc,
        },
      });
    }
  }

  // 6. Reminders: today's tasks, upcoming deadlines, overdue follow-ups
  const reminderSpecs = [
    { title: '[SYNTH] Collect sales register from Aarav Demo', clientCode: 'SYN-CL-0001', type: ReminderType.DOCUMENT_PENDING, priority: ReminderPriority.HIGH, offset: 0, status: ReminderStatus.PENDING },
    { title: '[SYNTH] Call Kavita Sample for ITR approval', clientCode: 'SYN-CL-0002', type: ReminderType.CLIENT_FOLLOW_UP, priority: ReminderPriority.URGENT, offset: 0, status: ReminderStatus.PENDING },
    { title: '[SYNTH] Follow up overdue GST NOV filing', clientCode: 'SYN-CL-0003', type: ReminderType.GST_DEADLINE, priority: ReminderPriority.URGENT, offset: -3, status: ReminderStatus.PENDING },
    { title: '[SYNTH] Pending TAN balance reminder', clientCode: 'SYN-CL-0006', type: ReminderType.PAYMENT_FOLLOW_UP, priority: ReminderPriority.MEDIUM, offset: 2, status: ReminderStatus.PENDING },
    { title: '[SYNTH] Upcoming ITR-2 review', clientCode: 'SYN-CL-0014', type: ReminderType.ITR_DEADLINE, priority: ReminderPriority.HIGH, offset: 5, status: ReminderStatus.PENDING },
    { title: '[SYNTH] Completed PAN acknowledgement check', clientCode: 'SYN-CL-0005', type: ReminderType.SERVICE_DEADLINE, priority: ReminderPriority.LOW, offset: -8, status: ReminderStatus.COMPLETED },
  ];

  for (const r of reminderSpecs) {
    const client = clientByCode.get(r.clientCode)!;
    const exists = await prisma.reminder.findFirst({
      where: { officeId: office.id, title: r.title },
      select: { id: true },
    });
    if (!exists) {
      await prisma.reminder.create({
        data: {
          officeId: office.id,
          clientId: client.id,
          title: r.title,
          reminderType: r.type,
          priority: r.priority,
          dueAt: daysFromToday(r.offset),
          status: r.status,
          completedAt: r.status === ReminderStatus.COMPLETED ? daysFromToday(-7) : null,
          completedById: r.status === ReminderStatus.COMPLETED ? owner.id : null,
          createdById: owner.id,
        },
      });
    }
  }

  // 7. Mixed Document Checklist statuses (no file uploads, no ID numbers)
  const checklistSeeds = [
    { clientCode: 'SYN-CL-0001', template: 'GST' as const },
    { clientCode: 'SYN-CL-0004', template: 'TDS' as const },
    { clientCode: 'SYN-CL-0005', template: 'PAN' as const },
    { clientCode: 'SYN-CL-0011', template: 'INDIVIDUAL_ITR' as const },
    { clientCode: 'SYN-CL-0012', template: 'BUSINESS_ITR' as const },
  ];

  for (const seed of checklistSeeds) {
    const client = clientByCode.get(seed.clientCode)!;
    const tpl = getChecklistTemplate(seed.template);
    const existingItems = await prisma.clientDocumentRequest.findMany({
      where: { officeId: office.id, clientId: client.id },
      select: { documentName: true },
    });
    const existingNames = new Set(existingItems.map((x) => x.documentName.toLowerCase()));

    for (let idx = 0; idx < tpl.items.length; idx += 1) {
      const item = tpl.items[idx]!;
      if (existingNames.has(item.documentName.toLowerCase())) continue;

      const status =
        idx % 4 === 0
          ? DocumentRequestStatus.RECEIVED
          : idx % 4 === 3
            ? DocumentRequestStatus.NOT_APPLICABLE
            : DocumentRequestStatus.REQUESTED;

      await prisma.clientDocumentRequest.create({
        data: {
          officeId: office.id,
          clientId: client.id,
          documentName: item.documentName,
          category: item.category as DocumentCategory,
          templateType: tpl.type,
          status,
          description:
            status === DocumentRequestStatus.REQUESTED
              ? 'Synthetic checklist item pending from client'
              : null,
          dueDate:
            status === DocumentRequestStatus.REQUESTED
              ? daysFromToday(idx % 2 === 0 ? -2 : 5)
              : null,
          completedAt:
            status === DocumentRequestStatus.RECEIVED ? daysFromToday(-1) : null,
          requestedById: owner.id,
        },
      });
    }
  }

  console.log(
    `Synthetic office seeded cleanly: ${SYNTH_OFFICE_CODE} (15 clients, 10 GST, 8 ITR, 5 services, 10 payments, 6 reminders, 5 client checklists). Real offices untouched.`
  );
}

main()
  .catch((err) => {
    console.error('Synthetic seed aborted:', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await disconnectDatabase();
  });
