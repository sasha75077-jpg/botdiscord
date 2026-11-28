-- Панель приглашения в семью: текст и картинка задаются на сайте.
-- Пересоздаём таблицу, чтобы снять старый CHECK(panel_type IN ('admin_hub','profile')).
CREATE TABLE IF NOT EXISTS panel_tasks_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    panel_type TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    title TEXT,
    description TEXT,
    image_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'done', 'error')),
    result TEXT,
    created_by TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (guild_id) REFERENCES guilds(guild_id) ON DELETE CASCADE
);

INSERT INTO panel_tasks_new
    (id, guild_id, panel_type, channel_id, status, result, created_by, created_at, updated_at)
SELECT id, guild_id, panel_type, channel_id, status, result, created_by, created_at, updated_at
FROM panel_tasks;

DROP TABLE panel_tasks;
ALTER TABLE panel_tasks_new RENAME TO panel_tasks;

CREATE INDEX IF NOT EXISTS idx_panel_tasks_pending ON panel_tasks(status, id) WHERE status = 'pending';
