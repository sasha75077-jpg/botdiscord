-- Активация контрактов: активные записи, завершения и КД.
-- Источник истины — D1. Бот и сайт читают/пишут через Worker API.
CREATE TABLE IF NOT EXISTS contract_activations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    contract_type TEXT NOT NULL,
    scope TEXT NOT NULL CHECK(scope IN ('government', 'personal')),
    discord_id TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed')),
    activated_at TEXT NOT NULL,
    activated_by TEXT NOT NULL,
    completed_at TEXT,
    completed_by TEXT,
    cooldown_until TEXT,
    last_notified_at TEXT,
    notify_count INTEGER NOT NULL DEFAULT 0,
    notified_done INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_contract_activations_guild_status
    ON contract_activations(guild_id, status, cooldown_until);
CREATE INDEX IF NOT EXISTS idx_contract_activations_user
    ON contract_activations(guild_id, discord_id, status);
