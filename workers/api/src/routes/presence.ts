import { Hono } from 'hono'
import type { Env } from '../index'
import { requireAuth } from './_auth'
import { enrichMany } from './_discord'

const presence = new Hono<{ Bindings: Env }>()

// Онлайн = heartbeat был не дальше 2 минут назад. Фронт шлёт пинг раз в 45 сек.
const ONLINE_SECONDS = 120

function seenMs(value: any): number {
  return Date.parse(String(value || '').replace(' ', 'T') + 'Z') || 0
}

// POST /guilds/:guildId/presence/ping - отметить сессию активной
presence.post('/:guildId/presence/ping', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await requireAuth(c, c.env, guildId)
  if (!who) return c.json({ error: 'Forbidden' }, 403)

  const discordId = who.discord_id || (who.role === 'owner' ? 'owner' : '')
  if (!discordId) return c.json({ error: 'Forbidden' }, 403)

  // Онлайн держится 120 сек, а фронт пингует каждые 45 — писать в D1 на
  // каждый пинг незачем: это быстро съедает дневной лимит строк.
  const existing = await c.env.DB.prepare(
    'SELECT last_seen, last_role FROM user_presence WHERE guild_id = ? AND discord_id = ?'
  ).bind(guildId, discordId).first<{ last_seen: string; last_role: string }>()
  if (existing && existing.last_role === who.role &&
      Date.now() - seenMs(existing.last_seen) < 60_000) {
    return c.json({ ok: true })
  }

  try {
    await c.env.DB.prepare(
      `INSERT INTO user_presence (guild_id, discord_id, last_seen, last_role)
       VALUES (?, ?, CURRENT_TIMESTAMP, ?)
       ON CONFLICT(guild_id, discord_id) DO UPDATE SET
         last_seen = CURRENT_TIMESTAMP, last_role = excluded.last_role`
    ).bind(guildId, discordId, who.role).run()
  } catch { /* лимит D1 не должен ломать сам факт просмотра панели */ }

  return c.json({ ok: true })
})

// GET /guilds/:guildId/presence - кто в сети/недавно был (админ и овнер)
presence.get('/:guildId/presence', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await requireAuth(c, c.env, guildId)
  if (!who || (!who.isBot && who.role !== 'owner' && who.role !== 'admin')) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const limit = Math.min(parseInt(c.req.query('limit') || '200', 10) || 200, 500)
  const result = await c.env.DB.prepare(
    `SELECT p.discord_id, p.last_seen, p.last_role, u.static, u.discord_username
     FROM user_presence p
     LEFT JOIN users u ON u.discord_id = p.discord_id AND u.guild_id = p.guild_id
     WHERE p.guild_id = ?
     ORDER BY p.last_seen DESC
     LIMIT ?`
  ).bind(guildId, limit).all()

  const now = Date.now()
  const rows = await enrichMany(c.env, result.results as any[], 'discord_id')
  const users = rows.map((r: any) => ({
    ...r,
    online: now - seenMs(r.last_seen) <= ONLINE_SECONDS * 1000,
  }))

  return c.json({
    users,
    online_count: users.filter((u: any) => u.online).length,
    online_seconds: ONLINE_SECONDS,
    server_time: new Date(now).toISOString(),
  })
})

export const presenceRoutes = presence
