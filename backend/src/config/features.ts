import { env } from './env';

export interface FeatureFlags {
  /** SaaS subscription plans, pricing, checkout, webhooks & onboarding endpoints */
  saasBilling: boolean;
  /** Platform Super Admin authentication, APIs and management endpoints */
  superAdmin: boolean;
  /** Public self-service office registration endpoint (/auth/register-office) */
  publicOfficeRegistration: boolean;
  /** Subscription expiry/status enforcement and plan quota restrictions */
  subscriptionEnforcement: boolean;
  /** Staff profiles, staff portal and STAFF user account access */
  staffManagement: boolean;
  /** Staff daily/monthly attendance tracking endpoints */
  staffAttendance: boolean;
  /** Staff work assignment endpoints */
  staffAssignments: boolean;
  /** Staff workload report endpoints */
  staffWorkloadReports: boolean;
  /** Non-essential advanced office reports (attendance & activity audit reports) */
  advancedReports: boolean;
  /** Document file upload, camera, PDF/cloud storage endpoints (checklist remains enabled) */
  documentUploads: boolean;
}

const FEATURE_ENV_KEYS: Record<keyof FeatureFlags, string> = {
  saasBilling: 'FEATURE_SAAS_BILLING',
  superAdmin: 'FEATURE_SUPER_ADMIN',
  publicOfficeRegistration: 'FEATURE_PUBLIC_OFFICE_REGISTRATION',
  subscriptionEnforcement: 'FEATURE_SUBSCRIPTION_ENFORCEMENT',
  staffManagement: 'FEATURE_STAFF_MANAGEMENT',
  staffAttendance: 'FEATURE_STAFF_ATTENDANCE',
  staffAssignments: 'FEATURE_STAFF_ASSIGNMENTS',
  staffWorkloadReports: 'FEATURE_STAFF_WORKLOAD_REPORTS',
  advancedReports: 'FEATURE_ADVANCED_REPORTS',
  documentUploads: 'FEATURE_DOCUMENT_UPLOADS',
};

function readRuntimeFlag(envKey: string, defaultValue: boolean): boolean {
  const raw = process.env[envKey];
  if (raw === undefined) {
    return defaultValue;
  }
  return raw === 'true';
}

export function getFeatures(): FeatureFlags {
  return {
    saasBilling: readRuntimeFlag(FEATURE_ENV_KEYS.saasBilling, env.FEATURE_SAAS_BILLING),
    superAdmin: readRuntimeFlag(FEATURE_ENV_KEYS.superAdmin, env.FEATURE_SUPER_ADMIN),
    publicOfficeRegistration: readRuntimeFlag(
      FEATURE_ENV_KEYS.publicOfficeRegistration,
      env.FEATURE_PUBLIC_OFFICE_REGISTRATION
    ),
    subscriptionEnforcement: readRuntimeFlag(
      FEATURE_ENV_KEYS.subscriptionEnforcement,
      env.FEATURE_SUBSCRIPTION_ENFORCEMENT
    ),
    staffManagement: readRuntimeFlag(
      FEATURE_ENV_KEYS.staffManagement,
      env.FEATURE_STAFF_MANAGEMENT
    ),
    staffAttendance: readRuntimeFlag(
      FEATURE_ENV_KEYS.staffAttendance,
      env.FEATURE_STAFF_ATTENDANCE
    ),
    staffAssignments: readRuntimeFlag(
      FEATURE_ENV_KEYS.staffAssignments,
      env.FEATURE_STAFF_ASSIGNMENTS
    ),
    staffWorkloadReports: readRuntimeFlag(
      FEATURE_ENV_KEYS.staffWorkloadReports,
      env.FEATURE_STAFF_WORKLOAD_REPORTS
    ),
    advancedReports: readRuntimeFlag(
      FEATURE_ENV_KEYS.advancedReports,
      env.FEATURE_ADVANCED_REPORTS
    ),
    documentUploads: readRuntimeFlag(
      FEATURE_ENV_KEYS.documentUploads,
      env.FEATURE_DOCUMENT_UPLOADS
    ),
  };
}

export function isFeatureEnabled(flag: keyof FeatureFlags): boolean {
  return getFeatures()[flag];
}
