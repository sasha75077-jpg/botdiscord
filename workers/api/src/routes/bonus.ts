import { Hono } from 'hono'
import type { Env } from '../index'
import { verifyToken } from './auth'
import { enrichMany } from './_discord'
import {
  canManageBonuses, writeActionLog, postLogEmbed, actorLabel, clip,
} from './_log'

const bonus = new Hono<{ Bindings: Env }>()

async function caller(c: any, env: Env) {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) return null
  const token = header.substring(7)
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) {
    return { role: 'bot' as string, guild_id: undefined as string | undefined, discord_id: undefined as string | undefined }
  }
  const payload: any = await verifyToken(token, env.SECRET_KEY)
  if (!payload) return null
  if (payload.user_type === 'owner') return { role: 'owner', guild_id: undefined, discord_id: undefined }
  return {
    role: (payload.role || 'user') as string,
    guild_id: payload.guild_id as string | undefined,
    discord_id: payload.discord_id as string | undefined,
  }
}

function sameGuild(who: any, guildId: string): boolean {
  return who.role === 'owner' || who.role === 'bot' || who.guild_id === guildId
}

function isStaff(role: string): boolean {
  return role === 'owner' || role === 'bot' || role === 'admin' || role === 'recruiter'
}

function isAdmin(role: string): boolean {
  return role === 'owner' || role === 'bot' || role === 'admin'
}

// Неделя закрывается в понедельник 07:00 МСК (воскресенье 00:00 UTC + 28 ч)
function weekLocked(weekEnd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.exec(weekEnd || '')) return false
  const deadline = Date.parse(`${weekEnd}T00:00:00Z`) + 28 * 3600000
  return Date.now() > deadline
}

function ruDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '')
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso || ''
}

// Старые строки приходят только с reason = "2026-04-20..2026-04-26".
function reportWeek(r: any): { week_start: string; week_end: string } {
  let start = String(r?.week_start || '')
  let end = String(r?.week_end || '')
  if (!start || !end) {
    const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})/.exec(String(r?.reason || ''))
    if (m) {
      start = start || m[1]
      end = end || m[2]
    }
  }
  return { week_start: start, week_end: end }
}

function currentWeek(): { week_start: string; week_end: string } {
  const now = new Date()
  const day = (now.getUTCDay() + 6) % 7
  const mon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day))
  const sun = new Date(mon.getTime() + 6 * 86400000)
  return { week_start: mon.toISOString().slice(0, 10), week_end: sun.toISOString().slice(0, 10) }
}

// Дата контракта: поддерживает ISO (YYYY-MM-DD...) и русский формат (DD.MM.YYYY...)
function contractDay(createdAt: string): string {
  const s = (createdAt || '').trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  return ''
}

// Расчет как в боте (v_contract_value): база + надбавки за ранг
async function calcBonus(
  env: Env, guildId: string, discordId: string, weekStart: string, weekEnd: string
): Promise<{ contracts: number; rank: number; tuning: number; total: number; count: number; byType: Record<string, number> }> {
  const prices = await env.DB.prepare('SELECT item_key, price FROM prices').all()
  const pmap: Record<string, number> = {}
  for (const p of prices.results as Array<{ item_key: string; price: number }>) {
    pmap[p.item_key] = Number(p.price || 0)
  }
  // Ранг получателя = максимальный sort_order среди его Discord-ролей
  let rankSort = 0
  try {
    if (env.DISCORD_BOT_TOKEN) {
      const mresp = await fetch(
        `${env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`,
        { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } }
      )
      if (mresp.ok) {
        const member = await mresp.json<{ roles: string[] }>()
        const ranks = await env.DB.prepare(
          'SELECT role_id, sort_order FROM ranks WHERE guild_id = ?'
        ).bind(guildId).all()
        for (const r of ranks.results as Array<{ role_id: string; sort_order: number }>) {
          if (r.role_id && (member.roles || []).includes(r.role_id)) {
            rankSort = Math.max(rankSort, r.sort_order || 0)
          }
        }
      }
    }
  } catch { /* ignore */ }

  const rows = await env.DB.prepare(
    `SELECT contract_type, price, details, created_at FROM contracts
     WHERE guild_id = ? AND discord_id = ? AND status = 'approved' AND deleted_at IS NULL`
  ).bind(guildId, discordId).all()

  let contracts = 0
  let rank = 0
  let tuning = 0
  let count = 0
  const byType: Record<string, number> = {}
  for (const c of rows.results as any[]) {
    const day = contractDay(String(c.created_at || ''))
    if (!day || day < weekStart || day > weekEnd) continue
    count++
    const ct = c.contract_type as string
    let det: any = {}
    try {
      det = JSON.parse(c.details || '{}')
    } catch { /* ignore */ }
    const num = (v: any) => Number(v) || 0
    let base = 0
    if (ct === 'активация') base = num(c.price)
    else if (ct === 'ателье') base = num(det.totalUniforms) * (pmap['atelier.uniform'] || 0)
    else if (ct === 'металлургия-сдача') {
      const oreMap: Record<string, string> = {
        'Железная руда': 'ore.delivery.iron', 'Серебряная руда': 'ore.delivery.silver',
        'Медная руда': 'ore.delivery.copper', 'Оловянная руда': 'ore.delivery.tin',
        'Золотая руда': 'ore.delivery.gold',
      }
      base = pmap[oreMap[det.oreType] || ''] || 0
    } else if (ct === 'металлургия-добыча') {
      base = num(det.iron) * (pmap['ore_unit:iron'] || 0)
        + num(det.silver) * (pmap['ore_unit:silver'] || 0)
        + num(det.copper) * (pmap['ore_unit:copper'] || 0)
        + num(det.tin) * (pmap['ore_unit:tin'] || 0)
        + num(det.gold) * (pmap['ore_unit:gold'] || 0)
    } else if (ct === 'товары') base = 0
    else if (ct === 'агитации-маркетплейс') base = (det.links || []).length * (pmap['agit:marketplace_link'] || 0)
    else if (ct === 'агитации-wn') base = 0
    else if (ct === 'тюнинг') base = pmap['tuning:with_screenshot'] || 0
    else if (ct === 'курьер-еды') base = pmap['courier:delivery'] || 0
    contracts += base
    byType[ct] = (byType[ct] || 0) + 1
    if (ct === 'товары' || ct === 'металлургия-сдача') rank += rankSort * 1000
    if (ct === 'тюнинг' || ct === 'курьер-еды') tuning += rankSort * 100
  }
  return { contracts, rank, tuning, total: contracts + rank + tuning, count, byType }
}

// GET /guilds/:guildId/bonus?status=&discord_id=&since= - свои или все (staff)
bonus.get('/:guildId/bonus', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  if (!who || !sameGuild(who, guildId)) return c.json({ error: 'Forbidden' }, 403)

  const status = c.req.query('status')
  const since = c.req.query('since')
  const filterDid = c.req.query('discord_id')

  let query = 'SELECT * FROM bonus_reports WHERE guild_id = ?'
  const params: any[] = [guildId]

  const mayManage = await canManageBonuses(c.env, who, guildId)
  if (!isStaff(who.role) && !mayManage) {
    if (!who.discord_id) return c.json({ error: 'Forbidden' }, 403)
    query += ' AND recipient_discord_id = ?'
    params.push(who.discord_id)
  } else if (filterDid) {
    query += ' AND recipient_discord_id = ?'
    params.push(filterDid)
  }
  if (status) {
    query += ' AND status = ?'
    params.push(status)
  }
  if (since) {
    query += ' AND (created_at >= ? OR updated_at >= ?)'
    params.push(since, since)
  }
  query += ' ORDER BY created_at DESC LIMIT 200'

  const result = await c.env.DB.prepare(query).bind(...params).all()
  const items = await enrichMany(c.env, result.results, 'recipient_discord_id')
  return c.json(items)
})

// POST /guilds/:guildId/bonus - подать премию за неделю (draft; сумму считает бот при принятии)
bonus.post('/:guildId/bonus', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  if (!who) return c.json({ error: 'Сессия истекла, войди заново' }, 401)
  if (!sameGuild(who, guildId)) return c.json({ error: 'Forbidden' }, 403)

  const body = await c.req.json<{
    week_start?: string; week_end?: string; recipient_discord_id?: string
  }>()
  const requestedRecipient = body.recipient_discord_id ? String(body.recipient_discord_id).trim() : ''
  // Админ/владелец может подать премию за другого; обычный пользователь — только за себя.
  if (requestedRecipient && requestedRecipient !== who.discord_id && !isAdmin(who.role)) {
    return c.json({ error: 'Подать за другого может только админ' }, 403)
  }
  const recipient = requestedRecipient || who.discord_id
  if (!recipient) return c.json({ error: 'Нужен Discord ID получателя' }, 403)

  let { week_start, week_end } = body
  const cur = currentWeek()
  if (!week_start || !week_end) {
    week_start = cur.week_start
    week_end = cur.week_end
  }
  // Премия собирается только за текущую неделю
  if (week_start !== cur.week_start || week_end !== cur.week_end) {
    return c.json({ error: 'Премия подается только за текущую неделю' }, 400)
  }

  const dup = await c.env.DB.prepare(
    `SELECT id FROM bonus_reports WHERE guild_id = ? AND recipient_discord_id = ?
     AND week_start = ? AND week_end = ? AND status IN ('pending','approved') LIMIT 1`
  ).bind(guildId, recipient, week_start, week_end).first()
  if (dup) return c.json({ error: 'Премия за эту неделю уже подана' }, 409)

  // Какие контракты войдут: approved за неделю (даты: ISO и DD.MM.YYYY)
  const allApproved = await c.env.DB.prepare(
    `SELECT id, contract_type, price, created_at FROM contracts
     WHERE guild_id = ? AND discord_id = ? AND status = 'approved' AND deleted_at IS NULL`
  ).bind(guildId, recipient).all()
  const inWeek = (allApproved.results as any[]).filter((r) => {
    const day = contractDay(String(r.created_at || ''))
    return day && day >= (week_start as string) && day <= (week_end as string)
  })

  const res = await c.env.DB.prepare(
    `INSERT INTO bonus_reports (guild_id, reporter_discord_id, recipient_discord_id,
      recipient_nickname, bonus_type, amount, reason, status, contracts_json, week_start, week_end)
     VALUES (?, ?, ?, ?, 'weekly', 0, ?, 'pending', ?, ?, ?)`
  ).bind(guildId, who.discord_id || recipient, recipient, recipient,
    `${week_start}..${week_end}`, JSON.stringify(inWeek), week_start, week_end).run()
  const row = await c.env.DB.prepare('SELECT * FROM bonus_reports WHERE id = ?')
    .bind(res.meta.last_row_id).first()
  // Сразу считаем разбивку как при принятии, чтобы сайт показывал суммы
  const preview = await calcBonus(c.env, guildId, recipient, week_start, week_end)
  return c.json({ ...row as object, calc: preview })
})

// GET /guilds/:guildId/bonus/preview - разбивка моей премии за текущую неделю
bonus.get('/:guildId/bonus/preview', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  if (!who) return c.json({ error: 'Сессия истекла, войди заново' }, 401)
  if (!who.discord_id) return c.json({ error: 'Forbidden' }, 403)
  if (!sameGuild(who, guildId)) return c.json({ error: 'Forbidden' }, 403)
  const cur = currentWeek()
  const calc = await calcBonus(c.env, guildId, who.discord_id, cur.week_start, cur.week_end)
  return c.json({ ...cur, ...calc })
})

// GET /guilds/:guildId/bonus/overview?week_start=&week_end=&all=1 - сводка (admin+)
// all=1: все пользователи с принятыми контрактами и вся история премий.
// Иначе: только выбранная неделя (старое поведение).
bonus.get('/:guildId/bonus/overview', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  if (!who || !sameGuild(who, guildId)) return c.json({ error: 'Forbidden' }, 403)
  if (!(await canManageBonuses(c.env, who, guildId))) return c.json({ error: 'Forbidden' }, 403)

  const cur = currentWeek()
  const weekStart = c.req.query('week_start') || cur.week_start
  const weekEnd = c.req.query('week_end') || cur.week_end
  const all = c.req.query('all') === '1' || c.req.query('all') === 'true'

  const approved = await c.env.DB.prepare(
    `SELECT id, discord_id, contract_type, price, created_at, status FROM contracts
     WHERE guild_id = ? AND status = 'approved' AND deleted_at IS NULL`
  ).bind(guildId).all()
  const byUser = new Map<string, { discord_id: string; contracts_count: number; contracts_sum: number }>()
  const contractsByUser = new Map<string, any[]>()
  const currentWeekContracts = new Set<string>()
  for (const r of approved.results as any[]) {
    const day = contractDay(String(r.created_at || ''))
    if (!day) continue
    const id = String(r.discord_id || '')
    if (!id) continue
    if (day >= cur.week_start && day <= cur.week_end) currentWeekContracts.add(id)
    if (!all && (day < weekStart || day > weekEnd)) continue
    const curUser = byUser.get(id) || { discord_id: id, contracts_count: 0, contracts_sum: 0 }
    curUser.contracts_count++
    curUser.contracts_sum += Number(r.price || 0)
    byUser.set(id, curUser)
    const list = contractsByUser.get(id) || []
    list.push({
      id: r.id,
      contract_type: r.contract_type,
      price: Number(r.price || 0),
      created_at: r.created_at,
      day,
      status: r.status,
    })
    contractsByUser.set(id, list)
  }

  // Берём все отчёты: старые строки без week_start/end разбираем из reason.
  const reports = await c.env.DB.prepare(
    `SELECT b.*, u.static as user_static FROM bonus_reports b
     LEFT JOIN users u ON u.discord_id = b.recipient_discord_id AND u.guild_id = b.guild_id
     WHERE b.guild_id = ? ORDER BY b.id DESC`
  ).bind(guildId).all()
  const reportByUser = new Map<string, any>()
  const reportsByUser = new Map<string, any[]>()
  const currentWeekReportStatuses = new Map<string, Set<string>>()
  for (const raw of reports.results as any[]) {
    const id = String(raw.recipient_discord_id || '')
    if (!id) continue
    const w = reportWeek(raw)
    const r = { ...raw, week_start: w.week_start, week_end: w.week_end }
    if (w.week_start === cur.week_start && w.week_end === cur.week_end) {
      const st = currentWeekReportStatuses.get(id) || new Set<string>()
      st.add(String(raw.status || ''))
      currentWeekReportStatuses.set(id, st)
    }
    if (!all && (w.week_start !== weekStart || w.week_end !== weekEnd)) continue
    const list = reportsByUser.get(id) || []
    list.push(r)
    reportsByUser.set(id, list)
    if (!reportByUser.has(id)) reportByUser.set(id, r) // FIRST = самый свежий
  }

  // В сводку попадают и те, у кого премия есть, а контракты в базе не найдены.
  for (const id of reportsByUser.keys()) {
    if (!byUser.has(id)) byUser.set(id, { discord_id: id, contracts_count: 0, contracts_sum: 0 })
  }

  const statics = await c.env.DB.prepare(
    'SELECT discord_id, static FROM users WHERE guild_id = ?'
  ).bind(guildId).all()
  const staticByUser = new Map<string, string>()
  for (const r of statics.results as any[]) {
    staticByUser.set(String(r.discord_id), String(r.static || ''))
  }

  const rows = [...byUser.values()].map((row) => {
    const id = row.discord_id
    const list = reportsByUser.get(id) || []
    const latest = reportByUser.get(id) || null
    const activeThisWeek = currentWeekReportStatuses.get(id)
    return {
      ...row,
      static: (latest as any)?.user_static || staticByUser.get(id) || null,
      contracts: contractsByUser.get(id) || [],
      report: latest,
      reports: list,
      reports_count: list.length,
      approved_count: list.filter((r) => r.status === 'approved').length,
      rejected_count: list.filter((r) => r.status === 'rejected').length,
      can_submit: currentWeekContracts.has(id) &&
        !(activeThisWeek?.has('pending') || activeThisWeek?.has('approved')),
    }
  })
  const people = await enrichMany(c.env, rows, 'discord_id')
  const includedReports = [...reportsByUser.values()].flat()
  const approvedReports = includedReports.filter((r) => r.status === 'approved')
  return c.json({
    week_start: weekStart,
    week_end: weekEnd,
    scope: all ? 'all' : 'week',
    users: people,
    total_contracts: people.reduce((s, p: any) => s + (p.contracts_count || 0), 0),
    total_contracts_sum: people.reduce((s, p: any) => s + (p.contracts_sum || 0), 0),
    total_bonus: approvedReports.reduce((s, r) => s + Number(r.amount || 0), 0),
    approved_count: approvedReports.length,
    rejected_count: includedReports.filter((r) => r.status === 'rejected').length,
    pending_count: includedReports.filter((r) => r.status === 'pending').length,
  })
})

// GET /guilds/:guildId/bonus/access - может ли текущий пользователь управлять премиями
bonus.get('/:guildId/bonus/access', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  return c.json({ allowed: !!who && await canManageBonuses(c.env, who, guildId) })
})

// PUT /guilds/:guildId/bonus/:id/approve - принять (admin/owner, только открытая неделя)
bonus.put('/:guildId/bonus/:id/approve', async (c) => {
  const guildId = c.req.param('guildId')
  const id = c.req.param('id')
  const who = await caller(c, c.env)
  if (!who || !sameGuild(who, guildId)) return c.json({ error: 'Forbidden' }, 403)
  if (!(await canManageBonuses(c.env, who, guildId))) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  const row: any = await c.env.DB.prepare(
    'SELECT * FROM bonus_reports WHERE id = ? AND guild_id = ?'
  ).bind(id, guildId).first()
  if (!row) return c.json({ error: 'Not found' }, 404)
  if (row.status !== 'pending') return c.json({ error: 'Уже обработана' }, 409)
  if (weekLocked(row.week_end)) {
    return c.json({ error: 'Неделя закрыта: после понедельника принимать нельзя' }, 403)
  }

  // Сумма = полный расчет как в боте (контракты + надбавки за ранг)
  const calc = await calcBonus(c.env, guildId, row.recipient_discord_id, row.week_start, row.week_end)
  const amount = calc.total

  await c.env.DB.prepare(
    'UPDATE bonus_reports SET status = ?, amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).bind('approved', amount, id).run()
  const updated = await c.env.DB.prepare('SELECT * FROM bonus_reports WHERE id = ?').bind(id).first()

  const actor = actorLabel(who)
  await writeActionLog(c.env, guildId, {
    action: 'bonus_approve',
    entity_type: 'bonus_report',
    entity_id: id,
    actor_discord_id: who?.discord_id,
    reason: null,
    details: {
      recipient: row.recipient_discord_id,
      week_start: row.week_start, week_end: row.week_end,
      amount, contracts: calc.contracts, rank: calc.rank, tuning: calc.tuning,
    },
  })
  await postLogEmbed(c.env, guildId, {
    title: '✅ Премия принята (сайт)',
    color: 0x2ECC71,
    fields: [
      { name: 'Премия', value: `#${id}`, inline: true },
      { name: 'Пользователь', value: `<@${row.recipient_discord_id}>`, inline: true },
      { name: 'Неделя', value: `${ruDate(row.week_start)} — ${ruDate(row.week_end)}`, inline: true },
      { name: 'Сумма', value: String(amount), inline: true },
      { name: 'Расчёт', value: `контракты ${calc.contracts} • ранг +${calc.rank} • тюнинг +${calc.tuning}`, inline: false },
      { name: 'Кто принял', value: actor, inline: false },
    ],
  }, 'bonus')

  return c.json({ ...updated as object, calc })
})

// PUT /guilds/:guildId/bonus/:id/reject - отклонить (admin/owner, только открытая неделя)
bonus.put('/:guildId/bonus/:id/reject', async (c) => {
  const guildId = c.req.param('guildId')
  const id = c.req.param('id')
  const who = await caller(c, c.env)
  if (!who || !sameGuild(who, guildId)) return c.json({ error: 'Forbidden' }, 403)
  if (!(await canManageBonuses(c.env, who, guildId))) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  const body = await c.req.json<{ reason?: string }>().catch(() => ({}) as any)
  const row: any = await c.env.DB.prepare(
    'SELECT * FROM bonus_reports WHERE id = ? AND guild_id = ?'
  ).bind(id, guildId).first()
  if (!row) return c.json({ error: 'Not found' }, 404)
  if (row.status !== 'pending') return c.json({ error: 'Уже обработана' }, 409)
  if (weekLocked(row.week_end)) {
    return c.json({ error: 'Неделя закрыта: после понедельника решать нельзя' }, 403)
  }

  const reason = String(body.reason || '').trim() || String(row.reason || '')
  await c.env.DB.prepare(
    'UPDATE bonus_reports SET status = ?, reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).bind('rejected', reason, id).run()
  const updated = await c.env.DB.prepare('SELECT * FROM bonus_reports WHERE id = ?').bind(id).first()

  const actor = actorLabel(who)
  await writeActionLog(c.env, guildId, {
    action: 'bonus_reject',
    entity_type: 'bonus_report',
    entity_id: id,
    actor_discord_id: who?.discord_id,
    reason,
    details: { recipient: row.recipient_discord_id, week_start: row.week_start, week_end: row.week_end },
  })
  await postLogEmbed(c.env, guildId, {
    title: '❌ Премия отклонена (сайт)',
    color: 0xE74C3C,
    fields: [
      { name: 'Премия', value: `#${id}`, inline: true },
      { name: 'Пользователь', value: `<@${row.recipient_discord_id}>`, inline: true },
      { name: 'Неделя', value: `${ruDate(row.week_start)} — ${ruDate(row.week_end)}`, inline: true },
      { name: 'Кто отклонил', value: actor, inline: false },
      { name: 'Причина', value: clip(reason || '—'), inline: false },
    ],
  }, 'bonus')

  return c.json(updated)
})

// GET /guilds/:guildId/bonus/export?week_start=&week_end=&comment= - txt выгрузка принятых (admin/owner)
bonus.get('/:guildId/bonus/export', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  if (!who || !sameGuild(who, guildId)) return c.json({ error: 'Forbidden' }, 403)
  if (!(await canManageBonuses(c.env, who, guildId))) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  let weekStart = c.req.query('week_start') || ''
  let weekEnd = c.req.query('week_end') || ''
  if (!weekStart || !weekEnd) {
    // По умолчанию - последняя завершенная неделя
    const now = new Date()
    const day = (now.getUTCDay() + 6) % 7
    const mon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day))
    const prevSun = new Date(mon.getTime() - 86400000)
    const prevMon = new Date(prevSun.getTime() - 6 * 86400000)
    weekStart = prevMon.toISOString().slice(0, 10)
    weekEnd = prevSun.toISOString().slice(0, 10)
  }

  const rows = await c.env.DB.prepare(
    `SELECT b.*, u.static as user_static FROM bonus_reports b
     LEFT JOIN users u ON u.discord_id = b.recipient_discord_id AND u.guild_id = b.guild_id
     WHERE b.guild_id = ? AND b.status = 'approved'
     AND b.week_start = ? AND b.week_end = ?
     ORDER BY u.static ASC`
  ).bind(guildId, weekStart, weekEnd).all()

  const commentParam = c.req.query('comment') || ''
  const lines: string[] = []
  for (const r of rows.results as any[]) {
    // Одна запись = одна строка: Статик;сумма;комментарии.
    const comment = (commentParam || `премия за неделю с ${ruDate(weekStart)} по ${ruDate(weekEnd)}`)
      .replace(/\s*\r?\n\s*/g, ' ')
      .trim()
    const clean = (value: string) => value.replace(/;/g, ',')
    lines.push([clean(String(r.user_static || r.recipient_discord_id)), clean(String(r.amount ?? 0)), clean(comment)].join(';'))
  }

  return new Response('\uFEFF' + lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="bonus_${weekStart}_${weekEnd}.txt"`,
    },
  })
})

export const bonusRoutes = bonus
