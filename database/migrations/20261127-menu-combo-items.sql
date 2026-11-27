CREATE TABLE menu_combo_items (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  combo_menu_id VARCHAR(36) NOT NULL,
  menu_item_id VARCHAR(36) NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 1,
  UNIQUE KEY UQ_menu_combo_component (combo_menu_id, menu_item_id),
  INDEX IDX_menu_combo_items_menu_item (menu_item_id),
  CONSTRAINT FK_menu_combo_items_combo
    FOREIGN KEY (combo_menu_id) REFERENCES menu_items(id) ON DELETE CASCADE,
  CONSTRAINT FK_menu_combo_items_component
    FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE RESTRICT
);
