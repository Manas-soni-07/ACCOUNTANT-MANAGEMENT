-- AlterTable
ALTER TABLE `offices` ADD COLUMN `isSuspended` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `onboardingCompletedAt` DATETIME(3) NULL,
    ADD COLUMN `onboardingStep` INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN `suspendedAt` DATETIME(3) NULL,
    ADD COLUMN `suspendedReason` VARCHAR(500) NULL;

-- CreateTable
CREATE TABLE `platform_admins` (
    `id` VARCHAR(191) NOT NULL,
    `fullName` VARCHAR(120) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `passwordHash` VARCHAR(255) NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `lastLoginAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `platform_admins_email_key`(`email`),
    INDEX `platform_admins_isActive_idx`(`isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `platform_refresh_tokens` (
    `id` VARCHAR(191) NOT NULL,
    `adminId` VARCHAR(191) NOT NULL,
    `tokenHash` VARCHAR(128) NOT NULL,
    `familyId` VARCHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `replacedByTokenId` VARCHAR(64) NULL,
    `ipAddress` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `platform_refresh_tokens_tokenHash_key`(`tokenHash`),
    INDEX `platform_refresh_tokens_adminId_idx`(`adminId`),
    INDEX `platform_refresh_tokens_familyId_idx`(`familyId`),
    INDEX `platform_refresh_tokens_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `platform_audit_logs` (
    `id` VARCHAR(191) NOT NULL,
    `adminId` VARCHAR(191) NULL,
    `action` VARCHAR(80) NOT NULL,
    `targetType` VARCHAR(60) NULL,
    `targetId` VARCHAR(64) NULL,
    `targetOfficeId` VARCHAR(64) NULL,
    `metadata` JSON NULL,
    `ipAddress` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `platform_audit_logs_createdAt_idx`(`createdAt`),
    INDEX `platform_audit_logs_adminId_idx`(`adminId`),
    INDEX `platform_audit_logs_targetOfficeId_idx`(`targetOfficeId`),
    INDEX `platform_audit_logs_action_idx`(`action`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscription_plans` (
    `id` VARCHAR(191) NOT NULL,
    `code` ENUM('FREE', 'STARTER', 'PROFESSIONAL', 'BUSINESS') NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `description` VARCHAR(500) NULL,
    `monthlyPriceInr` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `annualPriceInr` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `trialDays` INTEGER NOT NULL DEFAULT 14,
    `gracePeriodDays` INTEGER NOT NULL DEFAULT 7,
    `maxClients` INTEGER NOT NULL DEFAULT 25,
    `maxStaff` INTEGER NOT NULL DEFAULT 5,
    `maxStorageBytes` BIGINT NOT NULL DEFAULT 524288000,
    `allowAdvancedReports` BOOLEAN NOT NULL DEFAULT false,
    `allowCsvExport` BOOLEAN NOT NULL DEFAULT false,
    `featuresJson` JSON NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `isDefaultTrial` BOOLEAN NOT NULL DEFAULT false,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscription_plans_code_key`(`code`),
    INDEX `subscription_plans_isActive_sortOrder_idx`(`isActive`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `office_subscriptions` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,
    `status` ENUM('TRIAL', 'ACTIVE', 'PAST_DUE', 'EXPIRED', 'CANCELLED', 'SUSPENDED') NOT NULL DEFAULT 'TRIAL',
    `billingCycle` ENUM('MONTHLY', 'ANNUAL') NOT NULL DEFAULT 'MONTHLY',
    `trialStartsAt` DATETIME(3) NULL,
    `trialEndsAt` DATETIME(3) NULL,
    `currentPeriodStart` DATETIME(3) NOT NULL,
    `currentPeriodEnd` DATETIME(3) NOT NULL,
    `graceEndsAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `autoRenew` BOOLEAN NOT NULL DEFAULT false,
    `renewalCount` INTEGER NOT NULL DEFAULT 0,
    `lastPaymentAt` DATETIME(3) NULL,
    `notes` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `office_subscriptions_officeId_key`(`officeId`),
    INDEX `office_subscriptions_planId_idx`(`planId`),
    INDEX `office_subscriptions_status_idx`(`status`),
    INDEX `office_subscriptions_currentPeriodEnd_idx`(`currentPeriodEnd`),
    INDEX `office_subscriptions_trialEndsAt_idx`(`trialEndsAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscription_histories` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `subscriptionId` VARCHAR(191) NOT NULL,
    `eventType` VARCHAR(60) NOT NULL,
    `fromPlanCode` ENUM('FREE', 'STARTER', 'PROFESSIONAL', 'BUSINESS') NULL,
    `toPlanCode` ENUM('FREE', 'STARTER', 'PROFESSIONAL', 'BUSINESS') NULL,
    `fromStatus` ENUM('TRIAL', 'ACTIVE', 'PAST_DUE', 'EXPIRED', 'CANCELLED', 'SUSPENDED') NULL,
    `toStatus` ENUM('TRIAL', 'ACTIVE', 'PAST_DUE', 'EXPIRED', 'CANCELLED', 'SUSPENDED') NULL,
    `actorType` VARCHAR(30) NOT NULL,
    `actorId` VARCHAR(64) NULL,
    `reason` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `subscription_histories_officeId_createdAt_idx`(`officeId`, `createdAt`),
    INDEX `subscription_histories_subscriptionId_idx`(`subscriptionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscription_payments` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `subscriptionId` VARCHAR(191) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,
    `provider` ENUM('DEV_MOCK', 'RAZORPAY', 'STRIPE', 'MANUAL') NOT NULL DEFAULT 'DEV_MOCK',
    `providerOrderId` VARCHAR(120) NULL,
    `providerPaymentId` VARCHAR(120) NULL,
    `idempotencyKey` VARCHAR(120) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `currency` VARCHAR(10) NOT NULL DEFAULT 'INR',
    `billingCycle` ENUM('MONTHLY', 'ANNUAL') NOT NULL DEFAULT 'MONTHLY',
    `status` ENUM('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `paidAt` DATETIME(3) NULL,
    `refundedAt` DATETIME(3) NULL,
    `failureReason` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscription_payments_idempotencyKey_key`(`idempotencyKey`),
    INDEX `subscription_payments_officeId_createdAt_idx`(`officeId`, `createdAt`),
    INDEX `subscription_payments_subscriptionId_idx`(`subscriptionId`),
    INDEX `subscription_payments_provider_providerOrderId_idx`(`provider`, `providerOrderId`),
    INDEX `subscription_payments_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `billing_webhook_events` (
    `id` VARCHAR(191) NOT NULL,
    `provider` ENUM('DEV_MOCK', 'RAZORPAY', 'STRIPE', 'MANUAL') NOT NULL,
    `externalEventId` VARCHAR(120) NOT NULL,
    `eventType` VARCHAR(80) NOT NULL,
    `payloadHash` VARCHAR(128) NOT NULL,
    `signatureValid` BOOLEAN NOT NULL DEFAULT false,
    `processed` BOOLEAN NOT NULL DEFAULT false,
    `processedAt` DATETIME(3) NULL,
    `errorMessage` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `billing_webhook_events_createdAt_idx`(`createdAt`),
    UNIQUE INDEX `billing_webhook_events_provider_externalEventId_key`(`provider`, `externalEventId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `offices_isSuspended_idx` ON `offices`(`isSuspended`);

-- AddForeignKey
ALTER TABLE `platform_refresh_tokens` ADD CONSTRAINT `platform_refresh_tokens_adminId_fkey` FOREIGN KEY (`adminId`) REFERENCES `platform_admins`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `platform_audit_logs` ADD CONSTRAINT `platform_audit_logs_adminId_fkey` FOREIGN KEY (`adminId`) REFERENCES `platform_admins`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `office_subscriptions` ADD CONSTRAINT `office_subscriptions_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `office_subscriptions` ADD CONSTRAINT `office_subscriptions_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `subscription_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscription_histories` ADD CONSTRAINT `subscription_histories_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscription_histories` ADD CONSTRAINT `subscription_histories_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `office_subscriptions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscription_payments` ADD CONSTRAINT `subscription_payments_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscription_payments` ADD CONSTRAINT `subscription_payments_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `office_subscriptions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscription_payments` ADD CONSTRAINT `subscription_payments_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `subscription_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
