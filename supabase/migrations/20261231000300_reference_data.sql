-- HK Bookstore Atlas — Stage 1
-- 20261231000300_reference_data.sql
-- Controlled category dictionary. Kept in a migration (not only seed.sql) so
-- that every provisioned database — local or hosted — has the dictionary.

insert into public.categories (code, name_zh, name_en, sort_order)
values
  ('GENERAL', '綜合書店', 'General Bookstore', 10),
  ('INDEPENDENT', '獨立書店', 'Independent Bookstore', 20),
  ('SECOND_HAND', '二手書店', 'Second-hand Bookstore', 30),
  ('FOREIGN_LANGUAGE', '外文書店', 'Foreign-language Bookstore', 40),
  ('ACADEMIC', '學術書店', 'Academic Bookstore', 50),
  ('ART_DESIGN', '藝術設計', 'Art & Design', 60),
  ('PHOTOGRAPHY', '攝影', 'Photography', 70),
  ('CHILDREN', '兒童書店', 'Children''s Bookstore', 80),
  ('COMIC', '漫畫店', 'Comics', 90),
  ('RELIGIOUS', '宗教書店', 'Religious Bookstore', 100),
  ('RARE_BOOKS', '珍稀古籍', 'Rare Books', 110),
  ('USED_COLLECTIBLES', '舊物收藏', 'Used & Collectibles', 120),
  ('ONLINE_WITH_PHYSICAL_STORE', '線上線下書店', 'Online with Physical Store', 130)
on conflict (code) do update
set
  name_zh = excluded.name_zh,
  name_en = excluded.name_en,
  sort_order = excluded.sort_order;
