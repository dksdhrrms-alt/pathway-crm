-- ============================================================
-- Directory of staff — name + title + email + phone + birthday.
--
-- Added 2026-12-09 for the in-app Directory menu. Admin-tier users
-- can add / edit / delete; everyone can view. A daily cron
-- (/api/cron/birthday-wish, 8 AM US Central) looks up today's
-- birthdays here and fires a "wish them a happy birthday" email
-- to all other active entries.
--
-- Birthday is stored as separate month + day ints (no year), on
-- purpose:
--   · the cron only needs month+day to match today,
--   · leaving out year avoids leaking age.
--
-- "Leaving the company" is modelled as a soft delete via `active`
-- so historical birthday emails and reports can still tie back to
-- the person. Hard-delete UI also exists for mistaken entries.
-- ============================================================

CREATE TABLE IF NOT EXISTS directory_entries (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name  text        NOT NULL,
  last_name   text        NOT NULL,
  title       text,
  email       text,
  phone       text,
  birth_month int         CHECK (birth_month BETWEEN 1 AND 12),
  birth_day   int         CHECK (birth_day   BETWEEN 1 AND 31),
  active      boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_directory_birthday
  ON directory_entries (birth_month, birth_day) WHERE active;
CREATE INDEX IF NOT EXISTS idx_directory_active
  ON directory_entries (active, last_name);

ALTER TABLE directory_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS directory_all ON directory_entries;
CREATE POLICY directory_all ON directory_entries FOR ALL USING (true) WITH CHECK (true);

-- Seed with 2026 Pathway roster. BioMatrix tab in the source file
-- had no birthday column, so it is not seeded here — Admins can add
-- those rows later through the Directory UI.
INSERT INTO directory_entries (first_name, last_name, title, email, phone, birth_month, birth_day) VALUES
  ('Andrew','Brown',   'Technical Services Manager – Monogastric',    'andrew.brown@pathway-intermediates.com', '(205) 861-4066',   NULL, NULL),
  ('Billy','Conquest', 'National Account Manager – Poultry',          'billy.conquest@pathway-intermediates.com','(256) 595-4860',  2, 28),
  ('Brad','Bunnett',   'Director of Ruminant Sales',                  'brad.bunnett@pathway-intermediates.com', '(214) 755-6885',   3, 23),
  ('Dave','Ahn',       'Administrative Manager',                      'dave.ahn@pathway-intermediates.com',     '(224) 651-5876',   9, 28),
  ('Edwin','Na',       'Product Manager',                             'edwin.na@pathway-intermediates.com',     '(763) 303-1895',   3, 20),
  ('Eric','Kwon',      'CEO',                                         'eric.kwon@pathway-intermediates.com',    '(515) 823-8068',  11, 23),
  ('Jacob','Leopold',  'National Account Manager – Poultry',          'jacob.leopold@pathway-intermediates.com','(512) 674-5045', 10, 20),
  ('Jake','Lee',       'National Account Manager – Swine',            'jake.lee@pathway-intermediates.com',     '(217) 202-6254',  12,  7),
  ('Jason','Quick',    'Director of Monogastric Sales',               'jason.quick@pathway-intermediates.com',  '(931) 332-2143',   5, 20),
  ('Jeff','Harding',   'Senior National Account Manager – Ruminant',  'jeff.harding@pathway-intermediates.com', '(814) 880-0087',   4, 15),
  ('Kyle','Ackerman',  'Ruminant Account Manager',                    'kyle.ackerman@pathway-intermediates.com','(208) 421-3908',   6, 25),
  ('Patty','Rodel',    'Brand Marketing Manager',                     'patty.rodel@pathway-intermediates.com',  '(952) 277-9820',   3, 15),
  ('Shanshan','Wang',  'Customer Service & Logistics Coordinator',    's.wang@pathway-intermediates.com',       NULL,               1,  3),
  ('Yoly','Jimenez',   'Regional Manager – LATAM',                    'yoly.jimenez@pathway-intermediates.com', '+57 311 664 3996', NULL, NULL)
ON CONFLICT DO NOTHING;
