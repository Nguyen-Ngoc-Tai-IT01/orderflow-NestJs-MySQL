ALTER TABLE menu_items
  ADD COLUMN food_group VARCHAR(20) NULL AFTER category;

UPDATE menu_items
SET food_group = 'Món chính'
WHERE category = 'Món ăn' AND is_combo = 0;

UPDATE menu_items
SET food_group = 'Món ngọt'
WHERE category = 'Món ăn'
  AND is_combo = 0
  AND LOWER(name) REGEXP 'bánh kem|bánh ngọt|tiramisu|xu kem|chè|flan|pudding|kem|cookie|mousse|rau câu|sữa chua';
