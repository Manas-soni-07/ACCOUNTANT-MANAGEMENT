-- Safe additive migration for Email OTP login
-- Creates email_otps table; does not modify any existing table or record

CREATE TABLE `email_otps` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `otpHash` VARCHAR(128) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `expiresAt` DATETIME(3) NOT NULL,
    `consumedAt` DATETIME(3) NULL,
    `ipAddress` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `email_otps_email_createdAt_idx`(`email`, `createdAt`),
    INDEX `email_otps_userId_consumedAt_idx`(`userId`, `consumedAt`),
    INDEX `email_otps_officeId_idx`(`officeId`),
    INDEX `email_otps_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `email_otps` ADD CONSTRAINT `email_otps_officeId_fkey`
  FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `email_otps` ADD CONSTRAINT `email_otps_userId_fkey`
  FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
