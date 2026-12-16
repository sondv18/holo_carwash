// SPDX-License-Identifier: GPL-3.0-or-later
// Migration chỉ THÊM MỚI, không sửa migration đã phát hành. Thời gian lưu mili-giây UTC.
// Bảng nghiệp vụ rửa xe ở 0002, xem docs/02-dac-ta.md mục Dữ liệu.

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '0001_init',
    sql: `
CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','cashier','washer')),
  active INTEGER NOT NULL DEFAULT 1,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  meta_json TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_time ON audit_log(created_at);
`,
  },
  {
    // Bản 0.1: gói theo loại xe, khoang, thợ, hàng chờ xe theo biển số, phiếu xe, thẻ rửa, vật tư, khiếu nại,
    // thu chi, tiền công (docs/02-dac-ta.md)
    name: '0002_carwash_core',
    sql: `
CREATE TABLE services (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT '',
  price_moto INTEGER,
  price_car4 INTEGER,
  price_car7 INTEGER,
  price_large INTEGER,
  minutes INTEGER NOT NULL DEFAULT 20,
  commission_kind TEXT NOT NULL DEFAULT 'percent' CHECK (commission_kind IN ('percent','fixed')),
  commission_value INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE bays (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE staff (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  user_id TEXT REFERENCES users(id),
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  is_washer INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Thợ trong ca và thứ tự gợi ý (xoay tua): turn_seq chỉ tăng, không trùng, không dùng lại.
CREATE TABLE staff_rotation (
  staff_id TEXT PRIMARY KEY REFERENCES staff(id),
  turn_seq INTEGER NOT NULL UNIQUE,
  shift_state TEXT NOT NULL DEFAULT 'off' CHECK (shift_state IN ('off','on','break')),
  changed_at INTEGER NOT NULL
);

CREATE TABLE shifts (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  day TEXT NOT NULL,
  check_in_at INTEGER NOT NULL,
  check_out_at INTEGER,
  break_ms INTEGER NOT NULL DEFAULT 0,
  break_started_at INTEGER
);
CREATE INDEX idx_shifts_staff ON shifts(staff_id, check_in_at);

CREATE TABLE rotation_logs (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  seq_before INTEGER,
  seq_after INTEGER,
  ticket_id TEXT,
  user_id TEXT,
  reason TEXT,
  day TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_rotation_logs_day ON rotation_logs(day, created_at);
CREATE INDEX idx_rotation_logs_ticket ON rotation_logs(ticket_id);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_customers_phone ON customers(phone) WHERE phone <> '';

-- Xe theo biển số chuẩn hóa (BR-01, BR-07)
CREATE TABLE vehicles (
  plate_key TEXT PRIMARY KEY,
  plate TEXT NOT NULL,
  vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('moto','car4','car7','large')),
  note TEXT NOT NULL DEFAULT '',
  customer_id TEXT REFERENCES customers(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_vehicles_customer ON vehicles(customer_id);

-- Phiếu xe: một lượt xe vào tiệm, từ nhận đến giao (BR-13)
CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL,
  paid_day TEXT,
  plate TEXT NOT NULL,
  plate_key TEXT NOT NULL,
  vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('moto','car4','car7','large')),
  vehicle_note TEXT NOT NULL DEFAULT '',
  condition_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','washing','checking','ready','delivered','cancelled')),
  bay_id TEXT REFERENCES bays(id),
  queue_seq INTEGER NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  customer_id TEXT REFERENCES customers(id),
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  card_amount INTEGER NOT NULL DEFAULT 0,
  tip_total INTEGER NOT NULL DEFAULT 0,
  refunded INTEGER NOT NULL DEFAULT 0,
  expected_at INTEGER,
  received_at INTEGER NOT NULL,
  started_at INTEGER,
  ready_at INTEGER,
  called_at INTEGER,
  call_count INTEGER NOT NULL DEFAULT 0,
  delivered_at INTEGER,
  rework_count INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  client_key TEXT NOT NULL UNIQUE,
  deliver_key TEXT UNIQUE,
  created_by TEXT,
  delivered_by TEXT,
  updated_by TEXT,
  updated_at INTEGER NOT NULL,
  cancelled_by TEXT,
  cancelled_at INTEGER,
  cancel_reason TEXT
);
CREATE INDEX idx_tickets_day ON tickets(day, received_at);
CREATE INDEX idx_tickets_paid ON tickets(paid_day);
CREATE INDEX idx_tickets_status ON tickets(status, queue_seq);
CREATE INDEX idx_tickets_plate ON tickets(plate_key, received_at);
CREATE INDEX idx_tickets_customer ON tickets(customer_id);

CREATE TABLE ticket_lines (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  service_id TEXT NOT NULL,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 0,
  commission_kind TEXT NOT NULL DEFAULT 'percent',
  commission_value INTEGER NOT NULL DEFAULT 0,
  extra INTEGER NOT NULL DEFAULT 0,
  consent_way TEXT,
  consent_note TEXT NOT NULL DEFAULT '',
  consent_by TEXT,
  consent_at INTEGER,
  card_id TEXT,
  discount_share INTEGER NOT NULL DEFAULT 0,
  commission INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER,
  removed_by TEXT,
  remove_reason TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ticket_lines_ticket ON ticket_lines(ticket_id);

-- Nhóm thợ làm chung một xe, tỷ lệ chia tiền công (BR-51)
CREATE TABLE ticket_team (
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  share INTEGER NOT NULL,
  commission INTEGER NOT NULL DEFAULT 0,
  revenue INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ticket_id, staff_id)
);
CREATE INDEX idx_ticket_team_staff ON ticket_team(staff_id);

CREATE TABLE ticket_events (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  note TEXT,
  meta_json TEXT,
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ticket_events_ticket ON ticket_events(ticket_id, created_at);

CREATE TABLE ticket_photos (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('in','out')),
  data TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ticket_photos_ticket ON ticket_photos(ticket_id);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('cash','transfer','card')),
  amount INTEGER NOT NULL
);
CREATE INDEX idx_payments_ticket ON payments(ticket_id);

CREATE TABLE ticket_tips (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL,
  amount INTEGER NOT NULL
);
CREATE INDEX idx_ticket_tips_ticket ON ticket_tips(ticket_id);

-- Phiếu điều chỉnh liên kết phiếu đã giao: hoàn tiền (BR-23)
CREATE TABLE ticket_adjustments (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id),
  day TEXT NOT NULL,
  amount INTEGER NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','transfer','card')),
  reason TEXT NOT NULL,
  client_key TEXT NOT NULL UNIQUE,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ticket_adjustments_day ON ticket_adjustments(day);

-- Thẻ rửa trả trước theo biển số (BR-40 đến BR-45)
CREATE TABLE wash_cards (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  plate TEXT NOT NULL,
  plate_key TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  service_id TEXT NOT NULL REFERENCES services(id),
  kind TEXT NOT NULL CHECK (kind IN ('visits','monthly')),
  visits_total INTEGER NOT NULL DEFAULT 0,
  visits_left INTEGER NOT NULL DEFAULT 0,
  valid_from TEXT NOT NULL,
  valid_to TEXT NOT NULL,
  price INTEGER NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','transfer','card')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  customer_id TEXT REFERENCES customers(id),
  note TEXT NOT NULL DEFAULT '',
  client_key TEXT NOT NULL UNIQUE,
  sold_by TEXT,
  sold_at INTEGER NOT NULL,
  sold_day TEXT NOT NULL,
  cancelled_by TEXT,
  cancelled_at INTEGER,
  cancel_day TEXT,
  cancel_reason TEXT,
  refund INTEGER NOT NULL DEFAULT 0,
  refund_method TEXT
);
CREATE INDEX idx_wash_cards_plate ON wash_cards(plate_key);

CREATE TABLE card_uses (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES wash_cards(id),
  ticket_id TEXT NOT NULL REFERENCES tickets(id),
  line_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  day TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (card_id, ticket_id)
);
CREATE INDEX idx_card_uses_day ON card_uses(card_id, day);

-- Hóa chất, vật tư (BR-60)
CREATE TABLE supplies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock INTEGER NOT NULL DEFAULT 0,
  last_cost INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE supply_moves (
  id TEXT PRIMARY KEY,
  supply_id TEXT NOT NULL REFERENCES supplies(id),
  kind TEXT NOT NULL CHECK (kind IN ('in','out','adjust')),
  qty INTEGER NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  ticket_id TEXT,
  day TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_supply_moves ON supply_moves(supply_id, created_at);

-- Khiếu nại (BR-65)
CREATE TABLE complaints (
  id TEXT PRIMARY KEY,
  ticket_id TEXT REFERENCES tickets(id),
  plate TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolution TEXT NOT NULL DEFAULT '',
  day TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  resolved_by TEXT,
  resolved_at INTEGER
);

CREATE TABLE cash_entries (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('in','out')),
  category TEXT NOT NULL,
  amount INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','transfer','card')),
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  deleted_by TEXT,
  deleted_at INTEGER
);
CREATE INDEX idx_cash_entries_day ON cash_entries(day);

CREATE TABLE cash_counts (
  day TEXT PRIMARY KEY,
  counted INTEGER NOT NULL,
  expected INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE payroll_items (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('bonus','penalty','advance','salary')),
  amount INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_payroll_items_day ON payroll_items(day);

CREATE TABLE payroll_periods (
  id TEXT PRIMARY KEY,
  from_day TEXT NOT NULL,
  to_day TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('closed','reopened')),
  closed_by TEXT,
  closed_at INTEGER NOT NULL,
  reopened_by TEXT,
  reopened_at INTEGER,
  reopen_reason TEXT
);

CREATE TABLE staff_salaries (
  staff_id TEXT NOT NULL REFERENCES staff(id),
  from_day TEXT NOT NULL,
  amount INTEGER NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (staff_id, from_day)
);
`,
  },
];
