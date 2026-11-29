-- Migration 0020: полноценные повышения на сайте
-- Источник истины — bot.db; D1 хранит зеркало отчётов, прогресс и засчитанные контракты.

ALTER TABLE users ADD COLUMN current_rank_id INTEGER;
ALTER TABLE users ADD COLUMN family_total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN tuning_total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN surname_changed INTEGER NOT NULL DEFAULT 0;

ALTER TABLE promotion_reports ADD COLUMN system_type TEXT NOT NULL DEFAULT 'main';
ALTER TABLE promotion_reports ADD COLUMN from_rank_id INTEGER;
ALTER TABLE promotion_reports ADD COLUMN to_rank_id INTEGER;
ALTER TABLE promotion_reports ADD COLUMN taken_by TEXT;
ALTER TABLE promotion_reports ADD COLUMN reviewed_by TEXT;
ALTER TABLE promotion_reports ADD COLUMN reviewed_at DATETIME;
ALTER TABLE promotion_reports ADD COLUMN decision TEXT;
ALTER TABLE promotion_reports ADD COLUMN have_family INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotion_reports ADD COLUMN need_family INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotion_reports ADD COLUMN have_personal INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotion_reports ADD COLUMN need_personal INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotion_reports ADD COLUMN contracts_json TEXT;
-- 1 = решение принято на сайте, бот ещё не применил его в Discord
ALTER TABLE promotion_reports ADD COLUMN pending_bot_sync INTEGER NOT NULL DEFAULT 0;

ALTER TABLE rank_requirements_alt ADD COLUMN require_surname_change INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS promotion_credits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  external_id TEXT,
  credit_day TEXT NOT NULL,
  credit_kind TEXT NOT NULL,
  contract_type TEXT NOT NULL,
  contract_id INTEGER,
  voided INTEGER NOT NULL DEFAULT 0,
  voided_reason TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(guild_id, contract_id, credit_kind)
);
CREATE INDEX IF NOT EXISTS idx_promo_credits_user ON promotion_credits(guild_id, discord_id, voided);
CREATE INDEX IF NOT EXISTS idx_promo_reports_status ON promotion_reports(guild_id, status);
