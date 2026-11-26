-- Run once before restarting the NestJS app when the users table already exists.
-- Keep the old enum values temporarily so existing accounts can be remapped safely.
ALTER TABLE `users`
  MODIFY COLUMN `role`
    ENUM('Admin', 'Chef', 'Waiter', 'Manager', 'Employee')
    NOT NULL DEFAULT 'Employee';

-- Chef and Waiter are both represented by the broader Employee role now.
UPDATE `users`
SET `role` = 'Employee'
WHERE `role` IN ('Chef', 'Waiter');

ALTER TABLE `users`
  MODIFY COLUMN `role`
    ENUM('Admin', 'Manager', 'Employee')
    NOT NULL DEFAULT 'Employee';
