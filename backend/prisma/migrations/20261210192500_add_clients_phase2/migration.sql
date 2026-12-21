-- CreateTable
CREATE TABLE `clients` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientCode` VARCHAR(40) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `mobile` VARCHAR(20) NOT NULL,
    `alternateMobile` VARCHAR(20) NULL,
    `email` VARCHAR(255) NULL,
    `address` VARCHAR(500) NULL,
    `city` VARCHAR(100) NULL,
    `state` VARCHAR(100) NULL,
    `pincode` VARCHAR(10) NULL,
    `panNumber` VARCHAR(10) NULL,
    `gstin` VARCHAR(15) NULL,
    `clientType` ENUM('INDIVIDUAL', 'BUSINESS') NOT NULL DEFAULT 'INDIVIDUAL',
    `notes` VARCHAR(1000) NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `clients_officeId_idx`(`officeId`),
    INDEX `clients_officeId_status_idx`(`officeId`, `status`),
    INDEX `clients_officeId_clientType_idx`(`officeId`, `clientType`),
    INDEX `clients_officeId_status_clientType_idx`(`officeId`, `status`, `clientType`),
    INDEX `clients_officeId_name_idx`(`officeId`, `name`),
    INDEX `clients_officeId_mobile_idx`(`officeId`, `mobile`),
    INDEX `clients_officeId_panNumber_idx`(`officeId`, `panNumber`),
    INDEX `clients_officeId_gstin_idx`(`officeId`, `gstin`),
    INDEX `clients_createdById_idx`(`createdById`),
    UNIQUE INDEX `clients_officeId_clientCode_key`(`officeId`, `clientCode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `clients` ADD CONSTRAINT `clients_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `clients` ADD CONSTRAINT `clients_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
