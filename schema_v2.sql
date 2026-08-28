-- SINOOR // schema_v2.sql
-- پاشکەوتی گەورەکردنی سیستم: 2FA, refresh tokens, audit log, comments,
-- notifications, scope management, duplicate detection (pg_trgm)
-- ڕایبگرە بە: psql "$DATABASE_URL" -f schema_v2.sql

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ================= 2FA (TOTP) =================
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT false;

-- ================= REFRESH TOKENS =================
-- تۆکنی access کورتخایەنە (١٥ خولەک)، تۆکنی refresh درێژخایەن (٣٠ ڕۆژ) کە
-- هەشکراو هەڵدەگیرێت (نەک بە دەقی پاک) و هەر جار بەکارهاتنی rotate دەبێت.
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL,
  revoked     BOOLEAN NOT NULL DEFAULT false,
  replaced_by UUID REFERENCES refresh_tokens(id),
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);

-- ================= AUDIT LOG =================
-- هەموو کردارێکی ئەدمین لێرە تۆمار دەکرێت — کێ چیی کرد، لەسەر چی، کەی
CREATE TABLE IF NOT EXISTS audit_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_name  TEXT NOT NULL,
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  before_data JSONB,
  after_data  JSONB,
  ip_address  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC);

-- ================= COMMENTS (report discussion thread) =================
CREATE TABLE IF NOT EXISTS report_comments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id   UUID NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  author_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_comments_report ON report_comments(report_id);

-- ================= NOTIFICATIONS =================
CREATE TABLE IF NOT EXISTS notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  message     TEXT NOT NULL,
  entity_id   TEXT,
  read        BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read);

-- ================= PROGRAM SCOPE (was hardcoded in the frontend) =================
CREATE TABLE IF NOT EXISTS program_scope (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        TEXT NOT NULL CHECK (kind IN ('in_scope', 'out_of_scope')),
  target      TEXT NOT NULL,
  description TEXT,
  sort_order  INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- داتای سەرەتایی — هەمان ئەوەی پێشتر لە فرۆنتێنددا هارکۆدکرابوو
INSERT INTO program_scope (kind, target, description, sort_order)
SELECT * FROM (VALUES
  ('in_scope', '*.sinoor-example.com', 'تەواوی سەبدۆمەینەکانی تۆڕی سەرەکی', 1),
  ('in_scope', 'api.sinoor-example.com', 'APIی گشتی — v1 و v2', 2),
  ('in_scope', 'Mobile App (iOS / Android)', 'وەشانی گشتی لە فرۆشگاکاندا', 3),
  ('out_of_scope', 'staging.*', 'ژینگەی ستەیجینگ و ناوخۆیی', 1),
  ('out_of_scope', 'DDoS', 'پاڵنانی هێزی کارگیراو بە هەر شێوازێک', 2),
  ('out_of_scope', 'Social Engineering', 'ئەنجینیەری کۆمەڵایەتی و فیشینگی دژی کارمەندان', 3)
) AS seed(kind, target, description, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM program_scope);

-- ================= DUPLICATE DETECTION =================
CREATE INDEX IF NOT EXISTS idx_reports_title_trgm ON reports USING gin (title gin_trgm_ops);
