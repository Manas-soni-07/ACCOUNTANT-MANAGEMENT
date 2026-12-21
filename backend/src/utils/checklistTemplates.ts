import { DocumentCategory } from '../generated/prisma';

export const CHECKLIST_TEMPLATE_TYPES = [
  'INDIVIDUAL_ITR',
  'BUSINESS_ITR',
  'GST',
  'TDS',
  'PAN',
  'TAN',
  'BUSINESS_REGISTRATION',
  'CUSTOM_SERVICE',
] as const;

export type ChecklistTemplateType = (typeof CHECKLIST_TEMPLATE_TYPES)[number];

export interface ChecklistTemplateItem {
  documentName: string;
  category: DocumentCategory;
}

export interface ChecklistTemplate {
  type: ChecklistTemplateType;
  label: string;
  description: string;
  items: ChecklistTemplateItem[];
}

export const CHECKLIST_TEMPLATES: ChecklistTemplate[] = [
  {
    type: 'INDIVIDUAL_ITR',
    label: 'Individual ITR',
    description: 'Standard document checklist for salaried or individual ITR filings',
    items: [
      { documentName: 'PAN Card', category: DocumentCategory.PAN_CARD },
      { documentName: 'Aadhaar Card', category: DocumentCategory.AADHAAR },
      { documentName: 'Bank Statement', category: DocumentCategory.BANK_STATEMENT },
      { documentName: 'Form 16', category: DocumentCategory.FORM_16 },
      { documentName: 'Previous ITR', category: DocumentCategory.ITR_ACKNOWLEDGEMENT },
      { documentName: 'Investment Proof', category: DocumentCategory.OTHER },
      { documentName: 'Passport Size Photo', category: DocumentCategory.OTHER },
    ],
  },
  {
    type: 'BUSINESS_ITR',
    label: 'Business ITR',
    description: 'Document checklist for proprietors, firms and business ITR filings',
    items: [
      { documentName: 'PAN Card', category: DocumentCategory.PAN_CARD },
      { documentName: 'Aadhaar Card', category: DocumentCategory.AADHAAR },
      { documentName: 'Bank Statement', category: DocumentCategory.BANK_STATEMENT },
      { documentName: 'Previous ITR', category: DocumentCategory.ITR_ACKNOWLEDGEMENT },
      { documentName: 'Business Registration', category: DocumentCategory.BUSINESS_REGISTRATION },
      { documentName: 'Sales Register', category: DocumentCategory.OTHER },
      { documentName: 'Purchase Register', category: DocumentCategory.OTHER },
      { documentName: 'Address Proof', category: DocumentCategory.ADDRESS_PROOF },
    ],
  },
  {
    type: 'GST',
    label: 'GST',
    description: 'Checklist for GST registration and periodic GST return work',
    items: [
      { documentName: 'GST Certificate', category: DocumentCategory.GST_CERTIFICATE },
      { documentName: 'PAN Card', category: DocumentCategory.PAN_CARD },
      { documentName: 'Aadhaar Card', category: DocumentCategory.AADHAAR },
      { documentName: 'Business Registration', category: DocumentCategory.BUSINESS_REGISTRATION },
      { documentName: 'Bank Statement', category: DocumentCategory.BANK_STATEMENT },
      { documentName: 'Sales Register', category: DocumentCategory.OTHER },
      { documentName: 'Purchase Register', category: DocumentCategory.OTHER },
      { documentName: 'Address Proof', category: DocumentCategory.ADDRESS_PROOF },
    ],
  },
  {
    type: 'TDS',
    label: 'TDS',
    description: 'Checklist for quarterly TDS returns and certificates',
    items: [
      { documentName: 'PAN Card', category: DocumentCategory.PAN_CARD },
      { documentName: 'Bank Statement', category: DocumentCategory.BANK_STATEMENT },
      { documentName: 'Form 16', category: DocumentCategory.FORM_16 },
      { documentName: 'Sales Register', category: DocumentCategory.OTHER },
      { documentName: 'Purchase Register', category: DocumentCategory.OTHER },
    ],
  },
  {
    type: 'PAN',
    label: 'PAN',
    description: 'Identity and address checklist for new or correction PAN work',
    items: [
      { documentName: 'Aadhaar Card', category: DocumentCategory.AADHAAR },
      { documentName: 'Address Proof', category: DocumentCategory.ADDRESS_PROOF },
      { documentName: 'Passport Size Photo', category: DocumentCategory.OTHER },
      { documentName: 'Driving Licence', category: DocumentCategory.ADDRESS_PROOF },
      { documentName: 'Passport', category: DocumentCategory.ADDRESS_PROOF },
    ],
  },
  {
    type: 'TAN',
    label: 'TAN',
    description: 'Checklist for TAN application or correction',
    items: [
      { documentName: 'PAN Card', category: DocumentCategory.PAN_CARD },
      { documentName: 'Aadhaar Card', category: DocumentCategory.AADHAAR },
      { documentName: 'Business Registration', category: DocumentCategory.BUSINESS_REGISTRATION },
      { documentName: 'Address Proof', category: DocumentCategory.ADDRESS_PROOF },
    ],
  },
  {
    type: 'BUSINESS_REGISTRATION',
    label: 'Business Registration',
    description: 'Checklist for firm, MSME/Udyam or shop establishment registration',
    items: [
      { documentName: 'PAN Card', category: DocumentCategory.PAN_CARD },
      { documentName: 'Aadhaar Card', category: DocumentCategory.AADHAAR },
      { documentName: 'Address Proof', category: DocumentCategory.ADDRESS_PROOF },
      { documentName: 'Bank Statement', category: DocumentCategory.BANK_STATEMENT },
      { documentName: 'Passport Size Photo', category: DocumentCategory.OTHER },
      { documentName: 'Business Registration', category: DocumentCategory.BUSINESS_REGISTRATION },
    ],
  },
  {
    type: 'CUSTOM_SERVICE',
    label: 'Custom Service',
    description: 'Base checklist for any custom consultancy or compliance service',
    items: [
      { documentName: 'PAN Card', category: DocumentCategory.PAN_CARD },
      { documentName: 'Aadhaar Card', category: DocumentCategory.AADHAAR },
      { documentName: 'Address Proof', category: DocumentCategory.ADDRESS_PROOF },
      { documentName: 'Bank Statement', category: DocumentCategory.BANK_STATEMENT },
    ],
  },
];

export function getChecklistTemplate(type: ChecklistTemplateType): ChecklistTemplate {
  const found = CHECKLIST_TEMPLATES.find((t) => t.type === type);
  if (!found) {
    throw new Error(`Unknown checklist template: ${type}`);
  }
  return found;
}
