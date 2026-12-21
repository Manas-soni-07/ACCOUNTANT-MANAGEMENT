-- Safe additive migration for Document Requirement Checklist
-- Appends NOT_APPLICABLE at the END of client_document_requests.status ENUM
-- (preserves existing MySQL/TiDB enum ordinals: 1=REQUESTED, 2=RECEIVED, 3=CANCELLED)
-- Adds optional nullable templateType column and index

ALTER TABLE `client_document_requests`
  MODIFY COLUMN `status` ENUM('REQUESTED', 'RECEIVED', 'CANCELLED', 'NOT_APPLICABLE') NOT NULL DEFAULT 'REQUESTED';

ALTER TABLE `client_document_requests`
  ADD COLUMN `templateType` VARCHAR(60) NULL;

CREATE INDEX `client_document_requests_officeId_clientId_templateType_idx`
  ON `client_document_requests`(`officeId`, `clientId`, `templateType`);
