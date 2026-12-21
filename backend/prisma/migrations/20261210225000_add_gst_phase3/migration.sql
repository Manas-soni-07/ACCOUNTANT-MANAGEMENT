-- CreateTable
CREATE TABLE `gst_registrations` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NOT NULL,
    `gstin` VARCHAR(15) NOT NULL,
    `legalName` VARCHAR(150) NULL,
    `tradeName` VARCHAR(150) NULL,
    `registrationType` ENUM('REGULAR', 'COMPOSITION', 'QRMP', 'SEZ', 'ISD', 'CASUAL') NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `gst_registrations_officeId_idx`(`officeId`),
    INDEX `gst_registrations_officeId_status_idx`(`officeId`, `status`),
    INDEX `gst_registrations_officeId_clientId_idx`(`officeId`, `clientId`),
    INDEX `gst_registrations_clientId_idx`(`clientId`),
    INDEX `gst_registrations_createdById_idx`(`createdById`),
    UNIQUE INDEX `gst_registrations_officeId_gstin_key`(`officeId`, `gstin`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `gst_returns` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NOT NULL,
    `gstRegistrationId` VARCHAR(191) NOT NULL,
    `returnType` ENUM('GSTR1', 'GSTR3B', 'CMP08', 'GSTR4') NOT NULL,
    `filingFrequency` ENUM('MONTHLY', 'QUARTERLY', 'ANNUALLY') NOT NULL,
    `financialYear` VARCHAR(9) NOT NULL,
    `taxPeriod` VARCHAR(20) NOT NULL,
    `dueDate` DATETIME(3) NOT NULL,
    `filingStatus` ENUM('NOT_STARTED', 'IN_PROGRESS', 'READY_TO_FILE', 'FILED', 'NOT_APPLICABLE') NOT NULL DEFAULT 'NOT_STARTED',
    `filingDate` DATETIME(3) NULL,
    `arn` VARCHAR(30) NULL,
    `assignedToId` VARCHAR(191) NULL,
    `notes` VARCHAR(1000) NULL,
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `gst_returns_officeId_idx`(`officeId`),
    INDEX `gst_returns_officeId_filingStatus_idx`(`officeId`, `filingStatus`),
    INDEX `gst_returns_officeId_returnType_idx`(`officeId`, `returnType`),
    INDEX `gst_returns_officeId_financialYear_taxPeriod_idx`(`officeId`, `financialYear`, `taxPeriod`),
    INDEX `gst_returns_officeId_dueDate_idx`(`officeId`, `dueDate`),
    INDEX `gst_returns_officeId_assignedToId_idx`(`officeId`, `assignedToId`),
    INDEX `gst_returns_officeId_clientId_idx`(`officeId`, `clientId`),
    INDEX `gst_returns_gstRegistrationId_idx`(`gstRegistrationId`),
    INDEX `gst_returns_assignedToId_idx`(`assignedToId`),
    INDEX `gst_returns_createdById_idx`(`createdById`),
    UNIQUE INDEX `gst_returns_officeId_gstRegistrationId_returnType_financialY_key`(`officeId`, `gstRegistrationId`, `returnType`, `financialYear`, `taxPeriod`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `gst_registrations` ADD CONSTRAINT `gst_registrations_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gst_registrations` ADD CONSTRAINT `gst_registrations_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gst_registrations` ADD CONSTRAINT `gst_registrations_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gst_returns` ADD CONSTRAINT `gst_returns_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gst_returns` ADD CONSTRAINT `gst_returns_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gst_returns` ADD CONSTRAINT `gst_returns_gstRegistrationId_fkey` FOREIGN KEY (`gstRegistrationId`) REFERENCES `gst_registrations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gst_returns` ADD CONSTRAINT `gst_returns_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gst_returns` ADD CONSTRAINT `gst_returns_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
