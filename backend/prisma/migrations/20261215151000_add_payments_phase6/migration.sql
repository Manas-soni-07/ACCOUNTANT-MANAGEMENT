-- AlterTable
ALTER TABLE `client_services`
    ADD COLUMN `agreedFeeAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `feeUpdatedAt` DATETIME(3) NULL,
    ADD COLUMN `feeUpdatedById` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `client_payments` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NOT NULL,
    `receiptNumber` VARCHAR(40) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `paymentMethod` ENUM('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER') NOT NULL,
    `transactionReference` VARCHAR(120) NULL,
    `receivedAt` DATETIME(3) NOT NULL,
    `notes` VARCHAR(1000) NULL,
    `status` ENUM('ACTIVE', 'VOIDED') NOT NULL DEFAULT 'ACTIVE',
    `voidReason` VARCHAR(500) NULL,
    `voidedAt` DATETIME(3) NULL,
    `voidedById` VARCHAR(191) NULL,
    `receivedById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `client_payments_officeId_idx`(`officeId`),
    INDEX `client_payments_officeId_clientId_idx`(`officeId`, `clientId`),
    INDEX `client_payments_officeId_status_idx`(`officeId`, `status`),
    INDEX `client_payments_officeId_paymentMethod_idx`(`officeId`, `paymentMethod`),
    INDEX `client_payments_officeId_receivedAt_idx`(`officeId`, `receivedAt`),
    INDEX `client_payments_officeId_status_receivedAt_idx`(`officeId`, `status`, `receivedAt`),
    INDEX `client_payments_clientId_idx`(`clientId`),
    INDEX `client_payments_receivedById_idx`(`receivedById`),
    INDEX `client_payments_voidedById_idx`(`voidedById`),
    UNIQUE INDEX `client_payments_officeId_receiptNumber_key`(`officeId`, `receiptNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_allocations` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `paymentId` VARCHAR(191) NOT NULL,
    `clientServiceId` VARCHAR(191) NOT NULL,
    `allocatedAmount` DECIMAL(12, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payment_allocations_officeId_idx`(`officeId`),
    INDEX `payment_allocations_officeId_paymentId_idx`(`officeId`, `paymentId`),
    INDEX `payment_allocations_officeId_clientServiceId_idx`(`officeId`, `clientServiceId`),
    INDEX `payment_allocations_paymentId_idx`(`paymentId`),
    INDEX `payment_allocations_clientServiceId_idx`(`clientServiceId`),
    UNIQUE INDEX `payment_allocations_paymentId_clientServiceId_key`(`paymentId`, `clientServiceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `client_services_feeUpdatedById_idx` ON `client_services`(`feeUpdatedById`);

-- AddForeignKey
ALTER TABLE `client_services` ADD CONSTRAINT `client_services_feeUpdatedById_fkey` FOREIGN KEY (`feeUpdatedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_payments` ADD CONSTRAINT `client_payments_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_payments` ADD CONSTRAINT `client_payments_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_payments` ADD CONSTRAINT `client_payments_receivedById_fkey` FOREIGN KEY (`receivedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_payments` ADD CONSTRAINT `client_payments_voidedById_fkey` FOREIGN KEY (`voidedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_paymentId_fkey` FOREIGN KEY (`paymentId`) REFERENCES `client_payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_clientServiceId_fkey` FOREIGN KEY (`clientServiceId`) REFERENCES `client_services`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
