import { Hono } from 'hono'
import type { Env } from '../index'
import { getAuth, requireAuth, type Caller } from './_auth'
import { writeActionLog, postLogEmbed } from './_log'

const promos = new Hono<{ Bindings: Env }>()

const RANK: Record<string, number> = { user: 1, recruiter: 2, admin: 3, owner: 4 }

// Семейные: дары моря, металлургия-сдача, товары, ателье. Личные: тюнинг, курьер еды.
// Активация, агитации и добыча в повышение не идут.
const PROMO_CREDIT_TYPES = new Set([
  'дары-моря', 'металлургия-сдача', 'товары', 'ателье', 'тюнинг', 'курьер-еды',
])

function roleOf(caller: Caller | null): string {
  if (!caller) return ''
  if (caller.user_type === 'owner' || caller.role === 'owner') return 'owner'
  return caller.role || 'user'
}

function isStaff(caller: Caller | null, guildId: string): boolean {
  if (!caller) return false
  if (caller.isBot) return true
  const role = roleOf(caller)
  if (role === 'owner') return true
  return (RANK[role] || 0) >= RANK.recruiter && caller.guild_id === guildId
}

async function enrich(env: Env, discordId: string | null | undefined) {
  if (!discordId) return null
  try {
    const r = await fetch(`${env.DISCORD_API_ENDPOINT}/users/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    })
    if (!r.ok) throw new Error('discord')
    const u = await r.json<{ username: string; discriminator?: string; avatar: string | null; global_name?: string }>()
    return {
      id: discordId,
      username: u.global_name || u.username,
      avatar: u.avatar
        ? `https://cdn.discordapp.com/avatars/${discordId}/${u.avatar}.png?size=128`
        : null,
    }
  } catch {
    return { id: discordId, username: null, avatar: null }
  }
}

type RankRow = { id: number; name: string; role_id: string | null; sort_order: number }

async function currentRank(env: Env, guildId: string, discordId: string): Promise<RankRow | null> {
  const rows = (await env.DB.prepare(
    'SELECT id, name, role_id, sort_order FROM ranks WHERE guild_id = ? ORDER BY sort_order ASC'
  ).bind(guildId).all()).results as RankRow[]
  const u: any = await env.DB.prepare(
    'SELECT current_rank_id FROM users WHERE guild_id = ? AND discord_id = ?'
  ).bind(guildId, discordId).first()
  let found = rows.find((r) => r.id === Number(u?.current_rank_id)) || null
  if (!found && env.DISCORD_BOT_TOKEN) {
    try {
      const mr = await fetch(
        `${env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`,
        { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } }
      )
      if (mr.ok) {
        const m = await mr.json<{ roles?: string[] }>()
        const roles = new Set(m.roles || [])
        found = [...rows].reverse().find((r) => !!r.role_id && roles.has(r.role_id)) || null
      }
    } catch { /* ignore */ }
  }
  return found
}

async function userTotals(env: Env, guildId: string, discordId: string) {
  const u: any = await env.DB.prepare(
    `SELECT current_rank_id, family_total, tuning_total, surname_changed
     FROM users WHERE guild_id = ? AND discord_id = ?`
  ).bind(guildId, discordId).first()
  return {
    current_rank_id: u?.current_rank_id ?? null,
    family_total: Number(u?.family_total || 0),
    tuning_total: Number(u?.tuning_total || 0),
    surname_changed: Number(u?.surname_changed || 0),
  }
}

// Очень большие значения в требованиях — это не «надо собрать», а маркер
// «ранг выдаёт только администратор» (роль ставится в Discord вручную).
function isAdminOnly(value: unknown): boolean {
  const n = Number(value || 0)
  return Number.isFinite(n) && n > 1_000_000
}

function reqOrNull(value: unknown): number | null {
  return isAdminOnly(value) ? null : (value === undefined || value === null ? null : Number(value))
}

async function progress(env: Env, guildId: string, discordId: string) {
  const ranks = (await env.DB.prepare(
    'SELECT id, name, role_id, sort_order FROM ranks WHERE guild_id = ? ORDER BY sort_order ASC'
  ).bind(guildId).all()).results as RankRow[]
  const cur = await currentRank(env, guildId, discordId)
  const idx = cur ? ranks.findIndex((r) => r.id === cur.id) : -1
  const next = idx >= 0 ? ranks[idx + 1] : null
  const totals = await userTotals(env, guildId, discordId)
  const mainReq: any = next ? await env.DB.prepare(
    'SELECT family_contracts, admin_only FROM rank_requirements_main WHERE rank_from = ? AND rank_to = ?'
  ).bind(cur!.id, next.id).first() : null
  const altReq: any = next ? await env.DB.prepare(
    'SELECT family_contracts, tuning_contracts, require_surname_change, admin_only FROM rank_requirements_alt WHERE rank_from = ? AND rank_to = ?'
  ).bind(cur!.id, next.id).first() : null
  const adminOnly = !!Number(mainReq?.admin_only || 0) || !!Number(altReq?.admin_only || 0) ||
    isAdminOnly(mainReq?.family_contracts) ||
    isAdminOnly(altReq?.family_contracts) || isAdminOnly(altReq?.tuning_contracts)
  return {
    rank: cur?.name || null,
    rank_id: cur?.id || null,
    next_rank: next?.name || null,
    next_rank_id: adminOnly ? null : next?.id ?? null,
    admin_only: adminOnly,
    ladder: ranks,
    family_have: totals.family_total,
    family_need: adminOnly ? null : reqOrNull(mainReq?.family_contracts),
    personal_have: totals.tuning_total,
    personal_need: adminOnly ? null : reqOrNull(altReq?.tuning_contracts),
    alt_family_need: adminOnly ? null : reqOrNull(altReq?.family_contracts),
    surname_required: !!Number(altReq?.require_surname_change || 0),
    surname_changed: !!totals.surname_changed,
  }
}

async function credits(env: Env, guildId: string, discordId: string) {
  const rows = (await env.DB.prepare(
    `SELECT pc.id, pc.external_id, pc.credit_day, pc.credit_kind, pc.contract_type,
            pc.contract_id, c.price AS c_price, c.created_at AS c_created,
            c.screenshot_url AS c_shot, c.status AS c_status,
            c.details AS c_details, c.nickname AS c_nickname
     FROM promotion_credits pc
     LEFT JOIN contracts c ON c.guild_id = pc.guild_id AND c.id = pc.contract_id
     WHERE pc.guild_id = ? AND pc.discord_id = ? AND COALESCE(pc.voided, 0) = 0
       AND pc.contract_type IN ('дары-моря', 'металлургия-сдача', 'товары', 'ателье', 'тюнинг', 'курьер-еды')
       AND c.status = 'approved' AND c.deleted_at IS NULL
     ORDER BY pc.credit_day DESC, pc.id DESC`
  ).bind(guildId, discordId).all()).results as any[]
  return rows.map((r) => ({
    id: r.id,
    contract_id: r.contract_id,
    day: r.credit_day,
    kind: r.credit_kind,
    type: r.contract_type,
    price: r.c_price ?? 0,
    created_at: r.c_created || r.credit_day,
    screenshot_url: r.c_shot || null,
    status: r.c_status || 'approved',
    nickname: r.c_nickname || null,
    details: r.c_details || null,
  }))
}

async function decorate(env: Env, row: any, withNav = false) {
  const [applicant, taker, reviewer, creditRows] = await Promise.all([
    enrich(env, row.discord_id),
    enrich(env, row.taken_by),
    enrich(env, row.reviewed_by),
    credits(env, row.guild_id, row.discord_id),
  ])
  let snapshot: any[] = []
  try {
    const parsed = JSON.parse(row.contracts_json || '[]')
    if (Array.isArray(parsed)) {
      snapshot = parsed.filter((x: any) =>
        PROMO_CREDIT_TYPES.has(String(x?.type || x?.contract_type || '')))
    }
  } catch { /* ignore */ }
  const base: any = {
    ...row,
    applicant,
    taker,
    reviewer,
    from_rank_name: row.from_rank || null,
    to_rank_name: row.to_rank || null,
    credits: snapshot.length ? snapshot : creditRows,
  }
  if (withNav) {
    const order: any = await env.DB.prepare(
      `SELECT id FROM promotion_reports WHERE guild_id = ? ORDER BY created_at DESC, id DESC`
    ).bind(row.guild_id).all()
    const ids: number[] = (order.results || []).map((r: any) => Number(r.id))
    const i = ids.indexOf(Number(row.id))
    base.prev_id = i >= 0 ? ids[i - 1] ?? null : null
    base.next_id = i >= 0 ? ids[i + 1] ?? null : null
  }
  return base
}

function rankNames(rows: any[]): Record<number, string> {
  return Object.fromEntries(rows.map((r) => [Number(r.id), r.name]))
}

async function namesFor(env: Env, guildId: string) {
  const rows = (await env.DB.prepare(
    'SELECT id, name FROM ranks WHERE guild_id = ?'
  ).bind(guildId).all()).results as any[]
  return rankNames(rows)
}

async function postDecisionLog(
  env: Env, guildId: string, approved: boolean, id: number,
  row: any, names: Record<number, string>, reviewer: string | null, reason?: string,
) {
  await postLogEmbed(env, guildId, {
    title: approved ? '✅ Повышение одобрено' : '❌ Повышение отклонено',
    description: `Отчёт #${id}\nПользователь: <@${row.discord_id}>\nРешение: <@${reviewer || '?'}>${reason ? `\nПричина: ${reason}` : ''}`,
    color: approved ? 0x2ECC71 : 0xE74C3C,
    fields: [
      { name: 'С ранга', value: names[Number(row.from_rank_id)] || row.from_rank || '?', inline: true },
      { name: 'На ранг', value: names[Number(row.to_rank_id)] || row.to_rank || '?', inline: true },
    ],
  }, 'promotion')
}

// GET /guilds/:guildId/promotion-reports — свои отчёты; стафф видит все
promos.get('/:guildId/promotion-reports', async (c) => {
  const guildId = c.req.param('guildId')
  const caller = await requireAuth(c, c.env, guildId)
  if (!caller) return c.json({ error: 'Forbidden' }, 403)
  const staff = isStaff(caller, guildId)
  const status = c.req.query('status')
  const since = c.req.query('since')
  const conditions = ['guild_id = ?']
  const params: any[] = [guildId]
  if (!staff) {
    if (!caller.discord_id) return c.json({ reports: [], progress: null })
    conditions.push('discord_id = ?')
    params.push(caller.discord_id)
  }
  if (status && status !== 'all') {
    conditions.push('status = ?')
    params.push(status)
  }
  if (since) {
    conditions.push('updated_at >= ?')
    params.push(since)
  }
  const rows = (await c.env.DB.prepare(
    `SELECT * FROM promotion_reports WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT 200`
  ).bind(...params).all()).results as any[]
  const names = await namesFor(c.env, guildId)
  const reports = await Promise.all(rows.map(async (r: any) => {
    const d = await decorate(c.env, r)
    return { ...d, from_rank_name: names[Number(r.from_rank_id)] || r.from_rank || null,
      to_rank_name: names[Number(r.to_rank_id)] || r.to_rank || null }
  }))
  const progressData = staff || !caller.discord_id
    ? null
    : await progress(c.env, guildId, caller.discord_id)
  return c.json({ reports, progress: progressData })
})

// GET /guilds/:guildId/promotion-progress — лестница + прогресс текущего пользователя
promos.get('/:guildId/promotion-progress', async (c) => {
  const guildId = c.req.param('guildId')
  const caller = await requireAuth(c, c.env, guildId)
  if (!caller || !caller.discord_id) return c.json({ error: 'Forbidden' }, 403)
  return c.json(await progress(c.env, guildId, caller.discord_id))
})

// GET /guilds/:guildId/promotion-credits — контракты, засчитанные в повышение
promos.get('/:guildId/promotion-credits', async (c) => {
  const guildId = c.req.param('guildId')
  const caller = await requireAuth(c, c.env, guildId)
  if (!caller) return c.json({ error: 'Forbidden' }, 403)
  const staff = isStaff(caller, guildId)
  const discordId = staff ? (c.req.query('discord_id') || caller.discord_id) : caller.discord_id
  if (!discordId) return c.json({ credits: [], totals: { family: 0, personal: 0 } })
  const rows = await credits(c.env, guildId, discordId)
  return c.json({
    credits: rows,
    totals: {
      family: rows.filter((r) => r.kind === 'family').length,
      personal: rows.filter((r) => r.kind === 'tuning').length,
    },
  })
})

// GET /guilds/:guildId/promotion-reports/:id — детали + навигация
promos.get('/:guildId/promotion-reports/:id', async (c) => {
  const guildId = c.req.param('guildId')
  const caller = await requireAuth(c, c.env, guildId)
  if (!caller) return c.json({ error: 'Forbidden' }, 403)
  const row: any = await c.env.DB.prepare(
    'SELECT * FROM promotion_reports WHERE id = ? AND guild_id = ?'
  ).bind(c.req.param('id'), guildId).first()
  if (!row) return c.json({ error: 'Not found' }, 404)
  if (!isStaff(caller, guildId) && caller.discord_id !== row.discord_id) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const names = await namesFor(c.env, guildId)
  const d = await decorate(c.env, row, true)
  return c.json({ ...d, from_rank_name: names[Number(row.from_rank_id)] || row.from_rank || null,
    to_rank_name: names[Number(row.to_rank_id)] || row.to_rank || null })
})

// POST /guilds/:guildId/promotion-reports — подача с сайта
promos.post('/:guildId/promotion-reports', async (c) => {
  const guildId = c.req.param('guildId')
  const caller = await getAuth(c, c.env)
  if (!caller || !caller.discord_id) return c.json({ error: 'Нужен Discord-вход' }, 403)
  if (!caller.isBot && roleOf(caller) !== 'owner' && caller.guild_id !== guildId) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const body = await c.req.json<{ system_type?: string }>()
  const system = (body.system_type || 'main').toLowerCase() === 'alt' ? 'alt' : 'main'
  const discordId = caller.discord_id

  const active: any = await c.env.DB.prepare(
    `SELECT id FROM promotion_reports
     WHERE guild_id = ? AND discord_id = ? AND system_type = ? AND status = 'pending' LIMIT 1`
  ).bind(guildId, discordId, system).first()
  if (active) return c.json({ error: 'У тебя уже есть отчёт на рассмотрении.' }, 409)

  await c.env.DB.prepare(
    `INSERT INTO users (discord_id, guild_id, family_total, tuning_total, surname_changed)
     VALUES (?, ?, 0, 0, 0) ON CONFLICT(discord_id, guild_id) DO NOTHING`
  ).bind(discordId, guildId).run()

  const p = await progress(c.env, guildId, discordId)
  if (p.admin_only) {
    return c.json({ error: 'Этот ранг назначается только администратором (роль в Discord).' }, 403)
  }
  if (!p.next_rank_id || !p.rank_id) {
    return c.json({ error: 'Следующий ранг не найден — проверь лестницу рангов.' }, 400)
  }
  const needFamily = system === 'main' ? Number(p.family_need || 0) : Number(p.alt_family_need || 0)
  const needPersonal = system === 'alt' ? Number(p.personal_need || 0) : 0
  const ok = p.family_have >= needFamily && p.personal_have >= needPersonal &&
    (!p.surname_required || p.surname_changed)
  if (!ok) {
    return c.json({
      error: 'Недостаточно контрактов/условий для подачи.',
      progress: p,
    }, 400)
  }

  const creditRows = await credits(c.env, guildId, discordId)
  const snapshot = JSON.stringify(creditRows.slice(0, 200))
  const res = await c.env.DB.prepare(
    `INSERT INTO promotion_reports
      (external_id, guild_id, discord_id, from_rank, to_rank, from_rank_id, to_rank_id,
       system_type, status, have_family, need_family, have_personal, need_personal,
       contracts_json, pending_bot_sync)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, 1)`
  ).bind(
    `site:${crypto.randomUUID()}`, guildId, discordId, p.rank, p.next_rank,
    p.rank_id, p.next_rank_id, system, p.family_have, needFamily,
    p.personal_have, needPersonal, snapshot,
  ).run()
  const id = Number(res.meta.last_row_id)
  await writeActionLog(c.env, guildId, {
    action: 'promotion_submit', entity_type: 'promotion_report', entity_id: id,
    actor_discord_id: discordId,
    reason: `${system === 'main' ? 'Основная' : 'Альтернативная'}: ${p.rank} → ${p.next_rank}`,
    details: { system_type: system, from_rank_id: p.rank_id, to_rank_id: p.next_rank_id },
  })
  return c.json({ id, ok: true, report: await decorate(c.env,
    await c.env.DB.prepare('SELECT * FROM promotion_reports WHERE id = ?').bind(id).first()) })
})

// POST /guilds/:guildId/promotion-reports/:id/claim
promos.post('/:guildId/promotion-reports/:id/claim', async (c) => {
  const guildId = c.req.param('guildId')
  const caller = await getAuth(c, c.env)
  if (!caller || !isStaff(caller, guildId)) return c.json({ error: 'Forbidden' }, 403)
  const row: any = await c.env.DB.prepare(
    'SELECT * FROM promotion_reports WHERE id = ? AND guild_id = ?'
  ).bind(c.req.param('id'), guildId).first()
  if (!row) return c.json({ error: 'Not found' }, 404)
  if (row.status !== 'pending') return c.json({ error: 'Отчёт уже обработан.' }, 409)
  if (row.taken_by && row.taken_by !== caller.discord_id && roleOf(caller) !== 'owner') {
    return c.json({ error: 'Отчёт взят другим проверяющим.' }, 403)
  }
  await c.env.DB.prepare(
    `UPDATE promotion_reports SET taken_by = ?, status = 'pending', pending_bot_sync = 1,
      updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).bind(caller.discord_id || null, row.id).run()
  await writeActionLog(c.env, guildId, {
    action: 'promotion_claim', entity_type: 'promotion_report', entity_id: row.id,
    actor_discord_id: caller.discord_id || null,
  })
  return c.json({ ok: true })
})

// POST /guilds/:guildId/promotion-reports/:id/approve|reject
async function decide(c: any, approved: boolean) {
  const guildId = c.req.param('guildId')
  const caller = await getAuth(c, c.env)
  if (!caller || !isStaff(caller, guildId)) return c.json({ error: 'Forbidden' }, 403)
  const row: any = await c.env.DB.prepare(
    'SELECT * FROM promotion_reports WHERE id = ? AND guild_id = ?'
  ).bind(c.req.param('id'), guildId).first()
  if (!row) return c.json({ error: 'Not found' }, 404)
  if (row.status !== 'pending') return c.json({ error: 'Отчёт уже обработан.' }, 409)
  if (row.taken_by && row.taken_by !== caller.discord_id && roleOf(caller) !== 'owner') {
    return c.json({ error: 'Отчёт может принять только взявший его проверяющий (или владелец).' }, 403)
  }
  let reason = ''
  if (!approved) {
    const body: any = await c.req.json().catch(() => ({}))
    reason = String(body.reason || '').trim().slice(0, 500)
    if (!reason) return c.json({ error: 'Укажи причину отклонения.' }, 400)
  }
  const status = approved ? 'approved' : 'rejected'
  await c.env.DB.prepare(
    `UPDATE promotion_reports SET status = ?, reason = ?, reviewed_by = ?,
      reviewed_at = CURRENT_TIMESTAMP, decision = ?, pending_bot_sync = 1,
      updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).bind(status, approved ? row.reason || null : reason, caller.discord_id || null,
    status.toUpperCase(), row.id).run()

  if (approved && row.to_rank_id) {
    const needFamily = Number(row.need_family || 0)
    const needPersonal = Number(row.need_personal || 0)
    await c.env.DB.prepare(
      `UPDATE users SET current_rank_id = ?,
        family_total = CASE WHEN family_total >= ? THEN family_total - ? ELSE 0 END,
        tuning_total = CASE WHEN tuning_total >= ? THEN tuning_total - ? ELSE 0 END
       WHERE guild_id = ? AND discord_id = ?`
    ).bind(Number(row.to_rank_id), needFamily, needFamily, needPersonal, needPersonal,
      guildId, row.discord_id).run()
  }

  const names = await namesFor(c.env, guildId)
  await writeActionLog(c.env, guildId, {
    action: approved ? 'promotion_approve' : 'promotion_reject',
    entity_type: 'promotion_report', entity_id: row.id,
    actor_discord_id: caller.discord_id || null,
    reason: approved ? null : reason,
    details: {
      discord_id: row.discord_id,
      system_type: row.system_type || 'main',
      from_rank: names[Number(row.from_rank_id)] || row.from_rank || null,
      to_rank: names[Number(row.to_rank_id)] || row.to_rank || null,
    },
  })
  await postDecisionLog(c.env, guildId, approved, Number(row.id), row, names,
    caller.discord_id || null, approved ? undefined : reason)
  return c.json({ ok: true })
}

promos.post('/:guildId/promotion-reports/:id/approve', (c) => decide(c, true))
promos.post('/:guildId/promotion-reports/:id/reject', (c) => decide(c, false))

export const promotionsRoutes = promos
