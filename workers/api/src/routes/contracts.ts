import { Hono } from 'hono'
import type { Env } from '../index'
import { verifyToken } from './auth'
import {
  canDeleteContracts, canManageBonuses, writeActionLog, postLogEmbed,
  actorLabel, clip,
} from './_log'
import { contractDetailsText, contractTypeLabel } from '../contract-details'

const contracts = new Hono<{ Bindings: Env }>()

async function caller(c: any, env: Env) {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) return null
  const token = header.substring(7)
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) return { role: 'bot' as string, guild_id: undefined as string | undefined, discord_id: undefined as string | undefined }
  const payload: any = await verifyToken(token, env.SECRET_KEY)
  if (!payload) return null
  if (payload.user_type === 'owner') return { role: 'owner', guild_id: undefined, discord_id: undefined }
  return { role: (payload.role || 'user') as string, guild_id: payload.guild_id as string | undefined, discord_id: payload.discord_id as string | undefined }
}

// Типы: рекрут шлет только агитации, юзер - все кроме агитаций
const SCREENSHOT_LIMITS: Record<string, number> = {
  'активация': 1,
  'дары-моря': 3,
  'металлургия-сдача': 1,
  'металлургия-добыча': 3,
  'товары': 2, // по одному скриншоту на погрузку и доставку
  'ателье': 5,
  'агитации-маркетплейс': 0,
  'агитации-wn': 10,
  'тюнинг': 1,
  'курьер-еды': 1,
}

const AGITATION_TYPES = ['агитации-маркетплейс', 'агитации-wn']
const ALL_TYPES = ['активация', 'дары-моря', 'металлургия-сдача', 'металлургия-добыча', 'товары', 'ателье', 'тюнинг', 'курьер-еды', ...AGITATION_TYPES]

// Имя взявшего: в базе только discord_id, поэтому подтягиваем по уникальным
// ID одним запросом на человека (а не на каждую строку списка).
async function takerNames(env: Env, rows: Array<{ claimed_by?: string | null }>): Promise<Record<string, string>> {
  const ids = [...new Set(rows.map(r => r.claimed_by).filter((id): id is string => !!id))]
  const names: Record<string, string> = {}
  await Promise.all(ids.map(async id => {
    if (!env.DISCORD_BOT_TOKEN) return
    try {
      const resp = await fetch(`${env.DISCORD_API_ENDPOINT}/users/${id}`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      })
      if (!resp.ok) return
      const u = await resp.json<{ username: string; discriminator?: string }>()
      names[id] = u.discriminator && u.discriminator !== '0'
        ? `${u.username}#${u.discriminator}`
        : u.username
    } catch { /* сеть/лимит — покажем ID */ }
  }))
  return names
}

async function withTaker(env: Env, row: any) {
  const names = await takerNames(env, [row])
  return { ...row, claimed_by_username: row.claimed_by ? (names[row.claimed_by] || null) : null }
}

// Роль, которой разрешено брать контракты, выбирается ТОЛЬКО на странице «Роли».
const CLAIM_ROLE_KEY = 'contracts_claim_role_ids'

async function claimRoleIds(env: Env, guildId: string): Promise<string[]> {
  const row = await env.DB.prepare(
    'SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = ?'
  ).bind(guildId, CLAIM_ROLE_KEY).first<{ setting_value: string }>()
  return (row?.setting_value || '').split(',').map((s) => s.trim()).filter(Boolean)
}

async function memberHasAnyRole(env: Env, guildId: string, discordId: string | undefined, ids: string[]): Promise<boolean> {
  if (!ids.length || !discordId || !env.DISCORD_BOT_TOKEN) return false
  try {
    const r = await fetch(`${env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    })
    if (!r.ok) return false
    const m = await r.json<{ roles?: string[] }>()
    return (m.roles || []).some((role) => ids.includes(role))
  } catch {
    return false
  }
}

async function canClaimContracts(env: Env, who: { role: string; guild_id?: string | null; discord_id?: string }, guildId: string): Promise<boolean> {
  if (who.role === 'owner' || who.role === 'bot') return true
  if (who.guild_id !== guildId) return false
  const ids = await claimRoleIds(env, guildId)
  if (!ids.length) return ['admin', 'recruiter'].includes(who.role)
  return await memberHasAnyRole(env, guildId, who.discord_id, ids)
}

// GET /guilds/:guildId/contracts/
contracts.get('/:guildId/contracts/', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  if (!who) return c.json({ error: 'Forbidden' }, 403)
  const status = c.req.query('status')
  const contractType = c.req.query('contract_type')
  const discordId = c.req.query('discord_id')
  const since = c.req.query('since')
  const limit = Math.min(parseInt(c.req.query('limit') || '200', 10) || 200, 500)

  let query = 'SELECT * FROM contracts WHERE guild_id = ?'
  const params: any[] = [guildId]

  // Удалённые контракты скрываем; бот при синке просит их явно, чтобы снести зеркало.
  if (c.req.query('include_deleted') !== '1') query += ' AND deleted_at IS NULL'

  const mayManage = await canManageBonuses(c.env, who, guildId)
  if (!['owner', 'bot', 'admin', 'recruiter'].includes(who.role) && !mayManage) {
    // Обычный юзер видит только свои (параметр игнорируется)
    if (!who.discord_id) return c.json({ error: 'Forbidden' }, 403)
    query += ' AND discord_id = ?'
    params.push(who.discord_id)
  } else if (who.role !== 'owner' && who.role !== 'bot' && who.guild_id !== guildId) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  if (status) {
    query += ' AND status = ?'
    params.push(status)
  }

  if (contractType) {
    query += ' AND contract_type = ?'
    params.push(contractType)
  }

  if (discordId) {
    query += ' AND discord_id = ?'
    params.push(discordId)
  }

  if (since) {
    query += ' AND (created_at >= ? OR updated_at >= ?)'
    params.push(since, since)
  }

  query += ' ORDER BY created_at DESC LIMIT ?'
  params.push(limit)

  const result = await c.env.DB.prepare(query).bind(...params).all()
  const rows = result.results as any[]
  const names = await takerNames(c.env, rows)
  return c.json(rows.map(r => ({
    ...r,
    claimed_by_username: r.claimed_by ? (names[r.claimed_by] || null) : null,
  })))
})

// POST /guilds/:guildId/contracts/ - подача контракта с сайта (JSON или multipart со скринами).
// Скрины грузятся в Discord-канал (contracts_upload_channel_id, иначе contracts_log_channel_id),
// в базу едут только CDN-ссылки.
contracts.post('/:guildId/contracts/', async (c) => {
  const guildId = c.req.param('guildId')
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) return c.json({ error: 'Сессия истекла, войди заново' }, 401)
  const who = await caller(c, c.env)
  if (!who) return c.json({ error: 'Сессия истекла, войди заново' }, 401)
  if (!who.discord_id) return c.json({ error: 'Подача только через Discord-вход' }, 403)
  if (who.role !== 'owner' && who.guild_id !== guildId) return c.json({ error: 'Forbidden' }, 403)

  const contentType = c.req.header('Content-Type') || ''
  let contractType = ''
  let price: number | undefined
  let nickname: string | undefined
  let details: Record<string, any> = {}
  let files: File[] = []
  const fileSlots: string[] = []

  if (contentType.includes('multipart/form-data')) {
    const form = await c.req.parseBody()
    try {
      const payload = JSON.parse(String(form['payload'] || '{}'))
      contractType = String(payload.contract_type || '').trim()
      price = payload.price !== undefined ? Number(payload.price) : undefined
      nickname = payload.nickname ? String(payload.nickname) : undefined
      details = payload.details || {}
    } catch {
      return c.json({ error: 'Bad payload' }, 400)
    }
    for (const [k, v] of Object.entries(form)) {
      if (k.startsWith('file_') && v instanceof File) {
        files.push(v)
        const m = /^file_(loading|delivery|main)_\d+$/.exec(k)
        fileSlots.push(m?.[1] || '')
      }
    }
  } else {
    const body = await c.req.json<{
      contract_type: string; price?: number; nickname?: string; details?: Record<string, any>;
    }>()
    contractType = String(body.contract_type || '').trim()
    price = body.price
    nickname = body.nickname
    details = body.details || {}
  }

  if (!ALL_TYPES.includes(contractType)) {
    return c.json({ error: 'Неизвестный тип контракта' }, 400)
  }
  if (who.role === 'recruiter' && !AGITATION_TYPES.includes(contractType)) {
    return c.json({ error: 'Рекрут отправляет только агитации' }, 403)
  }
  if (who.role === 'user' && AGITATION_TYPES.includes(contractType)) {
    return c.json({ error: 'Этот тип только для рекрутов' }, 403)
  }

  // Участник сервера?
  if (who.role !== 'owner') {
    const member = await c.env.DB.prepare(
      'SELECT 1 FROM users WHERE discord_id = ? AND guild_id = ? UNION SELECT 1 FROM permissions WHERE discord_id = ? AND guild_id = ? LIMIT 1'
    ).bind(who.discord_id, guildId, who.discord_id, guildId).first()
    if (!member) return c.json({ error: 'Отправлять могут только участники сервера' }, 403)
  }

  // Лимиты скриншотов по типам (совпадают с формой на сайте).
  const maxFiles = SCREENSHOT_LIMITS[contractType] ?? 10
  if (maxFiles > 0 && files.length < 1) {
    return c.json({ error: 'Прикрепи скриншот' }, 400)
  }
  if (files.length > maxFiles) {
    return c.json({ error: `Максимум файлов: ${maxFiles}` }, 400)
  }
  if (contractType === 'товары') {
    const counts: Record<string, number> = {}
    for (const s of fileSlots) if (s) counts[s] = (counts[s] || 0) + 1
    if ((counts.loading || 0) > 1 || (counts.delivery || 0) > 1) {
      return c.json({ error: 'Погрузка и доставка — по одному скриншоту' }, 400)
    }
  }
  for (const f of files) {
    if (f.size > 8 * 1024 * 1024) {
      return c.json({ error: `Файл ${f.name} больше 8 МБ` }, 413)
    }
  }

  // Заливка в Discord-канал
  const attachments: string[] = []
  if (files.length > 0) {
    if (!c.env.DISCORD_BOT_TOKEN) {
      return c.json({ error: 'Загрузка скринов не настроена' }, 502)
    }
    const srow = await c.env.DB.prepare(
      "SELECT setting_key, setting_value FROM guild_settings WHERE guild_id = ? AND setting_key IN ('contracts_upload_channel_id', 'contracts_log_channel_id')"
    ).bind(guildId).all()
    const sMap: Record<string, string> = {}
    for (const r of srow.results as Array<{ setting_key: string; setting_value: string }>) {
      sMap[r.setting_key] = r.setting_value
    }
    const channelId = sMap['contracts_upload_channel_id'] || sMap['contracts_log_channel_id']
    if (!channelId) {
      return c.json({ error: 'Не настроен канал загрузки скринов (админ: Уведомления)' }, 400)
    }
    const fd = new FormData()
    const pingRow = await c.env.DB.prepare(
      "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = 'contracts_ping_role_ids'"
    ).bind(guildId).first<{ setting_value: string }>()
    const pingIds = (pingRow?.setting_value || '').split(',').map((s) => s.trim()).filter(Boolean)
    const pings = pingIds.map((id) => `<@&${id}>`).join(' ')
    // Карточка отчета одним сообщением со скринами (кнопки цепляет бот)
    const [staticRow, discordUser] = await Promise.all([
      c.env.DB.prepare(
        'SELECT static FROM users WHERE discord_id = ? AND guild_id = ?'
      ).bind(who.discord_id, guildId).first<{ static: string }>(),
      fetch(`${c.env.DISCORD_API_ENDPOINT}/users/${who.discord_id}`, {
        headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` },
      }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<{ username?: string } | null>,
    ])
    const detailText = contractDetailsText(details)
    const reportFields: Array<{ name: string; value: string; inline: boolean }> = [
      { name: 'Контракт', value: contractTypeLabel(contractType), inline: true },
      { name: 'Выплата', value: String(price ?? 0), inline: true },
      { name: 'Статик #', value: String(staticRow?.static || '—'), inline: true },
    ]
    if (nickname && nickname !== who.discord_id) {
      reportFields.push({ name: 'Сдача', value: String(nickname), inline: true })
    }
    if (detailText) {
      reportFields.push({ name: 'Детали', value: detailText.slice(0, 1024), inline: false })
    }
    reportFields.push(
      { name: 'Username', value: String((discordUser as any)?.username || nickname || who.discord_id), inline: true },
      { name: 'TAG', value: `<@${who.discord_id}>`, inline: true },
      { name: 'ID', value: String(who.discord_id), inline: true },
    )
    const reportEmbed: any = {
      title: 'Отчет по контракту',
      color: 0x2e86de,
      timestamp: new Date().toISOString(),
      fields: reportFields,
    }
    fd.append('payload_json', JSON.stringify({
      content: pings || undefined,
      embeds: [reportEmbed],
    }))
    files.forEach((f, i) => fd.append(`files[${i}]`, f, f.name))
    const up = await fetch(`${c.env.DISCORD_API_ENDPOINT}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` },
      body: fd,
    })
    if (!up.ok) {
      return c.json({ error: 'Не смог загрузить скрины в Discord' }, 502)
    }
    const msg = await up.json<{ id: string; attachments: Array<{ url: string }> }>()
    for (const a of msg.attachments || []) attachments.push(a.url)
    details.upload = { channel_id: channelId, message_id: msg.id }
  }

  const res = await c.env.DB.prepare(
    'INSERT INTO contracts (guild_id, discord_id, contract_type, nickname, price, status, details, screenshot_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(guildId, who.discord_id, contractType, nickname || who.discord_id,
    price ?? 0, 'pending',
    JSON.stringify({ ...details, attachments }),
    attachments[0] || null).run()
  const row = await c.env.DB.prepare('SELECT * FROM contracts WHERE id = ?')
    .bind(res.meta.last_row_id).first()
  return c.json(row)
})

// POST /guilds/:guildId/contracts/sync - upsert от Discord-бота (по природному ключу).
// Auth: Authorization: Bearer <SYNC_SECRET>
contracts.post('/:guildId/contracts/sync', async (c) => {
  const key = c.env.SYNC_SECRET
  if (!key || c.req.header('Authorization') !== `Bearer ${key}`) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  const guildId = c.req.param('guildId')
  const body = await c.req.json<{
    ts: string; discord_id: string; contract_type: string;
    price?: number; nickname?: string; discord_username?: string; status?: string;
    static?: string; claimed_by?: string | null; claimed_at?: string | null;
    attachments?: string[] | string; details?: Record<string, any> | null;
  }>()

  if (!body.ts || !body.discord_id || !body.contract_type) {
    return c.json({ error: 'Missing ts, discord_id or contract_type' }, 400)
  }

  const st = (body.status || 'PENDING').toUpperCase()
  const status = st === 'APPROVED' ? 'approved' : st === 'REJECTED' ? 'rejected' : 'pending'
  const nick = body.nickname || body.discord_id
  // Скрины из Discord: в базу панели едут только CDN-ссылки.
  const attachments = Array.isArray(body.attachments)
    ? body.attachments.filter((u): u is string => typeof u === 'string' && !!u.trim())
    : typeof body.attachments === 'string'
      ? body.attachments.split(/[\n,]/).map((u) => u.trim()).filter(Boolean)
      : []
  // Discord шлёт нормализованные поля для расчёта выплаты; сохраняем их
  // вместе с постоянными CDN-ссылками, чтобы сайт и бот считали одно и то же.
  const incomingDetails = body.details && typeof body.details === 'object' ? body.details : null
  const detailsJson = incomingDetails
    ? JSON.stringify({ ...incomingDetails, attachments })
    : attachments.length ? JSON.stringify({ attachments }) : null

  await c.env.DB.prepare(
    `INSERT INTO users (discord_id, guild_id, discord_username, static) VALUES (?, ?, ?, ?)
     ON CONFLICT(discord_id, guild_id) DO UPDATE SET
       discord_username = COALESCE(?, discord_username),
       static = COALESCE(?, static)`
  ).bind(body.discord_id, guildId, body.discord_username || null, body.static || null,
    body.discord_username || null, body.static || null).run()

  const existing = await c.env.DB.prepare(
    'SELECT id FROM contracts WHERE guild_id = ? AND created_at = ? AND discord_id = ? AND contract_type = ?'
  ).bind(guildId, body.ts, body.discord_id, body.contract_type).first<{ id: number }>()

  if (existing) {
    const writeDetails = detailsJson ? 1 : 0
    const writeShot = attachments.length ? 1 : 0
    await c.env.DB.prepare(
      `UPDATE contracts SET price = ?, nickname = ?, status = ?,
        details = CASE WHEN ? = 1 THEN ? ELSE details END,
        screenshot_url = CASE WHEN ? = 1 THEN ? ELSE screenshot_url END,
        claimed_by = COALESCE(?, claimed_by), claimed_at = COALESCE(?, claimed_at),
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).bind(body.price ?? 0, nick, status,
      writeDetails, detailsJson,
      writeShot, attachments[0] || null,
      body.claimed_by || null, body.claimed_at || null, existing.id).run()
    return c.json({ id: existing.id, updated: true })
  }

  const res = await c.env.DB.prepare(
    'INSERT INTO contracts (guild_id, discord_id, discord_username, contract_type, nickname, price, status, created_at, claimed_by, claimed_at, details, screenshot_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(guildId, body.discord_id, body.discord_username || null, body.contract_type, nick, body.price ?? 0, status, body.ts,
    body.claimed_by || null, body.claimed_at || null,
    detailsJson,
    attachments[0] || null).run()
  return c.json({ id: res.meta.last_row_id, created: true })
})

// GET /guilds/:guildId/contracts/claim-access — может ли текущий юзер брать контракты
// (frontend скрывает кнопку; API всё равно проверяет право при самом claim).
contracts.get('/:guildId/contracts/claim-access', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  if (!who) return c.json({ error: 'Forbidden' }, 403)
  if (who.role !== 'owner' && who.role !== 'bot' && who.guild_id !== guildId) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const ids = await claimRoleIds(c.env, guildId)
  let roles: Array<{ id: string; name: string }> = []
  if (ids.length && c.env.DISCORD_BOT_TOKEN) {
    try {
      const r = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/roles`, {
        headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` },
      })
      if (r.ok) {
        const all = await r.json<Array<{ id: string; name: string }>>()
        roles = all.filter((role) => ids.includes(role.id)).map((role) => ({ id: role.id, name: role.name }))
      }
    } catch { /* покажем ID */ }
  }
  return c.json({
    allowed: await canClaimContracts(c.env, who, guildId),
    role_ids: ids,
    roles: roles.length ? roles : ids.map((id) => ({ id, name: id })),
  })
})

// GET /guilds/:guildId/contracts/manage-access — право удалять контракты (новая роль)
contracts.get('/:guildId/contracts/manage-access', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  return c.json({ allowed: !!(who && await canDeleteContracts(c.env, who, guildId)) })
})

// GET /guilds/:guildId/contracts/stats (must be before :contractId route)
contracts.get('/:guildId/contracts/stats', async (c) => {
  const guildId = c.req.param('guildId')
  const who = await caller(c, c.env)
  if (!who) return c.json({ error: 'Forbidden' }, 403)
  if (who.role !== 'owner' && who.role !== 'bot' && who.guild_id !== guildId) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  const stats = await c.env.DB.prepare(`
    SELECT
      status,
      COUNT(*) as count
    FROM contracts
    WHERE guild_id = ? AND deleted_at IS NULL
    GROUP BY status
  `).bind(guildId).all()

  return c.json(stats.results)
})

// GET /guilds/:guildId/contracts/:contractId
contracts.get('/:guildId/contracts/:contractId', async (c) => {
  const guildId = c.req.param('guildId')
  const contractId = c.req.param('contractId')
  const who = await caller(c, c.env)
  if (!who) return c.json({ error: 'Forbidden' }, 403)

  const contract: any = await c.env.DB.prepare(
    'SELECT * FROM contracts WHERE guild_id = ? AND id = ?'
  ).bind(guildId, contractId).first()

  if (!contract) {
    return c.json({ error: 'Contract not found' }, 404)
  }

  const mayManage = await canManageBonuses(c.env, who, guildId)
  if (!['owner', 'bot', 'admin', 'recruiter'].includes(who.role) && !mayManage) {
    if (contract.discord_id !== who.discord_id) return c.json({ error: 'Forbidden' }, 403)
  } else if (who.role !== 'owner' && who.role !== 'bot' && who.guild_id !== guildId) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  return c.json(await withTaker(c.env, contract))
})

// POST /guilds/:guildId/contracts/:contractId/claim - взять (staff, можно перезабрать)
contracts.post('/:guildId/contracts/:contractId/claim', async (c) => {
  const guildId = c.req.param('guildId')
  const contractId = c.req.param('contractId')
  const who = await caller(c, c.env)
  if (!who || !who.discord_id) return c.json({ error: 'Forbidden' }, 403)
  if (!(await canClaimContracts(c.env, who, guildId))) {
    return c.json({ error: 'Брать контракты может только роль из настроек «Роли»' }, 403)
  }

  const row: any = await c.env.DB.prepare(
    'SELECT * FROM contracts WHERE id = ? AND guild_id = ?'
  ).bind(contractId, guildId).first()
  if (!row) return c.json({ error: 'Contract not found' }, 404)
  if (row.status !== 'pending') return c.json({ error: 'Контракт уже обработан' }, 409)
  if (row.claimed_by && row.claimed_by !== who.discord_id && who.role !== 'owner' && who.role !== 'bot') {
    return c.json({ error: 'Этот контракт уже взял другой. Перехват — только у владельца' }, 409)
  }

  await c.env.DB.prepare(
    'UPDATE contracts SET claimed_by = ?, claimed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).bind(who.discord_id, contractId).run()
  const updated = await c.env.DB.prepare('SELECT * FROM contracts WHERE id = ?')
    .bind(contractId).first()
  return c.json(await withTaker(c.env, updated))
})
// PUT /guilds/:guildId/contracts/:contractId (admin/owner: approve/reject, только взятые)
contracts.put('/:guildId/contracts/:contractId', async (c) => {
  const guildId = c.req.param('guildId')
  const contractId = c.req.param('contractId')
  const who = await caller(c, c.env)
  if (!who || (who.role !== 'owner' && who.role !== 'bot')) {
    if (who?.role !== 'admin' || who?.guild_id !== guildId) {
      return c.json({ error: 'Forbidden' }, 403)
    }
  }
  const data = await c.req.json<any>()
  let row: any = null
  if (data.status) {
    row = await c.env.DB.prepare(
      'SELECT * FROM contracts WHERE id = ? AND guild_id = ?'
    ).bind(contractId, guildId).first()
    if (!row) return c.json({ error: 'Contract not found' }, 404)
    if (!row.claimed_by) {
      return c.json({ error: 'Сначала возьми контракт' }, 409)
    }
    // Решение принимает только взявший; владелец (и бот-синк) могут переопределить.
    if (row.claimed_by !== who?.discord_id && who?.role !== 'owner' && who?.role !== 'bot') {
      return c.json({ error: 'Контракт может решить только тот, кто его взял (или владелец)' }, 403)
    }
  }

  const updates: string[] = []
  const params: any[] = []

  if (data.status) {
    const st = String(data.status).toLowerCase()
    if (!['pending', 'approved', 'rejected', 'completed'].includes(st)) {
      return c.json({ error: 'Invalid status' }, 400)
    }
    updates.push('status = ?')
    params.push(st)
  }

  if (data.admin_notes !== undefined) {
    updates.push('admin_notes = ?')
    params.push(data.admin_notes)
  }

  if (String(data.status || '').toLowerCase() === 'rejected' && (data.reason || data.admin_notes)) {
    updates.push('reject_reason = ?')
    params.push(String(data.reason || data.admin_notes).slice(0, 1000))
  }

  if (updates.length === 0) {
    return c.json({ error: 'No fields to update' }, 400)
  }

  updates.push('updated_at = CURRENT_TIMESTAMP')
  params.push(guildId, contractId)

  await c.env.DB.prepare(
    `UPDATE contracts SET ${updates.join(', ')} WHERE guild_id = ? AND id = ?`
  ).bind(...params).run()

  // Решение по контракту (принять/отклонить) — отдельный лог в D1 и Discord.
  const newStatus = String(data.status || '').toLowerCase()
  if ((newStatus === 'approved' || newStatus === 'rejected') && row && row.status !== newStatus) {
    const action = newStatus === 'approved' ? 'contract_approve' : 'contract_reject'
    const reason = String(data.reason || data.admin_notes || row.reject_reason || '').trim()
    const actor = actorLabel(who)
    await writeActionLog(c.env, guildId, {
      action,
      entity_type: 'contract',
      entity_id: contractId,
      actor_discord_id: who?.discord_id,
      reason: newStatus === 'rejected' ? reason : null,
      details: {
        discord_id: row.discord_id,
        contract_type: row.contract_type,
        price: row.price,
        claimed_by: row.claimed_by,
      },
    })
    await postLogEmbed(c.env, guildId, {
      title: newStatus === 'approved' ? '✅ Контракт принят (сайт)' : '❌ Контракт отклонён (сайт)',
      color: newStatus === 'approved' ? 0x2ECC71 : 0xE74C3C,
      fields: [
        { name: 'Контракт', value: `#${contractId} • ${row.contract_type || '—'}`, inline: true },
        { name: 'Статус', value: newStatus, inline: true },
        { name: 'Сумма', value: String(row.price ?? 0), inline: true },
        { name: 'Пользователь', value: row.discord_id ? `<@${row.discord_id}>` : '—', inline: false },
        { name: 'Решил', value: actor, inline: false },
        ...(newStatus === 'rejected' ? [{ name: 'Причина', value: clip(reason || '—'), inline: false }] : []),
      ],
    }, 'contract')
  }

  return c.json({ message: 'Contract updated' })
})

// DELETE /guilds/:guildId/contracts/:contractId
// Отдельная функция: только роль «Управление премиями и контрактами» (и владелец).
// Причина обязательна. Контракт не исчезает бесследно, а помечается удалённым,
// чтобы бот мог снести своё зеркало и чтобы запись осталась в журнале.
contracts.delete('/:guildId/contracts/:contractId', async (c) => {
  const guildId = c.req.param('guildId')
  const contractId = c.req.param('contractId')
  const who = await caller(c, c.env)
  if (!(await canDeleteContracts(c.env, who, guildId))) {
    return c.json({ error: 'Удалять контракты может только роль «Управление премиями и контрактами» (или владелец)' }, 403)
  }

  const body = await c.req.json<{ reason?: string }>().catch(() => ({}) as any)
  const reason = String(body.reason || '').trim()
  if (!reason) return c.json({ error: 'Укажите причину удаления' }, 400)

  const row: any = await c.env.DB.prepare(
    'SELECT * FROM contracts WHERE guild_id = ? AND id = ? AND deleted_at IS NULL'
  ).bind(guildId, contractId).first()
  if (!row) return c.json({ error: 'Contract not found' }, 404)

  await c.env.DB.prepare(
    `UPDATE contracts SET deleted_at = CURRENT_TIMESTAMP, delete_reason = ?, updated_at = CURRENT_TIMESTAMP
     WHERE guild_id = ? AND id = ?`
  ).bind(reason.slice(0, 1000), guildId, contractId).run()
  // Удалённый контракт больше не считается в повышение — убираем его
  // и из списка засчитанных контрактов на сайте.
  await c.env.DB.prepare(
    `UPDATE promotion_credits SET voided = 1, voided_reason = ?
     WHERE guild_id = ? AND contract_id = ? AND COALESCE(voided, 0) = 0`
  ).bind(`Контракт удалён: ${reason}`.slice(0, 1000), guildId, contractId).run()

  const actor = actorLabel(who)
  await writeActionLog(c.env, guildId, {
    action: 'contract_delete',
    entity_type: 'contract',
    entity_id: contractId,
    actor_discord_id: who?.discord_id,
    reason,
    details: {
      discord_id: row.discord_id,
      contract_type: row.contract_type,
      price: row.price,
      status: row.status,
      claimed_by: row.claimed_by,
    },
  })
  await postLogEmbed(c.env, guildId, {
    title: '🗑️ Контракт удалён (сайт)',
    color: 0xE74C3C,
    fields: [
      { name: 'Контракт', value: `#${contractId} • ${row.contract_type || '—'}`, inline: true },
      { name: 'Статус', value: String(row.status || '—'), inline: true },
      { name: 'Сумма', value: String(row.price ?? 0), inline: true },
      { name: 'Пользователь', value: row.discord_id ? `<@${row.discord_id}>` : '—', inline: false },
      { name: 'Удалил', value: actor, inline: false },
      { name: 'Причина', value: clip(reason), inline: false },
    ],
  }, 'contract_delete')

  return c.json({ message: 'Contract deleted', reason })
})

export const contractsRoutes = contracts
