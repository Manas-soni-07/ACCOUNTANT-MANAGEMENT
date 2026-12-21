-- AlterTable
ALTER TABLE `client_document_requests` ADD COLUMN `assignedToId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `users` ADD COLUMN `designation` VARCHAR(100) NULL,
    ADD COLUMN `employeeCode` VARCHAR(40) NULL,
    ADD COLUMN `joiningDate` DATETIME(3) NULL,
    ADD COLUMN `notes` VARCHAR(1000) NULL,
    ADD COLUMN `phone` VARCHAR(20) NULL;

-- CreateTable
CREATE TABLE `work_assignments` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NULL,
    `workType` ENUM('GST_RETURN', 'ITR_RETURN', 'CLIENT_SERVICE', 'DOCUMENT_REQUEST', 'REMINDER') NOT NULL,
    `gstReturnId` VARCHAR(191) NULL,
    `incomeTaxReturnId` VARCHAR(191) NULL,
    `clientServiceId` VARCHAR(191) NULL,
    `documentRequestId` VARCHAR(191) NULL,
    `reminderId` VARCHAR(191) NULL,
    `title` VARCHAR(180) NOT NULL,
    `assignedToId` VARCHAR(191) NOT NULL,
    `assignedById` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'IN_PROGRESS', 'COMPLETED', 'REASSIGNED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `dueDate` DATETIME(3) NULL,
    `notes` VARCHAR(1000) NULL,
    `staffNotes` VARCHAR(1000) NULL,
    `reassignedFromId` VARCHAR(191) NULL,
    `completedAt` DATETIME(3) NULL,
    `completedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `work_assignments_officeId_idx`(`officeId`),
    INDEX `work_assignments_officeId_assignedToId_idx`(`officeId`, `assignedToId`),
    INDEX `work_assignments_officeId_assignedToId_status_idx`(`officeId`, `assignedToId`, `status`),
    INDEX `work_assignments_officeId_clientId_idx`(`officeId`, `clientId`),
    INDEX `work_assignments_officeId_workType_status_idx`(`officeId`, `workType`, `status`),
    INDEX `work_assignments_officeId_status_dueDate_idx`(`officeId`, `status`, `dueDate`),
    INDEX `work_assignments_gstReturnId_idx`(`gstReturnId`),
    INDEX `work_assignments_incomeTaxReturnId_idx`(`incomeTaxReturnId`),
    INDEX `work_assignments_clientServiceId_idx`(`clientServiceId`),
    INDEX `work_assignments_documentRequestId_idx`(`documentRequestId`),
    INDEX `work_assignments_reminderId_idx`(`reminderId`),
    INDEX `work_assignments_assignedById_idx`(`assignedById`),
    INDEX `work_assignments_completedById_idx`(`completedById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `staff_attendances` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `staffUserId` VARCHAR(191) NOT NULL,
    `attendanceDateKey` VARCHAR(10) NOT NULL,
    `attendanceDate` DATETIME(3) NOT NULL,
    `status` ENUM('PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE') NOT NULL,
    `checkInAt` DATETIME(3) NULL,
    `checkOutAt` DATETIME(3) NULL,
    `notes` VARCHAR(500) NULL,
    `markedById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `staff_attendances_officeId_idx`(`officeId`),
    INDEX `staff_attendances_officeId_attendanceDateKey_idx`(`officeId`, `attendanceDateKey`),
    INDEX `staff_attendances_officeId_staffUserId_idx`(`officeId`, `staffUserId`),
    INDEX `staff_attendances_officeId_status_idx`(`officeId`, `status`),
    INDEX `staff_attendances_officeId_attendanceDate_idx`(`officeId`, `attendanceDate`),
    INDEX `staff_attendances_markedById_idx`(`markedById`),
    UNIQUE INDEX `staff_attendances_officeId_staffUserId_attendanceDateKey_key`(`officeId`, `staffUserId`, `attendanceDateKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `client_document_requests_officeId_assignedToId_idx` ON `client_document_requests`(`officeId`, `assignedToId`);

-- CreateIndex
CREATE INDEX `client_document_requests_assignedToId_idx` ON `client_document_requests`(`assignedToId`);

-- CreateIndex
CREATE INDEX `users_officeId_roleId_isActive_idx` ON `users`(`officeId`, `roleId`, `isActive`);

-- CreateIndex
CREATE UNIQUE INDEX `users_officeId_employeeCode_key` ON `users`(`officeId`, `employeeCode`);

-- AddForeignKey
ALTER TABLE `client_document_requests` ADD CONSTRAINT `client_document_requests_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_assignedById_fkey` FOREIGN KEY (`assignedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_completedById_fkey` FOREIGN KEY (`completedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_gstReturnId_fkey` FOREIGN KEY (`gstReturnId`) REFERENCES `gst_returns`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_incomeTaxReturnId_fkey` FOREIGN KEY (`incomeTaxReturnId`) REFERENCES `income_tax_returns`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_clientServiceId_fkey` FOREIGN KEY (`clientServiceId`) REFERENCES `client_services`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_documentRequestId_fkey` FOREIGN KEY (`documentRequestId`) REFERENCES `client_document_requests`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_assignments` ADD CONSTRAINT `work_assignments_reminderId_fkey` FOREIGN KEY (`reminderId`) REFERENCES `reminders`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `staff_attendances` ADD CONSTRAINT `staff_attendances_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `staff_attendances` ADD CONSTRAINT `staff_attendances_staffUserId_fkey` FOREIGN KEY (`staffUserId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `staff_attendances` ADD CONSTRAINT `staff_attendances_markedById_fkey` FOREIGN KEY (`markedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
