ALTER TABLE orders
  ADD COLUMN subtotal_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN promotion_summary TEXT NULL,
  ADD COLUMN gift_description TEXT NULL,
  ADD COLUMN voucher_code VARCHAR(24) NULL;

CREATE TABLE promotions (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description TEXT NULL,
  type ENUM('MENU_DISCOUNT','POINT_REDEMPTION','ORDER_GIFT') NOT NULL,
  target ENUM('ALL','FOOD','DRINK','COMBO') NULL,
  discount_percent INT UNSIGNED NULL,
  points_cost INT UNSIGNED NULL,
  reward_discount_percent INT UNSIGNED NULL,
  minimum_amount DECIMAL(12,2) NULL,
  gift_description VARCHAR(180) NULL,
  start_at DATETIME NOT NULL,
  end_at DATETIME NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
    ON UPDATE CURRENT_TIMESTAMP(6),
  INDEX IDX_promotions_type_active (type, is_active),
  INDEX IDX_promotions_schedule (start_at, end_at)
);

CREATE TABLE member_vouchers (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  code VARCHAR(24) NOT NULL UNIQUE,
  promotion_id VARCHAR(36) NOT NULL,
  customer_id VARCHAR(36) NOT NULL,
  points_spent INT UNSIGNED NOT NULL,
  discount_percent INT UNSIGNED NOT NULL,
  status ENUM('AVAILABLE','USED') NOT NULL DEFAULT 'AVAILABLE',
  used_order_id VARCHAR(36) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  INDEX IDX_member_vouchers_promotion (promotion_id),
  INDEX IDX_member_vouchers_customer (customer_id),
  INDEX IDX_member_vouchers_used_order (used_order_id)
);
