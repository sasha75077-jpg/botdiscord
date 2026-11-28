import { Hono } from 'hono'
import type { Env } from '../index'
import { writeActionLog } from './_log'

const sync = new Hono<{ Bindings: Env }>()

function checkKey(c: any, env: Env): boolean {
  const key = env.SYNC_SECRET
  const token = (c.req.header('Authorization') || '').substring(7)
  return !!key && token === key
}

function mapStatus(s: string | undefined, extra: Record<string, string> = {}): string {
  const v = (s || 'PENDING').toUpperCase()
  if (v === 'APPROVED' || v === 'ACCEPTED') return 'approved'
  if (v === 'REJECTED') return 'rejected'
  if (extra[v]) return extra[v]
  return 'pending'
}

// POST /guilds/:guildId/applications/sync - upsert заявки по external_id (uuid бота)
sync.post('/:guildId/applications/sync', async (c) => {
  if (!checkKey(c, c.env)) return c.json({ error: 'Forbidden' }, 403)
  const guildId = c.req.param('guildId')
  const body = await c.req.json<{
    external_id: string; discord_id: string; status?: string; reason?: string;
    claimed_by?: string; decided_by?: string; thread_id?: string;
    log_channel_id?: string; log_message_id?: string; answers?: Record<string, string>;
    kick_result?: string; kick_detail?: string; kick_attempted_at?: string;
  }>()
  if (!body.external_id || !body.discord_id) {
    return c.json({ error: 'Missing external_id or discord_id' }, 400)
  }
  const status = mapStatus(body.status, { CLAIMED: 'pending', NEW: 'pending', TAKEN: 'pending' })
  // Бот присылает результат проверки кика отдельно от решения заявки.
  const kick = body.kick_result ? {
    result: String(body.kick_result).slice(0, 64),
    detail: body.kick_detail ? String(body.kick_detail).slice(0, 1000) : null,
    at: body.kick_attempted_at || new Date().toISOString(),
  } : null

  const existing: any = await c.env.DB.prepare(
    'SELECT * FROM applications WHERE external_id = ?'
  ).bind(body.external_id).first()

  if (existing) {
    await c.env.DB.prepare(
      `UPDATE applications SET status = ?, admin_notes = ?,
        claimed_by = COALESCE(?, claimed_by), decided_by = COALESCE(?, decided_by),
        thread_id = COALESCE(?, thread_id),
        log_channel_id = COALESCE(?, log_channel_id),
        log_message_id = COALESCE(?, log_message_id),
        answers = COALESCE(?, answers),
        kick_result = COALESCE(?, kick_result),
        kick_detail = COALESCE(?, kick_detail),
        kick_attempted_at = COALESCE(?, kick_attempted_at),
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).bind(status, body.reason || existing.admin_notes,
      body.claimed_by || null, body.decided_by || null,
      body.thread_id || null, body.log_channel_id || null, body.log_message_id || null,
      body.answers ? JSON.stringify(body.answers) : null,
      kick?.result || null, kick?.detail || null, kick?.at || null,
      existing.id).run()

    if (existing.status !== status && (status === 'approved' || status === 'rejected')) {
      await writeActionLog(c.env, guildId, {
        action: status === 'approved' ? 'application_approved' : 'application_rejected',
        entity_type: 'application',
        entity_id: body.external_id || String(existing.id),
        actor_discord_id: body.decided_by || null,
        reason: body.reason || null,
        details: { source: 'discord_bot' },
      })
    }
    if (kick && !existing.kick_result) {
      await writeActionLog(c.env, guildId, {
        action: 'application_kick',
        entity_type: 'application',
        entity_id: body.external_id || String(existing.id),
        actor_discord_id: body.decided_by || null,
        reason: kick.result,
        details: { detail: kick.detail, attempted_at: kick.at },
      })
    }
    return c.json({ id: existing.id, updated: true })
  }
  const res = await c.env.DB.prepare(
    `INSERT INTO applications
      (external_id, guild_id, discord_id, status, admin_notes, claimed_by, decided_by,
       thread_id, log_channel_id, log_message_id, answers,
       kick_result, kick_detail, kick_attempted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(body.external_id, guildId, body.discord_id, status, body.reason || null,
    body.claimed_by || null, body.decided_by || null,
    body.thread_id || null, body.log_channel_id || null, body.log_message_id || null,
    body.answers ? JSON.stringify(body.answers) : null,
    kick?.result || null, kick?.detail || null, kick?.at || null).run()
  if (kick) {
    await writeActionLog(c.env, guildId, {
      action: 'application_kick',
      entity_type: 'application',
      entity_id: body.external_id || String(res.meta.last_row_id),
      actor_discord_id: body.decided_by || null,
      reason: kick.result,
      details: { detail: kick.detail, attempted_at: kick.at },
    })
  }
  return c.json({ id: res.meta.last_row_id, created: true })
})

// POST /guilds/:guildId/bonus-reports/sync - upsert премии по external_id (report_id бота)
sync.post('/:guildId/bonus-reports/sync', async (c) => {
  if (!checkKey(c, c.env)) return c.json({ error: 'Forbidden' }, 403)
  const guildId = c.req.param('guildId')
  const body = await c.req.json<{
    external_id: string; discord_id: string; amount?: number; status?: string; reason?: string
    week_start?: string; week_end?: string; contracts_json?: string
  }>()
  if (!body.external_id || !body.discord_id) {
    return c.json({ error: 'Missing external_id or discord_id' }, 400)
  }
  const status = mapStatus(body.status, { NEW: 'pending', TAKEN: 'pending' })

  // Неделя: явные поля, иначе из reason вида "YYYY-MM-DD..YYYY-MM-DD"
  let weekStart = (body.week_start || '').trim() || null as string | null
  let weekEnd = (body.week_end || '').trim() || null as string | null
  if ((!weekStart || !weekEnd) && (body.reason || '').includes('..')) {
    const [ws, we] = (body.reason as string).split('..')
    if (/^\d{4}-\d{2}-\d{2}$/.test((ws || '').trim())) weekStart = ws.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test((we || '').trim())) weekEnd = we.trim()
  }
  const contractsJson = body.contracts_json || '[]'

  // external_id вида "site:<id>" - строка создана сайтом, ищем по id
  let existing = null as { id: number } | null
  if (body.external_id.startsWith('site:')) {
    existing = await c.env.DB.prepare(
      'SELECT id FROM bonus_reports WHERE id = ?'
    ).bind(Number(body.external_id.slice(5)) || -1).first<{ id: number }>()
  } else {
    existing = await c.env.DB.prepare(
      'SELECT id FROM bonus_reports WHERE external_id = ?'
    ).bind(body.external_id).first<{ id: number }>()
  }

  if (existing) {
    await c.env.DB.prepare(
      `UPDATE bonus_reports SET amount = ?, status = ?, reason = ?,
        week_start = COALESCE(?, week_start), week_end = COALESCE(?, week_end),
        contracts_json = COALESCE(?, contracts_json),
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).bind(body.amount ?? 0, status, body.reason || null, weekStart, weekEnd, contractsJson, existing.id).run()
    return c.json({ id: existing.id, updated: true })
  }
  const res = await c.env.DB.prepare(
    `INSERT INTO bonus_reports (external_id, guild_id, reporter_discord_id, recipient_discord_id, recipient_nickname, bonus_type, amount, status, reason, week_start, week_end, contracts_json)
     VALUES (?, ?, ?, ?, ?, 'weekly', ?, ?, ?, ?, ?, ?)`
  ).bind(body.external_id, guildId, body.discord_id, body.discord_id, body.discord_id, body.amount ?? 0, status, body.reason || null, weekStart, weekEnd, contractsJson).run()
  return c.json({ id: res.meta.last_row_id, created: true })
})

// POST /guilds/:guildId/promotion-reports/sync - upsert повышения по external_id
sync.post('/:guildId/promotion-reports/sync', async (c) => {
  if (!checkKey(c, c.env)) return c.json({ error: 'Forbidden' }, 403)
  const guildId = c.req.param('guildId')
  const body = await c.req.json<{
    external_id: string; discord_id: string; from_rank?: string; to_rank?: string; status?: string; reason?: string
  }>()
  if (!body.external_id || !body.discord_id) {
    return c.json({ error: 'Missing external_id or discord_id' }, 400)
  }
  const status = mapStatus(body.status, { NEW: 'pending', TAKEN: 'pending' })

  const existing = await c.env.DB.prepare(
    'SELECT id FROM promotion_reports WHERE external_id = ?'
  ).bind(body.external_id).first<{ id: number }>()

  if (existing) {
    await c.env.DB.prepare(
      'UPDATE promotion_reports SET status = ?, reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).bind(status, body.reason || null, existing.id).run()
    return c.json({ id: existing.id, updated: true })
  }
  const res = await c.env.DB.prepare(
    'INSERT INTO promotion_reports (external_id, guild_id, discord_id, from_rank, to_rank, status, reason) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(body.external_id, guildId, body.discord_id, body.from_rank || null, body.to_rank || null, status, body.reason || null).run()
  return c.json({ id: res.meta.last_row_id, created: true })
})

// POST /guilds/:guildId/applications-messages/sync - бот: сообщение из Discord в чат сайта
sync.post('/:guildId/applications-messages/sync', async (c) => {
  if (!checkKey(c, c.env)) return c.json({ error: 'Forbidden' }, 403)
  const guildId = c.req.param('guildId')
  const body = await c.req.json<{ external_id: string; author_discord_id: string; content: string }>()
  const content = (body.content || '').trim().slice(0, 2000)
  if (!body.external_id || !body.author_discord_id || !content) {
    return c.json({ error: 'Missing fields' }, 400)
  }
  const app: any = await c.env.DB.prepare(
    'SELECT * FROM applications WHERE external_id = ? AND guild_id = ?'
  ).bind(body.external_id, guildId).first()
  if (!app) return c.json({ error: 'Application not found' }, 404)

  // Писать могут кандидат, взявший и владелец сервера
  const author = body.author_discord_id
  const privileged = await c.env.DB.prepare(
    "SELECT role FROM permissions WHERE guild_id = ? AND discord_id = ? AND role = 'owner'"
  ).bind(guildId, author).first()
  if (author !== app.discord_id && author !== app.claimed_by && !privileged) {
    return c.json({ error: 'Only taker or candidate may write' }, 403)
  }

  const res = await c.env.DB.prepare(
    'INSERT INTO application_messages (application_id, author_discord_id, content, from_site, delivered_to_discord, delivered_to_site) VALUES (?, ?, ?, 0, 1, 1)'
  ).bind(app.id, author, content).run()
  return c.json({ id: res.meta.last_row_id })
})

export const syncRoutes = sync
