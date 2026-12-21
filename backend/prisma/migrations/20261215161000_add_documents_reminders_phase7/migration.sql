-- CreateTable
CREATE TABLE `client_documents` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NOT NULL,
    `documentName` VARCHAR(180) NOT NULL,
    `category` ENUM('PAN_CARD', 'AADHAAR', 'GST_CERTIFICATE', 'ITR_ACKNOWLEDGEMENT', 'BANK_STATEMENT', 'FORM_16', 'TDS_CERTIFICATE', 'BUSINESS_REGISTRATION', 'ADDRESS_PROOF', 'OTHER') NOT NULL,
    `originalFileName` VARCHAR(255) NOT NULL,
    `storageKey` VARCHAR(255) NOT NULL,
    `mimeType` VARCHAR(80) NOT NULL,
    `fileSize` INTEGER NOT NULL,
    `financialYear` VARCHAR(9) NULL,
    `issueDate` DATETIME(3) NULL,
    `expiryDate` DATETIME(3) NULL,
    `description` VARCHAR(1000) NULL,
    `status` ENUM('ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
    `uploadedById` VARCHAR(191) NOT NULL,
    `archivedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `client_documents_storageKey_key`(`storageKey`),
    INDEX `client_documents_officeId_idx`(`officeId`),
    INDEX `client_documents_officeId_clientId_idx`(`officeId`, `clientId`),
    INDEX `client_documents_officeId_category_idx`(`officeId`, `category`),
    INDEX `client_documents_officeId_status_idx`(`officeId`, `status`),
    INDEX `client_documents_officeId_financialYear_idx`(`officeId`, `financialYear`),
    INDEX `client_documents_officeId_expiryDate_idx`(`officeId`, `expiryDate`),
    INDEX `client_documents_officeId_status_expiryDate_idx`(`officeId`, `status`, `expiryDate`),
    INDEX `client_documents_clientId_idx`(`clientId`),
    INDEX `client_documents_uploadedById_idx`(`uploadedById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `client_document_requests` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NOT NULL,
    `documentName` VARCHAR(180) NOT NULL,
    `category` ENUM('PAN_CARD', 'AADHAAR', 'GST_CERTIFICATE', 'ITR_ACKNOWLEDGEMENT', 'BANK_STATEMENT', 'FORM_16', 'TDS_CERTIFICATE', 'BUSINESS_REGISTRATION', 'ADDRESS_PROOF', 'OTHER') NOT NULL,
    `description` VARCHAR(1000) NULL,
    `requestedById` VARCHAR(191) NOT NULL,
    `dueDate` DATETIME(3) NULL,
    `status` ENUM('REQUESTED', 'RECEIVED', 'CANCELLED') NOT NULL DEFAULT 'REQUESTED',
    `receivedDocumentId` VARCHAR(191) NULL,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `client_document_requests_officeId_idx`(`officeId`),
    INDEX `client_document_requests_officeId_clientId_idx`(`officeId`, `clientId`),
    INDEX `client_document_requests_officeId_status_idx`(`officeId`, `status`),
    INDEX `client_document_requests_officeId_dueDate_idx`(`officeId`, `dueDate`),
    INDEX `client_document_requests_officeId_status_dueDate_idx`(`officeId`, `status`, `dueDate`),
    INDEX `client_document_requests_clientId_idx`(`clientId`),
    INDEX `client_document_requests_requestedById_idx`(`requestedById`),
    INDEX `client_document_requests_receivedDocumentId_idx`(`receivedDocumentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reminders` (
    `id` VARCHAR(191) NOT NULL,
    `officeId` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NULL,
    `title` VARCHAR(180) NOT NULL,
    `description` VARCHAR(1000) NULL,
    `followUpNotes` VARCHAR(2000) NULL,
    `reminderType` ENUM('GENERAL', 'CLIENT_FOLLOW_UP', 'DOCUMENT_PENDING', 'GST_DEADLINE', 'ITR_DEADLINE', 'SERVICE_DEADLINE', 'PAYMENT_FOLLOW_UP', 'OTHER') NOT NULL DEFAULT 'GENERAL',
    `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
    `dueAt` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `assignedToId` VARCHAR(191) NULL,
    `createdById` VARCHAR(191) NOT NULL,
    `completedAt` DATETIME(3) NULL,
    `completedById` VARCHAR(191) NULL,
    `gstReturnId` VARCHAR(191) NULL,
    `incomeTaxReturnId` VARCHAR(191) NULL,
    `clientServiceId` VARCHAR(191) NULL,
    `documentRequestId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `reminders_officeId_idx`(`officeId`),
    INDEX `reminders_officeId_status_idx`(`officeId`, `status`),
    INDEX `reminders_officeId_dueAt_idx`(`officeId`, `dueAt`),
    INDEX `reminders_officeId_status_dueAt_idx`(`officeId`, `status`, `dueAt`),
    INDEX `reminders_officeId_priority_idx`(`officeId`, `priority`),
    INDEX `reminders_officeId_reminderType_idx`(`officeId`, `reminderType`),
    INDEX `reminders_officeId_assignedToId_idx`(`officeId`, `assignedToId`),
    INDEX `reminders_officeId_clientId_idx`(`officeId`, `clientId`),
    INDEX `reminders_gstReturnId_idx`(`gstReturnId`),
    INDEX `reminders_incomeTaxReturnId_idx`(`incomeTaxReturnId`),
    INDEX `reminders_clientServiceId_idx`(`clientServiceId`),
    INDEX `reminders_documentRequestId_idx`(`documentRequestId`),
    INDEX `reminders_createdById_idx`(`createdById`),
    INDEX `reminders_completedById_idx`(`completedById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `client_documents` ADD CONSTRAINT `client_documents_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_documents` ADD CONSTRAINT `client_documents_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_documents` ADD CONSTRAINT `client_documents_uploadedById_fkey` FOREIGN KEY (`uploadedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_document_requests` ADD CONSTRAINT `client_document_requests_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_document_requests` ADD CONSTRAINT `client_document_requests_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_document_requests` ADD CONSTRAINT `client_document_requests_requestedById_fkey` FOREIGN KEY (`requestedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_document_requests` ADD CONSTRAINT `client_document_requests_receivedDocumentId_fkey` FOREIGN KEY (`receivedDocumentId`) REFERENCES `client_documents`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_officeId_fkey` FOREIGN KEY (`officeId`) REFERENCES `offices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_completedById_fkey` FOREIGN KEY (`completedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_gstReturnId_fkey` FOREIGN KEY (`gstReturnId`) REFERENCES `gst_returns`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_incomeTaxReturnId_fkey` FOREIGN KEY (`incomeTaxReturnId`) REFERENCES `income_tax_returns`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_clientServiceId_fkey` FOREIGN KEY (`clientServiceId`) REFERENCES `client_services`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_documentRequestId_fkey` FOREIGN KEY (`documentRequestId`) REFERENCES `client_document_requests`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
