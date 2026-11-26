ALTER TABLE orders
  ADD COLUMN order_type ENUM('Dine-in', 'Takeaway', 'Delivery') NOT NULL DEFAULT 'Dine-in',
  ADD COLUMN payment_status ENUM('UNPAID', 'PAID') NOT NULL DEFAULT 'UNPAID',
  ADD COLUMN payment_method ENUM('CASH', 'TRANSFER', 'CARD') NULL;
