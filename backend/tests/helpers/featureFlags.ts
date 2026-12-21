/**
 * Enables all reversible feature flags solely inside tests that verify the
 * preserved full-platform / multi-tenant modules remain intact when re-enabled.
 *
 * Production and default test configuration keep all flags false (private office mode).
 */
export function enableAllFeaturesForLegacyTest(): void {
  process.env.FEATURE_SAAS_BILLING = 'true';
  process.env.FEATURE_SUPER_ADMIN = 'true';
  process.env.FEATURE_PUBLIC_OFFICE_REGISTRATION = 'true';
  process.env.FEATURE_SUBSCRIPTION_ENFORCEMENT = 'true';
  process.env.FEATURE_STAFF_MANAGEMENT = 'true';
  process.env.FEATURE_STAFF_ATTENDANCE = 'true';
  process.env.FEATURE_STAFF_ASSIGNMENTS = 'true';
  process.env.FEATURE_STAFF_WORKLOAD_REPORTS = 'true';
  process.env.FEATURE_ADVANCED_REPORTS = 'true';
  process.env.FEATURE_DOCUMENT_UPLOADS = 'true';
  process.env.BILLING_PROVIDER = 'dev_mock';
}
