-- CreateTable
CREATE TABLE `income_tax_returns` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NOT NULL,
    `returnType` ENUM('ITR1', 'ITR2', 'ITR3', 'ITR4', 'ITR5', 'ITR6', 'ITR7', 'ITRU') NOT NULL,
    `financialYear` VARCHAR(9) NOT NULL,
    `assessmentYear` VARCHAR(9) NOT NULL,
    `filingNature` ENUM('ORIGINAL', 'REVISED', 'BELATED', 'UPDATED') NOT NULL DEFAULT 'ORIGINAL',
    `revisionNumber` INTEGER NOT NULL DEFAULT 0,
    `filingStatus` ENUM('NOT_STARTED', 'IN_PROGRESS', 'INFORMATION_PENDING', 'READY_TO_FILE', 'FILED', 'NOT_APPLICABLE') NOT NULL DEFAULT 'NOT_STARTED',
    `dueDate` DATETIME(3) NOT NULL,
    `assignedToId` VARCHAR(191) NULL,
    `filingDate` DATETIME(3) NULL,
    `acknowledgementNumber` VARCHAR(30) NULL,
    `eVerificationStatus` ENUM('NOT_STARTED', 'PENDING', 'VERIFIED') NOT NULL DEFAULT 'NOT_STARTED',
    `eVerificationDate` DATETIME(3) NULL,
    `notes` VARCHAR(1000) NULL,
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `income_tax_returns_officeId_idx`(`officeId`),
    INDEX `income_tax_returns_officeId_clientId_idx`(`officeId`, `clientId`),
    INDEX `income_tax_returns_officeId_assessmentYear_idx`(`officeId`, `assessmentYear`),
    INDEX `income_tax_returns_officeId_financialYear_idx`(`officeId`, `financialYear`),
    INDEX `income_tax_returns_officeId_filingStatus_idx`(`officeId`, `filingStatus`),
    INDEX `income_tax_returns_officeId_eVerificationStatus_idx`(`officeId`, `eVerificationStatus`),
    INDEX `income_tax_returns_officeId_dueDate_idx`(`officeId`, `dueDate`),
    INDEX `income_tax_returns_officeId_assignedToId_idx`(`officeId`, `assignedToId`),
    INDEX `income_tax_returns_clientId_idx`(`clientId`),
    INDEX `income_tax_returns_assignedToId_idx`(`assignedToId`),
    INDEX `income_tax_returns_createdById_idx`(`createdById`),
    UNIQUE INDEX `income_tax_returns_officeId_clientId_assessmentYear_filingNa_key`(`officeId`, `clientId`, `assessmentYear`, `filingNature`, `revisionNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `income_tax_returns` ADD CONSTRAINT `income_tax_returns_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `income_tax_returns` ADD CONSTRAINT `income_tax_returns_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `income_tax_returns` ADD CONSTRAINT `income_tax_returns_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `income_tax_returns` ADD CONSTRAINT `income_tax_returns_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
