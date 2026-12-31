-- Configuración, saldos y catálogo: un agregado pequeño, bloqueado al escribir.
-- Las operaciones se conservan aparte: historial inmutable desde la aplicación.
CREATE TABLE IF NOT EXISTS workspace (
  id INTEGER PRIMARY KEY CHECK (id=1),
  revision BIGINT NOT NULL DEFAULT 0,
  data JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS operations (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS operations_created_idx ON operations (created_at DESC);
CREATE TABLE IF NOT EXISTS audit (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  action TEXT NOT NULL,
  details JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_usage (
  day DATE PRIMARY KEY,
  requests INTEGER NOT NULL CHECK (requests >= 0)
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  data JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS operations_archive (
  archive_id BIGSERIAL PRIMARY KEY,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reason TEXT NOT NULL,
  id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  data JSONB NOT NULL
);
-- Las liquidaciones de revendedores son independientes de los movimientos de caja e inventario.
CREATE TABLE IF NOT EXISTS reseller_sales (
  id TEXT PRIMARY KEY,
  reseller_id TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL,
  data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS reseller_sales_created_idx ON reseller_sales (created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS reseller_sales_owner_idx ON reseller_sales (reseller_id,created_at DESC,id DESC);

-- Los registros legados conservan NULL; una ficha existente solo puede asignarse una vez.
ALTER TABLE reseller_sales ADD COLUMN IF NOT EXISTS account_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS reseller_sales_account_idx ON reseller_sales (account_id) WHERE account_id IS NOT NULL;

-- Retiros de presupuesto: registro contable del plan, no un movimiento de billetera.
CREATE TABLE IF NOT EXISTS finance_budget_withdrawals (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('salary','guarantees','marketing')),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  spent_on DATE NOT NULL,
  purpose TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Soporte de ventas de revendedores. No participa en caja ni en HQ.
CREATE TABLE IF NOT EXISTS reseller_support (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES reseller_sales(id),
  reseller_id TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL,
  data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS reseller_support_owner_idx ON reseller_support (reseller_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS reseller_support_created_idx ON reseller_support (created_at DESC,id DESC);

-- Security state is independent of sales/backups returned to the browser.
CREATE TABLE IF NOT EXISTS admin_security (
 id INTEGER PRIMARY KEY CHECK (id=1),
 data JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
 bucket TEXT PRIMARY KEY,
 attempts INTEGER NOT NULL CHECK (attempts>=0),
 expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS login_attempts_expiry_idx ON login_attempts(expires_at);
