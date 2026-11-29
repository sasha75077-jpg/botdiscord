// Локальный API только для блока «кто в сети».
// Пишет в bot.db (источник правды) и не расходует дневной лимит записи D1.
// Остальные запросы панели по-прежнему идут в Worker API.
//
// Запуск: node local-api/server.mjs   (порт 8788, слушает только 127.0.0.1)
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function dotenv() {
  const out = {}
  const file = path.join(root, '.env')
  if (!fs.existsSync(file)) return out
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (!m) continue
    out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
  }
  return out
}

const env = { ...dotenv(), ...process.env }
const PORT = Number(env.LOCAL_PRESENCE_PORT || 8788)
const DB_PATH = path.resolve(root, env.LOCAL_BOT_DB || 'bot.db')
const API_URL = (env.PANEL_API_URL || 'https://melancholia-api.sasha75077.workers.dev').replace(/\/$/, '')
const DISCORD_API = 'https://discord.com/api/v10'
const BOT_TOKEN = env.DISCORD_TOKEN || ''
const ONLINE_SECONDS = 15 * 60

const ALLOWED_ORIGINS = [
  'https://sasha75077-jpg.github.io',
  'https://melancholia-panel.sasha75077.workers.dev',
  'https://botdiscord-87a.pages.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]

const db = new DatabaseSync(DB_PATH)
db.exec(`
  CREATE TABLE IF NOT EXISTS presence (
    guild_id   TEXT NOT NULL,
    discord_id TEXT NOT NULL,
    last_seen  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_role  TEXT,
    PRIMARY KEY (guild_id, discord_id)
  )
`)

function json(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 64 * 1024) break
  }
  try { return raw ? JSON.parse(raw) : {} } catch { return {} }
}

// Проверяем JWT через Worker: у него есть SECRET_KEY, локально его дублировать не надо.
async function who(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) return null
  try {
    const r = await fetch(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

function seenMs(value) {
  return Date.parse(String(value || '').replace(' ', 'T') + 'Z') || 0
}

async function enrich(discordId) {
  const fallback = { id: discordId, username: null, avatar: null }
  if (!BOT_TOKEN) return fallback
  try {
    const r = await fetch(`${DISCORD_API}/users/${discordId}`, {
      headers: { Authorization: `Bot ${BOT_TOKEN}` },
    })
    if (!r.ok) return fallback
    const u = await r.json()
    return {
      id: discordId,
      username: u.discriminator && u.discriminator !== '0'
        ? `${u.username}#${u.discriminator}` : u.username,
      avatar: u.avatar
        ? `https://cdn.discordapp.com/avatars/${discordId}/${u.avatar}.png?size=128`
        : null,
    }
  } catch {
    return fallback
  }
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || ''
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    res.setHeader('Access-Control-Max-Age', '86400')
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
  const pathname = url.pathname

  if (pathname === '/health' && req.method === 'GET') {
    return json(res, 200, { ok: true, db: DB_PATH, online_seconds: ONLINE_SECONDS })
  }

  const ping = /^\/guilds\/([^/]+)\/presence\/ping$/.exec(pathname)
  if (ping && req.method === 'POST') {
    const user = await who(req)
    if (!user) return json(res, 403, { error: 'Forbidden' })
    const guildId = ping[1]
    const discordId = user.discord_id || (user.role === 'owner' ? 'owner' : '')
    if (!discordId) return json(res, 403, { error: 'Forbidden' })
    db.prepare(`
      INSERT INTO presence (guild_id, discord_id, last_seen, last_role)
      VALUES (?, ?, datetime('now'), ?)
      ON CONFLICT(guild_id, discord_id) DO UPDATE SET
        last_seen = datetime('now'), last_role = excluded.last_role
    `).run(guildId, discordId, user.role || 'user')
    return json(res, 200, { ok: true })
  }

  const list = /^\/guilds\/([^/]+)\/presence$/.exec(pathname)
  if (list && req.method === 'GET') {
    const user = await who(req)
    if (!user || (!['owner', 'admin'].includes(user.role))) {
      return json(res, 403, { error: 'Forbidden' })
    }
    const guildId = list[1]
    const limit = Math.min(Number(url.searchParams.get('limit')) || 200, 500)
    const rows = db.prepare(
      `SELECT discord_id, last_seen, last_role FROM presence
       WHERE guild_id = ? ORDER BY last_seen DESC LIMIT ?`
    ).all(guildId, limit)
    const now = Date.now()
    const users = await Promise.all(rows.map(async (r) => ({
      ...r,
      ...(await enrich(r.discord_id)),
      online: now - seenMs(r.last_seen) <= ONLINE_SECONDS * 1000,
    })))
    return json(res, 200, {
      users,
      online_count: users.filter((u) => u.online).length,
      online_seconds: ONLINE_SECONDS,
      server_time: new Date(now).toISOString(),
    })
  }

  return json(res, 404, { error: 'Not found' })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[presence-api] listening on http://127.0.0.1:${PORT} -> ${DB_PATH}`)
})
