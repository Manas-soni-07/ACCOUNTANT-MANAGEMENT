import 'dotenv/config';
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
  ServiceQuarter,
} from '../src/generated/prisma';
import { disconnectDatabase, prisma } from '../src/config/prisma';
import { getChecklistTemplate } from '../src/utils/checklistTemplates';

const TARGET_OFFICE_CODE = 'SONIAN-FDCC';
const EXPECTED_REAL_CLIENT_CODE = 'CL-0001';

function daysFromToday(offsetDays: number): Date {
  const dt = new Date();
  dt.setUTCHours(10, 0, 0, 0);
  dt.setUTCDate(dt.getUTCDate() + offsetDays);
  return dt;
}

const DEMO_CLIENTS: Array<{
  code: string;
  name: string;
  mobile: string;
  type: ClientType;
  city: string;
  state: string;
  pan: string;
  gstin?: string;
}> = [
  { code: 'DEMO-CL-0001', name: 'DEMO Aarav Traders', mobile: '9100010001', type: ClientType.BUSINESS, city: 'Jaipur', state: 'Rajasthan', pan: 'DDDDD1001A', gstin: '08DDDDD1001A1Z5' },
  { code: 'DEMO-CL-0002', name: 'DEMO Kavita Textiles', mobile: '9100010002', type: ClientType.BUSINESS, city: 'Surat', state: 'Gujarat', pan: 'DDDDD1002B', gstin: '24DDDDD1002B1Z4' },
  { code: 'DEMO-CL-0003', name: 'DEMO Rohan Electronics', mobile: '9100010003', type: ClientType.BUSINESS, city: 'Pune', state: 'Maharashtra', pan: 'DDDDD1003C', gstin: '27DDDDD1003C1Z3' },
  { code: 'DEMO-CL-0004', name: 'DEMO Meera Foods', mobile: '9100010004', type: ClientType.BUSINESS, city: 'Indore', state: 'Madhya Pradesh', pan: 'DDDDD1004D', gstin: '23DDDDD1004D1Z2' },
  { code: 'DEMO-CL-0005', name: 'DEMO Vikram Hardware', mobile: '9100010005', type: ClientType.BUSINESS, city: 'Ahmedabad', state: 'Gujarat', pan: 'DDDDD1005E', gstin: '24DDDDD1005E1Z1' },
  { code: 'DEMO-CL-0006', name: 'DEMO Neha Pharmacy', mobile: '9100010006', type: ClientType.BUSINESS, city: 'Lucknow', state: 'Uttar Pradesh', pan: 'DDDDD1006F', gstin: '09DDDDD1006F1Z9' },
  { code: 'DEMO-CL-0007', name: 'DEMO Sandeep Logistics', mobile: '9100010007', type: ClientType.BUSINESS, city: 'Nagpur', state: 'Maharashtra', pan: 'DDDDD1007G', gstin: '27DDDDD1007G1Z8' },
  { code: 'DEMO-CL-0008', name: 'DEMO Priya Interiors', mobile: '9100010008', type: ClientType.BUSINESS, city: 'Bengaluru', state: 'Karnataka', pan: 'DDDDD1008H', gstin: '29DDDDD1008H1Z7' },
  { code: 'DEMO-CL-0009', name: 'DEMO Deepak Motors', mobile: '9100010009', type: ClientType.BUSINESS, city: 'Bhopal', state: 'Madhya Pradesh', pan: 'DDDDD1009J', gstin: '23DDDDD1009J1Z6' },
  { code: 'DEMO-CL-0010', name: 'DEMO Ananya Jewellery', mobile: '9100010010', type: ClientType.BUSINESS, city: 'Mumbai', state: 'Maharashtra', pan: 'DDDDD1010K', gstin: '27DDDDD1010K1Z5' },
  { code: 'DEMO-CL-0011', name: 'DEMO Arjun Salaried', mobile: '9100010011', type: ClientType.INDIVIDUAL, city: 'Delhi', state: 'Delhi', pan: 'DDDDD1011L' },
  { code: 'DEMO-CL-0012', name: 'DEMO Pooja Consultant', mobile: '9100010012', type: ClientType.INDIVIDUAL, city: 'Noida', state: 'Uttar Pradesh', pan: 'DDDDD1012M' },
  { code: 'DEMO-CL-0013', name: 'DEMO Manish Architect', mobile: '9100010013', type: ClientType.INDIVIDUAL, city: 'Kota', state: 'Rajasthan', pan: 'DDDDD1013N' },
  { code: 'DEMO-CL-0014', name: 'DEMO Sneha Doctor', mobile: '9100010014', type: ClientType.INDIVIDUAL, city: 'Udaipur', state: 'Rajasthan', pan: 'DDDDD1014P' },
  { code: 'DEMO-CL-0015', name: 'DEMO Karan Engineer', mobile: '9100010015', type: ClientType.INDIVIDUAL, city: 'Jodhpur', state: 'Rajasthan', pan: 'DDDDD1015Q' },
];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run DEMO data seed when NODE_ENV=production.');
  }
  if (!process.argv.includes('--confirm-sonian-demo')) {
    throw new Error(
      'Safety check: pass --confirm-sonian-demo to insert DEMO-prefixed records into SONIAN-FDCC. No changes made.'
    );
  }

  // Strictly locate existing SONIAN-FDCC office & OWNER — never create any office or user
  const office = await prisma.office.findUnique({
    where: { code: TARGET_OFFICE_CODE },
    select: { id: true, code: true, name: true, isActive: true },
  });
  if (!office || office.code !== TARGET_OFFICE_CODE || !office.isActive) {
    throw new Error(`Safety abort: active office ${TARGET_OFFICE_CODE} not found.`);
  }

  const owner = await prisma.user.findFirst({
    where: {
      officeId: office.id,
      isActive: true,
      role: { code: RoleCode.OWNER },
    },
    select: { id: true, email: true, fullName: true },
  });
  if (!owner) {
    throw new Error(`Safety abort: active OWNER user for ${TARGET_OFFICE_CODE} not found.`);
  }

  // Snapshot existing real client so we can assert it remains untouched
  const realClientBefore = await prisma.client.findUnique({
    where: {
      officeId_clientCode: {
        officeId: office.id,
        clientCode: EXPECTED_REAL_CLIENT_CODE,
      },
    },
    select: { id: true, name: true, status: true, updatedAt: true },
  });

  // 1. 15 fictional clients prefixed with DEMO
  const clientByCode = new Map<string, { id: string; name: string; clientCode: string }>();
  for (const c of DEMO_CLIENTS) {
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
        state: c.state,
        panNumber: c.pan,
        gstin: c.gstin ?? null,
        status: ClientStatus.ACTIVE,
        notes: '[DEMO] Fictional client record for local testing only.',
        createdById: owner.id,
      },
      select: { id: true, name: true, clientCode: true },
    });
    clientByCode.set(c.code, row);
  }

  // 2. 10 GST registrations + 10 GST return work records
  const gstSpecs: Array<{
    status: GSTFilingStatus;
    dueOffset: number;
    period: string;
    type: GSTReturnType;
    frequency: GSTFilingFrequency;
  }> = [
    { status: GSTFilingStatus.FILED, dueOffset: -20, period: 'OCT', type: GSTReturnType.GSTR1, frequency: GSTFilingFrequency.MONTHLY },
    { status: GSTFilingStatus.FILED, dueOffset: -12, period: 'OCT', type: GSTReturnType.GSTR3B, frequency: GSTFilingFrequency.MONTHLY },
    { status: GSTFilingStatus.NOT_STARTED, dueOffset: -5, period: 'NOV', type: GSTReturnType.GSTR1, frequency: GSTFilingFrequency.MONTHLY },
    { status: GSTFilingStatus.IN_PROGRESS, dueOffset: -2, period: 'NOV', type: GSTReturnType.GSTR3B, frequency: GSTFilingFrequency.MONTHLY },
    { status: GSTFilingStatus.READY_TO_FILE, dueOffset: 1, period: 'NOV', type: GSTReturnType.GSTR1, frequency: GSTFilingFrequency.MONTHLY },
    { status: GSTFilingStatus.NOT_STARTED, dueOffset: 4, period: 'NOV', type: GSTReturnType.GSTR3B, frequency: GSTFilingFrequency.MONTHLY },
    { status: GSTFilingStatus.IN_PROGRESS, dueOffset: 8, period: 'DEC', type: GSTReturnType.GSTR1, frequency: GSTFilingFrequency.MONTHLY },
    { status: GSTFilingStatus.NOT_STARTED, dueOffset: 12, period: 'Q3', type: GSTReturnType.CMP08, frequency: GSTFilingFrequency.QUARTERLY },
    { status: GSTFilingStatus.READY_TO_FILE, dueOffset: 6, period: 'DEC', type: GSTReturnType.GSTR3B, frequency: GSTFilingFrequency.MONTHLY },
    { status: GSTFilingStatus.FILED, dueOffset: -30, period: 'SEP', type: GSTReturnType.GSTR1, frequency: GSTFilingFrequency.MONTHLY },
  ];

  for (let i = 0; i < 10; i += 1) {
    const cDef = DEMO_CLIENTS[i]!;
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
        registrationType:
          gstSpecs[i]!.type === GSTReturnType.CMP08
            ? GSTRegistrationType.COMPOSITION
            : GSTRegistrationType.REGULAR,
        status: GSTRegistrationStatus.ACTIVE,
        createdById: owner.id,
      },
    });

    const spec = gstSpecs[i]!;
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
        filingFrequency: spec.frequency,
        financialYear: '2026-27',
        taxPeriod: spec.period,
        dueDate: daysFromToday(spec.dueOffset),
        filingStatus: spec.status,
        filingDate: isFiled ? daysFromToday(spec.dueOffset - 1) : null,
        arn: isFiled ? `AA08DEMO260000${i}` : null,
        assignedToId: owner.id,
        notes: '[DEMO] Fictional GST return record.',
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
    { clientCode: 'DEMO-CL-0011', type: ITRReturnType.ITR1, status: ITRFilingStatus.FILED, dueOffset: -18 },
    { clientCode: 'DEMO-CL-0012', type: ITRReturnType.ITR4, status: ITRFilingStatus.IN_PROGRESS, dueOffset: 3 },
    { clientCode: 'DEMO-CL-0013', type: ITRReturnType.ITR3, status: ITRFilingStatus.INFORMATION_PENDING, dueOffset: -4 },
    { clientCode: 'DEMO-CL-0014', type: ITRReturnType.ITR2, status: ITRFilingStatus.READY_TO_FILE, dueOffset: 5 },
    { clientCode: 'DEMO-CL-0015', type: ITRReturnType.ITR1, status: ITRFilingStatus.NOT_STARTED, dueOffset: 10 },
    { clientCode: 'DEMO-CL-0001', type: ITRReturnType.ITR3, status: ITRFilingStatus.INFORMATION_PENDING, dueOffset: -1 },
    { clientCode: 'DEMO-CL-0002', type: ITRReturnType.ITR3, status: ITRFilingStatus.FILED, dueOffset: -25 },
    { clientCode: 'DEMO-CL-0003', type: ITRReturnType.ITR4, status: ITRFilingStatus.NOT_STARTED, dueOffset: 9 },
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
        assignedToId: owner.id,
        filingDate: isFiled ? daysFromToday(spec.dueOffset - 2) : null,
        acknowledgementNumber: isFiled ? `88001122334455${i}` : null,
        eVerificationStatus: isFiled
          ? ITREVerificationStatus.VERIFIED
          : ITREVerificationStatus.NOT_STARTED,
        eVerificationDate: isFiled ? daysFromToday(spec.dueOffset - 1) : null,
        notes: '[DEMO] Fictional ITR record.',
        createdById: owner.id,
      },
    });
  }

  // 4. 5 Other Services — reuse existing SONIAN-FDCC office_services catalogue rows
  const serviceSpecs: Array<{
    ref: string;
    clientCode: string;
    category: ServiceCategory;
    serviceName: string;
    quarter?: ServiceQuarter;
    status: ClientServiceStatus;
    fee: string;
    dueOffset: number;
  }> = [
    { ref: 'DEMO-SRV-0001', clientCode: 'DEMO-CL-0004', category: ServiceCategory.TDS, serviceName: 'Form 26Q', quarter: ServiceQuarter.Q2, status: ClientServiceStatus.IN_PROGRESS, fee: '6000.00', dueOffset: 2 },
    { ref: 'DEMO-SRV-0002', clientCode: 'DEMO-CL-0005', category: ServiceCategory.PAN, serviceName: 'New PAN application', status: ClientServiceStatus.COMPLETED, fee: '1500.00', dueOffset: -10 },
    { ref: 'DEMO-SRV-0003', clientCode: 'DEMO-CL-0006', category: ServiceCategory.TAN, serviceName: 'New TAN application', status: ClientServiceStatus.INFORMATION_PENDING, fee: '2500.00', dueOffset: -3 },
    { ref: 'DEMO-SRV-0004', clientCode: 'DEMO-CL-0007', category: ServiceCategory.BUSINESS_REGISTRATION, serviceName: 'Partnership registration', status: ClientServiceStatus.NOT_STARTED, fee: '12000.00', dueOffset: 11 },
    { ref: 'DEMO-SRV-0005', clientCode: 'DEMO-CL-0008', category: ServiceCategory.MSME_UDYAM, serviceName: 'Udyam registration', status: ClientServiceStatus.COMPLETED, fee: '2000.00', dueOffset: -7 },
  ];

  const createdServices: Array<{ id: string; clientId: string; ref: string }> = [];
  for (const s of serviceSpecs) {
    const svcCatalog = await prisma.officeService.findUnique({
      where: {
        officeId_category_serviceName: {
          officeId: office.id,
          category: s.category,
          serviceName: s.serviceName,
        },
      },
      select: { id: true },
    });
    if (!svcCatalog) {
      throw new Error(`Expected existing OfficeService "${s.serviceName}" (${s.category}) not found in ${TARGET_OFFICE_CODE}`);
    }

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
        serviceNameSnapshot: s.serviceName,
        serviceReference: s.ref,
        financialYear: '2026-27',
        quarter: s.quarter ?? null,
        filingStatus: s.status,
        receivedDate: daysFromToday(-15),
        dueDate: daysFromToday(s.dueOffset),
        completionDate:
          s.status === ClientServiceStatus.COMPLETED ? daysFromToday(-5) : null,
        assignedToId: owner.id,
        agreedFeeAmount: s.fee,
        feeUpdatedAt: new Date(),
        feeUpdatedById: owner.id,
        notes: '[DEMO] Fictional office service record.',
        createdById: owner.id,
      },
      select: { id: true, clientId: true },
    });
    createdServices.push({ ...svc, ref: s.ref });
  }

  // 5. 10 payments with realistic allocations (6 allocated to same client's service, 4 advances)
  const paymentSpecs = [
    { rcpt: 'DEMO-RCPT-2026-0001', clientCode: 'DEMO-CL-0004', amount: '2500.00', method: PaymentMethod.UPI, offset: -12, svcIdx: 0, alloc: '2500.00' },
    { rcpt: 'DEMO-RCPT-2026-0002', clientCode: 'DEMO-CL-0004', amount: '1500.00', method: PaymentMethod.CASH, offset: -6, svcIdx: 0, alloc: '1500.00' },
    { rcpt: 'DEMO-RCPT-2026-0003', clientCode: 'DEMO-CL-0005', amount: '1500.00', method: PaymentMethod.UPI, offset: -9, svcIdx: 1, alloc: '1500.00' },
    { rcpt: 'DEMO-RCPT-2026-0004', clientCode: 'DEMO-CL-0006', amount: '1000.00', method: PaymentMethod.BANK_TRANSFER, offset: -8, svcIdx: 2, alloc: '1000.00' },
    { rcpt: 'DEMO-RCPT-2026-0005', clientCode: 'DEMO-CL-0007', amount: '5000.00', method: PaymentMethod.CHEQUE, offset: -5, svcIdx: 3, alloc: '4000.00' },
    { rcpt: 'DEMO-RCPT-2026-0006', clientCode: 'DEMO-CL-0008', amount: '2000.00', method: PaymentMethod.UPI, offset: -7, svcIdx: 4, alloc: '2000.00' },
    { rcpt: 'DEMO-RCPT-2026-0007', clientCode: 'DEMO-CL-0001', amount: '3500.00', method: PaymentMethod.BANK_TRANSFER, offset: -4, svcIdx: null, alloc: null },
    { rcpt: 'DEMO-RCPT-2026-0008', clientCode: 'DEMO-CL-0002', amount: '2200.00', method: PaymentMethod.CASH, offset: -3, svcIdx: null, alloc: null },
    { rcpt: 'DEMO-RCPT-2026-0009', clientCode: 'DEMO-CL-0009', amount: '4000.00', method: PaymentMethod.UPI, offset: -2, svcIdx: null, alloc: null },
    { rcpt: 'DEMO-RCPT-2026-0010', clientCode: 'DEMO-CL-0010', amount: '1800.00', method: PaymentMethod.OTHER, offset: -1, svcIdx: null, alloc: null },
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
        notes: '[DEMO] Fictional fee receipt for local testing.',
        receivedById: owner.id,
      },
    });

    if (p.svcIdx !== null && p.alloc) {
      const targetSvc = createdServices[p.svcIdx]!;
      if (targetSvc.clientId !== client.id) {
        throw new Error(`Allocation mismatch between ${p.rcpt} and ${targetSvc.ref}`);
      }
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

  // 6. 6 reminders prefixed with [DEMO]
  const reminderSpecs = [
    { title: '[DEMO] Collect sales register from Aarav Traders', clientCode: 'DEMO-CL-0001', type: ReminderType.DOCUMENT_PENDING, priority: ReminderPriority.HIGH, offset: 0, status: ReminderStatus.PENDING },
    { title: '[DEMO] Call Kavita Textiles for ITR approval', clientCode: 'DEMO-CL-0002', type: ReminderType.CLIENT_FOLLOW_UP, priority: ReminderPriority.URGENT, offset: 0, status: ReminderStatus.PENDING },
    { title: '[DEMO] Follow up overdue GST NOV filing', clientCode: 'DEMO-CL-0003', type: ReminderType.GST_DEADLINE, priority: ReminderPriority.URGENT, offset: -3, status: ReminderStatus.PENDING },
    { title: '[DEMO] Pending TAN balance reminder', clientCode: 'DEMO-CL-0006', type: ReminderType.PAYMENT_FOLLOW_UP, priority: ReminderPriority.MEDIUM, offset: 2, status: ReminderStatus.PENDING },
    { title: '[DEMO] Upcoming ITR-2 review', clientCode: 'DEMO-CL-0014', type: ReminderType.ITR_DEADLINE, priority: ReminderPriority.HIGH, offset: 5, status: ReminderStatus.PENDING },
    { title: '[DEMO] Completed PAN acknowledgement check', clientCode: 'DEMO-CL-0005', type: ReminderType.SERVICE_DEADLINE, priority: ReminderPriority.LOW, offset: -8, status: ReminderStatus.COMPLETED },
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
          assignedToId: owner.id,
          completedAt: r.status === ReminderStatus.COMPLETED ? daysFromToday(-7) : null,
          completedById: r.status === ReminderStatus.COMPLETED ? owner.id : null,
          createdById: owner.id,
        },
      });
    }
  }

  // 7. 5 client document checklists (no file uploads, no PAN/Aadhaar numbers)
  const checklistSeeds = [
    { clientCode: 'DEMO-CL-0001', template: 'GST' as const },
    { clientCode: 'DEMO-CL-0004', template: 'TDS' as const },
    { clientCode: 'DEMO-CL-0005', template: 'PAN' as const },
    { clientCode: 'DEMO-CL-0011', template: 'INDIVIDUAL_ITR' as const },
    { clientCode: 'DEMO-CL-0012', template: 'BUSINESS_ITR' as const },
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
              ? '[DEMO] Pending checklist item from fictional client.'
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

  // Safety verification: existing real client CL-0001 must remain untouched
  if (realClientBefore) {
    const realClientAfter = await prisma.client.findUnique({
      where: { id: realClientBefore.id },
      select: { id: true, name: true, status: true, updatedAt: true },
    });
    if (
      !realClientAfter ||
      realClientAfter.name !== realClientBefore.name ||
      realClientAfter.status !== realClientBefore.status ||
      realClientAfter.updatedAt.getTime() !== realClientBefore.updatedAt.getTime()
    ) {
      throw new Error('Safety verification failed: existing real client CL-0001 changed!');
    }
  }

  console.log(
    `DEMO data seeded cleanly into ${TARGET_OFFICE_CODE} using owner ${owner.email}. Real client ${EXPECTED_REAL_CLIENT_CODE} verified unchanged.`
  );
}

main()
  .catch((err) => {
    console.error('SONIAN DEMO seed aborted:', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await disconnectDatabase();
  });
