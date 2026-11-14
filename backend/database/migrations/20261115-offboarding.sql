CREATE TABLE IF NOT EXISTS `offboarding_exit_requests` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeId` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `requestedBy` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `lastWorkingDay` date NOT NULL,
  `reason` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING_APPROVAL',
  `clearanceChecklist` json DEFAULT NULL,
  `finalSettlement` json DEFAULT NULL,
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `offboarding_employee_idx` (`employeeId`),
  CONSTRAINT `offboarding_employee_fk` FOREIGN KEY (`employeeId`) REFERENCES `employee_information_employees` (`id`),
  CONSTRAINT `offboarding_requester_fk` FOREIGN KEY (`requestedBy`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
