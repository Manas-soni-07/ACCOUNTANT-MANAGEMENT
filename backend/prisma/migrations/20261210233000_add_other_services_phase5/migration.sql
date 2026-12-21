-- CreateTable
CREATE TABLE `office_services` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `category` ENUM('TDS', 'PAN', 'TAN', 'BUSINESS_REGISTRATION', 'MSME_UDYAM', 'OTHER') NOT NULL,
    `serviceName` VARCHAR(150) NOT NULL,
    `description` VARCHAR(500) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `isSystemDefault` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `office_services_officeId_idx`(`officeId`),
    INDEX `office_services_officeId_category_idx`(`officeId`, `category`),
    INDEX `office_services_officeId_isActive_idx`(`officeId`, `isActive`),
    INDEX `office_services_officeId_category_isActive_idx`(`officeId`, `category`, `isActive`),
    UNIQUE INDEX `office_services_officeId_category_serviceName_key`(`officeId`, `category`, `serviceName`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `client_services` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NOT NULL,
    `officeServiceId` VARCHAR(191) NOT NULL,
    `serviceNameSnapshot` VARCHAR(150) NOT NULL,
    `serviceReference` VARCHAR(40) NULL,
    `financialYear` VARCHAR(9) NULL,
    `quarter` ENUM('Q1', 'Q2', 'Q3', 'Q4') NULL,
    `applicationReference` VARCHAR(80) NULL,
    `filingStatus` ENUM('NOT_STARTED', 'IN_PROGRESS', 'INFORMATION_PENDING', 'SUBMITTED', 'COMPLETED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'NOT_STARTED',
    `receivedDate` DATETIME(3) NOT NULL,
    `dueDate` DATETIME(3) NULL,
    `completionDate` DATETIME(3) NULL,
    `assignedToId` VARCHAR(191) NULL,
    `notes` VARCHAR(1000) NULL,
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `client_services_officeId_idx`(`officeId`),
    INDEX `client_services_officeId_clientId_idx`(`officeId`, `clientId`),
    INDEX `client_services_officeId_officeServiceId_idx`(`officeId`, `officeServiceId`),
    INDEX `client_services_officeId_filingStatus_idx`(`officeId`, `filingStatus`),
    INDEX `client_services_officeId_financialYear_quarter_idx`(`officeId`, `financialYear`, `quarter`),
    INDEX `client_services_officeId_dueDate_idx`(`officeId`, `dueDate`),
    INDEX `client_services_officeId_assignedToId_idx`(`officeId`, `assignedToId`),
    INDEX `client_services_officeId_clientId_officeServiceId_financialY_idx`(`officeId`, `clientId`, `officeServiceId`, `financialYear`, `quarter`),
    INDEX `client_services_clientId_idx`(`clientId`),
    INDEX `client_services_officeServiceId_idx`(`officeServiceId`),
    INDEX `client_services_assignedToId_idx`(`assignedToId`),
    INDEX `client_services_createdById_idx`(`createdById`),
    UNIQUE INDEX `client_services_officeId_serviceReference_key`(`officeId`, `serviceReference`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `office_services` ADD CONSTRAINT `office_services_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_services` ADD CONSTRAINT `client_services_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_services` ADD CONSTRAINT `client_services_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_services` ADD CONSTRAINT `client_services_officeServiceId_fkey` FOREIGN KEY (`officeServiceId`) REFERENCES `office_services`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_services` ADD CONSTRAINT `client_services_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_services` ADD CONSTRAINT `client_services_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
