CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gas_type TEXT NOT NULL,
  size_kg INTEGER NOT NULL,
  selling_price REAL NOT NULL DEFAULT 0,
  cost_price REAL NOT NULL DEFAULT 0,
  UNIQUE (gas_type, size_kg)
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_customers_name ON customers (name);
CREATE INDEX IF NOT EXISTS ix_customers_phone ON customers (phone);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  order_date TEXT NOT NULL,
  qty_4kg INTEGER NOT NULL DEFAULT 0,
  qty_12kg INTEGER NOT NULL DEFAULT 0,
  qty_17kg INTEGER NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  total_cost REAL NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_orders_customer_id ON orders (customer_id);
CREATE INDEX IF NOT EXISTS ix_orders_order_date ON orders (order_date);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_selling_price REAL NOT NULL DEFAULT 0,
  unit_cost_price REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_order_items_order_id ON order_items (order_id);
CREATE INDEX IF NOT EXISTS ix_order_items_product_id ON order_items (product_id);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_key TEXT NOT NULL UNIQUE,
  sent_at TEXT NOT NULL,
  sender TEXT,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_whatsapp_messages_sent_at ON whatsapp_messages (sent_at);

INSERT OR IGNORE INTO products (gas_type, size_kg) VALUES
  ('Total', 12),
  ('Total', 17),
  ('Indian', 5),
  ('Bharath', 5),
  ('HP', 5),
  ('Indian', 19),
  ('Bharath', 19),
  ('HP', 19);
