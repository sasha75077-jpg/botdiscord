-- Журнал действий панели (решения премий, удаление/отклонение контрактов)
CREATE TABLE IF NOT EXISTS action_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    actor_discord_id TEXT,
    actor_username TEXT,
    reason TEXT,
    details TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_action_logs_guild ON action_logs(guild_id, created_at);

-- Удалённый контракт остаётся записью с причиной, но не участвует в расчётах.
ALTER TABLE contracts ADD COLUMN deleted_at DATETIME;
ALTER TABLE contracts ADD COLUMN delete_reason TEXT;
ALTER TABLE contracts ADD COLUMN reject_reason TEXT;
