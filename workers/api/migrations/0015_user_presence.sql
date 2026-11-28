-- Активные сессии панели: обновляются heartbeat-ом авторизованной страницы.
-- Считается онлайн, если last_seen не старше 2 минут.
CREATE TABLE IF NOT EXISTS user_presence (
    guild_id TEXT NOT NULL,
    discord_id TEXT NOT NULL,
    last_seen DATETIME NOT NULL,
    last_role TEXT,
    PRIMARY KEY (guild_id, discord_id)
);
CREATE INDEX IF NOT EXISTS idx_user_presence_guild_seen ON user_presence(guild_id, last_seen);
