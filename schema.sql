-- SINOOR // schema.sql
-- ڕایبگرە بە: psql "$DATABASE_URL" -f schema.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username      TEXT UNIQUE NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'researcher' CHECK (role IN ('researcher', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reports (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id     TEXT UNIQUE NOT NULL,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  target        TEXT NOT NULL,
  severity      TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low', 'info')),
  description   TEXT NOT NULL,
  steps         TEXT,
  status        TEXT NOT NULL DEFAULT 'submitted'
                  CHECK (status IN ('submitted', 'triaging', 'accepted', 'resolved', 'rejected')),
  reward_iqd    INTEGER NOT NULL DEFAULT 0,
  points        INTEGER NOT NULL DEFAULT 0,
  admin_note    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reports_user_id ON reports(user_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);

-- خشتەی گۆڕانی خۆکار بۆ updated_at
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_reports_updated_at ON reports;
CREATE TRIGGER trg_reports_updated_at
  BEFORE UPDATE ON reports
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- View بۆ لیستی پێشەنگان: تەنها خاڵی ڕاپۆرتە پەسەندکراو/چارەسەرکراوەکان دەژمێرێت
CREATE OR REPLACE VIEW leaderboard AS
SELECT
  u.id                                              AS user_id,
  u.username,
  COALESCE(SUM(r.points), 0)::INT                   AS points,
  COALESCE(SUM(r.reward_iqd), 0)::INT                AS total_reward_iqd,
  COUNT(r.id)::INT                                  AS report_count
FROM users u
LEFT JOIN reports r
  ON r.user_id = u.id AND r.status IN ('accepted', 'resolved')
WHERE u.role = 'researcher'
GROUP BY u.id, u.username
ORDER BY points DESC;
