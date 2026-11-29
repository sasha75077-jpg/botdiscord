import { Hono } from 'hono'
import type { Env } from '../index'
import { verifyToken } from './auth'
import { requireAuth } from './_auth'
import { LOG_CHANNEL_SETTING_KEYS } from './_log'
import { contractBasePrice } from '../contract-value'

const guilds = new Hono<{ Bindings: Env }>()

// Сентеннельные значения (>1 млн) означают «ранг только от администратора»,
// а не реальное число контрактов. В прогрессе такие требования скрываем.
function reqOrNull(value: unknown): number | null {
  const n = Number(value || 0)
  if (!Number.isFinite(n) || n > 1_000_000) return null
  return n
}

// Активная неделя премий по МСК. До понедельника 07:00 МСК неделя ещё
// открыта, поэтому в понедельник early morning считаем прошлую неделю.
function activeBonusWeek(): { week_start: string; week_end: string; deadline_ms: number; locked: boolean } {
  const shifted = new Date(Date.now() + 3 * 3600000)
  let day = (shifted.getUTCDay() + 6) % 7
  if (day === 0 && shifted.getUTCHours() < 7) day = 7 // понедельник до 07:00 -> прошлая неделя
  const mon = new Date(Date.UTC(
    shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() - day
  ))
  const sun = new Date(mon.getTime() + 6 * 86400000)
  const weekStart = mon.toISOString().slice(0, 10)
  const weekEnd = sun.toISOString().slice(0, 10)
  const deadline = Date.parse(`${weekEnd}T00:00:00Z`) + 28 * 3600000
  return { week_start: weekStart, week_end: weekEnd, deadline_ms: deadline, locked: Date.now() > deadline }
}

// GET /guilds/
guilds.get('/', async (c) => {
  if (!(await requireAuth(c, c.env))) return c.json({ error: 'Forbidden' }, 403)
  const result = await c.env.DB.prepare(
    'SELECT guild_id, guild_name, is_active, joined_at FROM guilds WHERE is_active = 1'
  ).all()

  return c.json(result.results)
})

// GET /guilds/:guildId
guilds.get('/:guildId', async (c) => {
  const guildId = c.req.param('guildId')
  if (!(await requireAuth(c, c.env, guildId))) return c.json({ error: 'Forbidden' }, 403)

  const guild = await c.env.DB.prepare(
    'SELECT * FROM guilds WHERE guild_id = ?'
  ).bind(guildId).first()

  if (!guild) {
    return c.json({ error: 'Guild not found' }, 404)
  }

  const counts = await c.env.DB.prepare(
    `SELECT
      (SELECT COUNT(*) FROM users WHERE guild_id = ?) as total_users,
      (SELECT COUNT(*) FROM contracts WHERE guild_id = ?) as total_contracts,
      (SELECT COUNT(*) FROM contracts WHERE guild_id = ? AND status = 'pending') as pending_contracts`
  ).bind(guildId, guildId, guildId).first()

  return c.json({ ...guild, ...counts })
})

// GET /guilds/:guildId/settings
guilds.get('/:guildId/settings', async (c) => {
  const guildId = c.req.param('guildId')
  if (!(await requireAuth(c, c.env, guildId))) return c.json({ error: 'Forbidden' }, 403)

  const settings = await c.env.DB.prepare(
    'SELECT * FROM guild_settings WHERE guild_id = ?'
  ).bind(guildId).all()

  const settingsObj: Record<string, string> = {}
  const updatedObj: Record<string, string> = {}
  for (const setting of settings.results) {
    settingsObj[setting.setting_key as string] = setting.setting_value as string
    updatedObj[setting.setting_key as string] = setting.updated_at as string
  }

  return c.json({ settings: settingsObj, updated_at: updatedObj })
})

// PUT /guilds/:guildId/settings
// panel_admin_role_ids меняет только owner; остальные ключи - admin+ своего сервера
guilds.put('/:guildId/settings', async (c) => {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const token = header.substring(7)
  const isBot = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET
  let role: string | null = null
  let tokenGuild: string | undefined
  if (!isBot) {
    const payload: any = await verifyToken(token, c.env.SECRET_KEY)
    if (!payload) {
      return c.json({ error: 'Forbidden' }, 403)
    }
    role = payload.role as string
    tokenGuild = payload.guild_id as string | undefined
  }

  const guildId = c.req.param('guildId')
  const { settings } = await c.req.json<{ settings: Record<string, string> }>()

  if (!settings || typeof settings !== 'object') {
    return c.json({ error: 'Missing settings' }, 400)
  }

  if (!isBot && role !== 'owner' && tokenGuild !== guildId) {
    return c.json({ error: 'Not an admin of this guild' }, 403)
  }
  if (!isBot && role !== 'owner' && role !== 'admin') {
    return c.json({ error: 'Admin access required' }, 403)
  }
  if (!isBot && role !== 'owner') {
    const ownerOnly = [
      'panel_admin_role_ids', 'bonus_manage_role_ids', 'action_log_channel_id',
      ...LOG_CHANNEL_SETTING_KEYS,
    ]
    if (ownerOnly.some((key) => key in settings)) {
      return c.json({ error: 'Only owner can bind these roles/channels' }, 403)
    }
  }

  // Update each setting
  for (const [key, value] of Object.entries(settings)) {
    await c.env.DB.prepare(
      `INSERT INTO guild_settings (guild_id, setting_key, setting_value, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(guild_id, setting_key) DO UPDATE SET setting_value = ?, updated_at = CURRENT_TIMESTAMP`
    ).bind(guildId, key, value, value).run()
  }

  return c.json({ message: 'Settings updated' })
})

// GET /guilds/:guildId/modules
guilds.get('/:guildId/modules', async (c) => {
  const guildId = c.req.param('guildId')
  if (!(await requireAuth(c, c.env, guildId))) return c.json({ error: 'Forbidden' }, 403)

  const modules = await c.env.DB.prepare(
    'SELECT * FROM guild_modules WHERE guild_id = ?'
  ).bind(guildId).all()

  return c.json({ modules: modules.results })
})

// PUT /guilds/:guildId/modules/:moduleName (admin своего сервера / owner / бот)
guilds.put('/:guildId/modules/:moduleName', async (c) => {
  const caller = await requireAuth(c, c.env)
  if (!caller) return c.json({ error: 'Forbidden' }, 403)
  const guildId = c.req.param('guildId')
  if (!caller.isBot && caller.role !== 'owner' && caller.guild_id !== guildId) {
    return c.json({ error: 'Not an admin of this guild' }, 403)
  }
  if (!caller.isBot && caller.role !== 'owner' && caller.role !== 'admin') {
    return c.json({ error: 'Admin access required' }, 403)
  }
  const moduleName = c.req.param('moduleName')
  const isEnabled = c.req.query('is_enabled') === 'true'

  await c.env.DB.prepare(
    `INSERT INTO guild_modules (guild_id, module_name, is_enabled)
     VALUES (?, ?, ?)
     ON CONFLICT(guild_id, module_name) DO UPDATE SET is_enabled = ?`
  ).bind(guildId, moduleName, isEnabled ? 1 : 0, isEnabled ? 1 : 0).run()

  return c.json({ message: 'Module updated' })
})

// GET /guilds/:guildId/discord-roles - роли сервера из Discord (для выпадающих списков)
guilds.get('/:guildId/discord-roles', async (c) => {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const token = header.substring(7)
  const isBot = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET
  if (!isBot) {
    const payload: any = await verifyToken(token, c.env.SECRET_KEY)
    if (!payload || (payload.role !== 'owner' && payload.role !== 'admin')) {
      return c.json({ error: 'Admin access required' }, 403)
    }
  }

  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: 'Discord bot token not configured' }, 502)
  }

  const guildId = c.req.param('guildId')
  const resp = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/roles`, {
    headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` },
  })
  if (!resp.ok) {
    return c.json({ error: 'Failed to fetch Discord roles' }, 502)
  }
  const roles = await resp.json<Array<{ id: string; name: string; color: number; position: number }>>()
  return c.json({
    roles: roles
      .map((r) => ({ id: r.id, name: r.name, color: r.color, position: r.position }))
      .sort((a, b) => b.position - a.position),
  })
})

// GET /guilds/:guildId/discord-members - участники сервера для выбора при выдаче роли
guilds.get('/:guildId/discord-members', async (c) => {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) return c.json({ error: 'Forbidden' }, 403)
  const token = header.substring(7)
  const isBot = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET
  const guildId = c.req.param('guildId')
  if (!isBot) {
    const payload: any = await verifyToken(token, c.env.SECRET_KEY)
    if (!payload || (payload.role !== 'owner' && payload.role !== 'admin')) {
      return c.json({ error: 'Admin access required' }, 403)
    }
    if (payload.role !== 'owner' && payload.guild_id !== guildId) {
      return c.json({ error: 'Forbidden' }, 403)
    }
  }
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: 'Discord bot token not configured' }, 502)
  }

  // Discord отдаёт максимум 1000 участников за запрос — листаем по after.
  const raw: Array<{
    user: { id: string; username: string; global_name?: string | null; avatar: string | null; bot?: boolean };
  }> = []
  let after: string | null = null
  for (let page = 0; page < 5; page++) {
    const url = `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members?limit=1000`
      + (after ? `&after=${encodeURIComponent(after)}` : '')
    const resp = await fetch(url, { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } })
    if (!resp.ok) return c.json({ error: 'Failed to fetch Discord members' }, 502)
    const chunk = await resp.json<typeof raw>()
    raw.push(...chunk)
    if (chunk.length < 1000) break
    after = chunk[chunk.length - 1]?.user?.id || null
    if (!after) break
  }

  const perms = await c.env.DB.prepare(
    'SELECT discord_id, role FROM permissions WHERE guild_id = ?'
  ).bind(guildId).all()
  const permMap: Record<string, string> = {}
  for (const p of perms.results as Array<{ discord_id: string; role: string }>) {
    permMap[p.discord_id] = p.role
  }

  const members = raw
    .filter((m) => m.user && !m.user.bot)
    .map((m) => ({
      discord_id: m.user.id,
      username: m.user.global_name || m.user.username,
      handle: m.user.username,
      avatar: m.user.avatar
        ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=128`
        : null,
      panel_role: permMap[m.user.id] || null,
    }))
    .sort((a, b) => a.username.localeCompare(b.username))

  return c.json({ members, total: members.length })
})

// GET /guilds/:guildId/discord-channels - текстовые каналы (для выбора логов)
guilds.get('/:guildId/discord-channels', async (c) => {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const token = header.substring(7)
  const isBot = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET
  if (!isBot) {
    const payload: any = await verifyToken(token, c.env.SECRET_KEY)
    if (!payload || (payload.role !== 'owner' && payload.role !== 'admin')) {
      return c.json({ error: 'Admin access required' }, 403)
    }
  }

  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: 'Discord bot token not configured' }, 502)
  }

  const guildId = c.req.param('guildId')
  const resp = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/channels`, {
    headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` },
  })
  if (!resp.ok) {
    return c.json({ error: 'Failed to fetch Discord channels' }, 502)
  }
  const channels = await resp.json<Array<{ id: string; name: string; type: number; parent_id?: string }>>()
  return c.json({
    channels: channels
      .filter((ch) => ch.type === 0 || ch.type === 5)
      .map((ch) => ({ id: ch.id, name: ch.name, type: ch.type })),
  })
})

// GET /guilds/:guildId/dashboard - сводка для дешборда юзера
guilds.get('/:guildId/dashboard', async (c) => {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const payload: any = await verifyToken(header.substring(7), c.env.SECRET_KEY)
  if (!payload) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const isOwner = payload.user_type === 'owner'

  const guildId = c.req.param('guildId')
  if (!isOwner && payload.guild_id !== guildId) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  if (!isOwner && !payload.discord_id) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const discordId = (payload.discord_id || '') as string

  // Онлайн/всего участников + имя сервера
  let membersTotal: number | null = null
  let membersOnline: number | null = null
  let guildName: string | null = null
  if (c.env.DISCORD_BOT_TOKEN) {
    try {
      const resp = await fetch(
        `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}?with_counts=true`,
        { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
      )
      if (resp.ok) {
        const g = await resp.json<{
          approximate_member_count?: number; approximate_presence_count?: number; name?: string
        }>()
        membersTotal = g.approximate_member_count ?? null
        membersOnline = g.approximate_presence_count ?? null
        guildName = g.name ?? null
      }
    } catch { /* ignore */ }
  }

  const roles = await c.env.DB.prepare(
    `SELECT role, COUNT(*) as c FROM permissions WHERE guild_id = ? AND role IN ('admin','recruiter') GROUP BY role`
  ).bind(guildId).all()
  let admins = 0
  let recruiters = 0
  for (const r of roles.results as Array<{ role: string; c: number }>) {
    if (r.role === 'admin') admins = r.c
    if (r.role === 'recruiter') recruiters = r.c
  }

  const mine = await c.env.DB.prepare(
    `SELECT status, COUNT(*) as c FROM contracts WHERE guild_id = ? AND discord_id = ? GROUP BY status`
  ).bind(guildId, discordId).all()
  const myContracts = { total: 0, approved: 0, pending: 0, rejected: 0 } as Record<string, number>
  for (const r of mine.results as Array<{ status: string; c: number }>) {
    myContracts.total += r.c
    if (r.status in myContracts) myContracts[r.status] = r.c
  }

  // Профиль: итоги за всё время (без фильтра по неделям).
  const allTimeBonus = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(amount), 0) as s, COUNT(*) as c FROM bonus_reports
     WHERE guild_id = ? AND recipient_discord_id = ? AND status = 'approved'`
  ).bind(guildId, discordId).first<{ s: number; c: number }>()

  const byTypeRows = await c.env.DB.prepare(
    `SELECT contract_type, COUNT(*) as c FROM contracts
     WHERE guild_id = ? AND discord_id = ? AND status = 'approved'
     GROUP BY contract_type ORDER BY c DESC`
  ).bind(guildId, discordId).all<{ contract_type: string; c: number }>()

  const acceptedContracts = await c.env.DB.prepare(
    `SELECT id, contract_type, price, created_at FROM contracts
     WHERE guild_id = ? AND discord_id = ? AND status = 'approved'
     ORDER BY created_at DESC LIMIT 300`
  ).bind(guildId, discordId).all()

  const recent = await c.env.DB.prepare(
    'SELECT id, contract_type, price, status, created_at FROM contracts WHERE guild_id = ? AND discord_id = ? ORDER BY created_at DESC LIMIT 5'
  ).bind(guildId, discordId).all()

  // Стата по команде: контракты + премия текущей недели с разбивкой (только стаффу)
  const staff: any[] = []
  const callerRole = payload.role as string | undefined
  if (payload.user_type === 'owner' || callerRole === 'admin') {
    try {
      const prow = await c.env.DB.prepare(
        "SELECT discord_id, role FROM permissions WHERE guild_id = ? AND role IN ('admin','recruiter')"
      ).bind(guildId).all()
      const activeWeek = activeBonusWeek()
      const ws = activeWeek.week_start
      const we = activeWeek.week_end
      const prices = await c.env.DB.prepare('SELECT item_key, price FROM prices').all()
      const pmap: Record<string, number> = {}
      for (const pr of prices.results as Array<{ item_key: string; price: number }>) {
        pmap[pr.item_key] = Number(pr.price || 0)
      }
      const ranks = await c.env.DB.prepare(
        'SELECT role_id, sort_order FROM ranks WHERE guild_id = ?'
      ).bind(guildId).all()
      for (const p of prow.results as Array<{ discord_id: string; role: string }>) {
        const cc = await c.env.DB.prepare(
          `SELECT status, COUNT(*) as c FROM contracts WHERE guild_id = ? AND discord_id = ? GROUP BY status`
        ).bind(guildId, p.discord_id).all()
        const counts = { total: 0, approved: 0, pending: 0, rejected: 0 } as Record<string, number>
        for (const r of cc.results as Array<{ status: string; c: number }>) {
          counts.total += r.c
          if (r.status in counts) counts[r.status] = r.c
        }
        // Контракты недели по типам (ISO + DD.MM.YYYY)
        const wc = await c.env.DB.prepare(
          `SELECT contract_type, price, details, created_at FROM contracts
           WHERE guild_id = ? AND discord_id = ? AND status = 'approved'`
        ).bind(guildId, p.discord_id).all()
        const byType: Record<string, number> = {}
        let weekContracts = 0
        let weekRank = 0
        let weekTuning = 0
        let weekCount = 0
        let rankSort = 0
        try {
          if (c.env.DISCORD_BOT_TOKEN) {
            const mresp = await fetch(
              `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${p.discord_id}`,
              { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
            )
            if (mresp.ok) {
              const member = await mresp.json<{ roles: string[] }>()
              for (const r of ranks.results as Array<{ role_id: string; sort_order: number }>) {
                if (r.role_id && (member.roles || []).includes(r.role_id)) {
                  rankSort = Math.max(rankSort, r.sort_order || 0)
                }
              }
            }
          }
        } catch { /* ignore */ }
        for (const w of wc.results as any[]) {
          const s = String(w.created_at || '')
          let d = ''
          let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
          if (m) d = `${m[1]}-${m[2]}-${m[3]}`
          else {
            m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s)
            if (m) d = `${m[3]}-${m[2]}-${m[1]}`
          }
          if (!d || d < ws || d > we) continue
          weekCount++
          const ct = w.contract_type as string
          byType[ct] = (byType[ct] || 0) + 1
          let det: any = {}
          try { det = JSON.parse(w.details || '{}') } catch { /* ignore */ }
          const base = contractBasePrice(ct, w.price, det, pmap)
          weekContracts += base
          if (ct === 'товары' || ct === 'металлургия-сдача') weekRank += rankSort * 1000
          if (ct === 'тюнинг' || ct === 'курьер-еды') weekTuning += rankSort * 100
        }
        const bw = await c.env.DB.prepare(
          `SELECT COALESCE(SUM(amount), 0) as s FROM bonus_reports
           WHERE guild_id = ? AND recipient_discord_id = ? AND status = 'approved'
           AND week_start = ? AND week_end = ?`
        ).bind(guildId, p.discord_id, ws, we).first<{ s: number }>()
        let username: string | null = null
        try {
          if (c.env.DISCORD_BOT_TOKEN) {
            const ur = await fetch(`${c.env.DISCORD_API_ENDPOINT}/users/${p.discord_id}`, {
              headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` },
            })
            if (ur.ok) {
              const uj = await ur.json<{ username: string }>()
              username = uj.username
            }
          }
        } catch { /* ignore */ }
        staff.push({
          discord_id: p.discord_id,
          username,
          role: p.role,
          contracts: counts,
          bonus_week: bw?.s || 0,
          week: {
            week_start: ws,
            week_end: we,
            count: weekCount,
            by_type: byType,
            contracts: weekContracts,
            rank: weekRank,
            tuning: weekTuning,
            total: weekContracts + weekRank + weekTuning,
          },
        })
      }
    } catch { /* ignore */ }
  }

  // Ранг по Discord-ролям
  let myRank: string | null = null
  let myRankId: number | null = null
  let rankRows: Array<{ id: number; name: string; role_id: string; sort_order: number }> = []
  try {
    if (c.env.DISCORD_BOT_TOKEN) {
      const mresp = await fetch(
        `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`,
        { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
      )
      if (mresp.ok) {
        const member = await mresp.json<{ roles: string[] }>()
        const ranks = await c.env.DB.prepare(
          'SELECT id, name, role_id, sort_order FROM ranks WHERE guild_id = ?'
        ).bind(guildId).all()
        rankRows = ranks.results as typeof rankRows
        let best: typeof rankRows[0] | null = null
        for (const r of rankRows) {
          if (r.role_id && (member.roles || []).includes(r.role_id)) {
            if (!best || r.sort_order > best.sort_order) best = r
          }
        }
        if (best) {
          myRank = best.name
          myRankId = best.id
        }
      }
    }
  } catch { /* ignore */ }

  // Прогресс до следующего ранга
  let progress: any = null
  try {
    if (myRankId !== null) {
      const sorted = [...rankRows].sort((a, b) => a.sort_order - b.sort_order)
      const idx = sorted.findIndex((r) => r.id === myRankId)
      const next = sorted[idx + 1]
      if (next) {
        // Источник истины — счётчики из bot.db (daily-антидубль и вычеты после
        // повышений). Раньше считали все approved-контракты, из-за чего прогресс
        // завышался и не совпадал с Discord-панелью.
        const u: any = await c.env.DB.prepare(
          `SELECT family_total, tuning_total, surname_changed FROM users WHERE guild_id = ? AND discord_id = ?`
        ).bind(guildId, discordId).first()
        const famCount: any = await c.env.DB.prepare(
          `SELECT COUNT(*) as c FROM contracts WHERE guild_id = ? AND discord_id = ?
           AND status = 'approved' AND contract_type NOT IN
           ('тюнинг', 'курьер-еды', 'активация', 'металлургия добыча', 'металлургия-добыча',
            'агитации маркетплейс', 'агитации-маркетплейс', 'агитации wn', 'агитации-wn')`
        ).bind(guildId, discordId).first()
        const perCount: any = await c.env.DB.prepare(
          `SELECT COUNT(*) as c FROM contracts WHERE guild_id = ? AND discord_id = ?
           AND status = 'approved' AND contract_type IN ('тюнинг', 'курьер-еды')`
        ).bind(guildId, discordId).first()
        const fam = u ? { c: Number(u.family_total || 0) } : (famCount || { c: 0 })
        const per = u ? { c: Number(u.tuning_total || 0) } : (perCount || { c: 0 })
        const reqMain = await c.env.DB.prepare(
          'SELECT family_contracts, admin_only FROM rank_requirements_main WHERE rank_from = ? AND rank_to = ?'
        ).bind(myRankId, next.id).first<{ family_contracts: number; admin_only: number }>()
        const reqAlt = await c.env.DB.prepare(
          'SELECT family_contracts, tuning_contracts, require_surname_change, admin_only FROM rank_requirements_alt WHERE rank_from = ? AND rank_to = ?'
        ).bind(myRankId, next.id).first<{ family_contracts: number; tuning_contracts: number; require_surname_change: number; admin_only: number }>()
        const adminOnly = !!Number(reqMain?.admin_only || 0) || !!Number(reqAlt?.admin_only || 0) ||
          [reqMain?.family_contracts, reqAlt?.family_contracts, reqAlt?.tuning_contracts]
            .some((v) => Number(v || 0) > 1_000_000)
        progress = {
          next_rank: next.name,
          admin_only: adminOnly,
          family_done: fam?.c || 0,
          family_need: reqOrNull(reqMain?.family_contracts),
          personal_done: per?.c || 0,
          personal_need: reqOrNull(reqAlt?.tuning_contracts),
          alt_family_need: reqOrNull(reqAlt?.family_contracts),
          surname_required: !!Number(reqAlt?.require_surname_change || 0),
          surname_changed: !!Number(u?.surname_changed || 0),
        }
      }
    }
  } catch { /* ignore */ }

  return c.json({
    guild_name: guildName,
    members_total: membersTotal,
    members_online: membersOnline,
    admins,
    recruiters,
    my_contracts: myContracts,
    my_contracts_completed_all_time: myContracts.approved || 0,
    my_contracts_by_type_all_time: byTypeRows.results,
    my_accepted_contracts_all_time: acceptedContracts.results,
    my_bonus_total_all_time: allTimeBonus?.s || 0,
    my_bonus_reports_all_time: allTimeBonus?.c || 0,
    bonus_week: activeBonusWeek(),
    my_recent: recent.results,
    my_rank: myRank,
    progress,
    staff,
  })
})

// GET /guilds/:guildId/family - члены семьи (роль FAMQ) со статистикой (admin/owner)
guilds.get('/:guildId/family', async (c) => {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const token = header.substring(7)
  const isBot = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET
  if (!isBot) {
    const payload: any = await verifyToken(token, c.env.SECRET_KEY)
    if (!payload || (payload.role !== 'owner' && payload.role !== 'admin')) {
      return c.json({ error: 'Admin access required' }, 403)
    }
    if (payload.role !== 'owner' && payload.guild_id !== c.req.param('guildId')) {
      return c.json({ error: 'Forbidden' }, 403)
    }
  }

  const guildId = c.req.param('guildId')
  const famRow = await c.env.DB.prepare(
    "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = 'family_member_role_ids'"
  ).bind(guildId).first<{ setting_value: string }>()
  const famIds = (famRow?.setting_value || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (famIds.length === 0) {
    return c.json({ error: 'Не настроены семейные роли (страница Роли)' }, 400)
  }
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: 'Discord bot token not configured' }, 502)
  }

  const resp = await fetch(
    `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members?limit=1000`,
    { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
  )
  if (!resp.ok) {
    return c.json({ error: 'Failed to fetch Discord members' }, 502)
  }
  const members = await resp.json<Array<{
    user: { id: string; username: string; avatar: string | null };
    roles: string[];
  }>>()
  const family = members.filter((m) => (m.roles || []).some((r) => famIds.includes(r)))

  const perms = await c.env.DB.prepare(
    'SELECT discord_id, role FROM permissions WHERE guild_id = ?'
  ).bind(guildId).all()
  const permMap: Record<string, string> = {}
  for (const p of perms.results as Array<{ discord_id: string; role: string }>) {
    permMap[p.discord_id] = p.role
  }
  const stats = await c.env.DB.prepare(
    'SELECT discord_id, status, COUNT(*) as c FROM contracts WHERE guild_id = ? GROUP BY discord_id, status'
  ).bind(guildId).all()
  const statMap: Record<string, any> = {}
  for (const s of stats.results as Array<{ discord_id: string; status: string; c: number }>) {
    const e = (statMap[s.discord_id] = statMap[s.discord_id] || { total: 0, approved: 0, pending: 0, rejected: 0 })
    e.total += s.c
    if (s.status in e) e[s.status] = s.c
  }

  return c.json({
    members: family.map((m) => ({
      discord_id: m.user.id,
      username: m.user.username,
      avatar: m.user.avatar
        ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=128`
        : null,
      panel_role: permMap[m.user.id] || 'user',
      contracts: statMap[m.user.id] || { total: 0, approved: 0, pending: 0, rejected: 0 },
    })),
  })
})

// GET /guilds/:guildId/leaderboard - таблица семьи: контракты и прогресс (все участники сервера)
guilds.get('/:guildId/leaderboard', async (c) => {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const payload: any = await verifyToken(header.substring(7), c.env.SECRET_KEY)
  if (!payload?.discord_id) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  const guildId = c.req.param('guildId')
  if (payload.user_type !== 'owner' && payload.guild_id !== guildId) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  const famRow = await c.env.DB.prepare(
    "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = 'family_member_role_ids'"
  ).bind(guildId).first<{ setting_value: string }>()
  const famIds = (famRow?.setting_value || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (famIds.length === 0 || !c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: 'Не настроены семейные роли' }, 400)
  }

  const resp = await fetch(
    `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members?limit=1000`,
    { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
  )
  if (!resp.ok) {
    return c.json({ error: 'Failed to fetch members' }, 502)
  }
  const members = await resp.json<Array<{
    user: { id: string; username: string; avatar: string | null };
    roles: string[];
  }>>()
  const family = members.filter((m) => (m.roles || []).some((r) => famIds.includes(r)))

  const ranks = await c.env.DB.prepare(
    'SELECT id, name, role_id, sort_order FROM ranks WHERE guild_id = ? ORDER BY sort_order ASC'
  ).bind(guildId).all()
  const rankRows = ranks.results as Array<{ id: number; name: string; role_id: string; sort_order: number }>
  const reqMain = await c.env.DB.prepare('SELECT rank_from, rank_to, family_contracts, admin_only FROM rank_requirements_main').all()
  const reqAlt = await c.env.DB.prepare('SELECT rank_from, rank_to, family_contracts, tuning_contracts, require_surname_change, admin_only FROM rank_requirements_alt').all()
  const mainMap: Record<string, number> = {}
  const mainAdmin: Record<string, boolean> = {}
  for (const r of reqMain.results as Array<{ rank_from: number; rank_to: number; family_contracts: number; admin_only: number }>) {
    const key = `${r.rank_from}->${r.rank_to}`
    mainMap[key] = r.family_contracts
    mainAdmin[key] = !!Number(r.admin_only || 0)
  }
  const altMap: Record<string, { family_contracts: number; tuning_contracts: number; require_surname_change: number; admin_only: number }> = {}
  for (const r of reqAlt.results as Array<{ rank_from: number; rank_to: number; family_contracts: number; tuning_contracts: number; require_surname_change: number; admin_only: number }>) {
    altMap[`${r.rank_from}->${r.rank_to}`] = r
  }

  const syncedTotals = await c.env.DB.prepare(
    `SELECT discord_id, family_total, tuning_total, surname_changed FROM users WHERE guild_id = ?`
  ).bind(guildId).all()
  const famCounts = await c.env.DB.prepare(
    `SELECT discord_id, COUNT(*) as c FROM contracts WHERE guild_id = ? AND status = 'approved'
     AND contract_type NOT IN ('тюнинг', 'курьер-еды', 'активация', 'металлургия добыча',
     'металлургия-добыча', 'агитации маркетплейс', 'агитации-маркетплейс', 'агитации wn', 'агитации-wn')
     GROUP BY discord_id`
  ).bind(guildId).all()
  const perCounts = await c.env.DB.prepare(
    `SELECT discord_id, COUNT(*) as c FROM contracts WHERE guild_id = ? AND status = 'approved'
     AND contract_type IN ('тюнинг', 'курьер-еды') GROUP BY discord_id`
  ).bind(guildId).all()
  const famMap: Record<string, number> = {}
  for (const r of famCounts.results as Array<{ discord_id: string; c: number }>) famMap[r.discord_id] = r.c
  const perMap: Record<string, number> = {}
  const surnameMap: Record<string, boolean> = {}
  for (const r of perCounts.results as Array<{ discord_id: string; c: number }>) perMap[r.discord_id] = r.c
  for (const r of syncedTotals.results as Array<{ discord_id: string; family_total: number; tuning_total: number; surname_changed: number }>) {
    famMap[r.discord_id] = Number(r.family_total || 0)
    perMap[r.discord_id] = Number(r.tuning_total || 0)
    surnameMap[r.discord_id] = !!Number(r.surname_changed || 0)
  }

  const sorted = [...rankRows].sort((a, b) => a.sort_order - b.sort_order)
  const board = family.map((m) => {
    let best: typeof rankRows[0] | null = null
    for (const r of rankRows) {
      if (r.role_id && (m.roles || []).includes(r.role_id)) {
        if (!best || r.sort_order > best.sort_order) best = r
      }
    }
    let next: typeof rankRows[0] | null = null
    let need: { family: number | null; altFamily: number | null; personal: number | null; surname: boolean; adminOnly: boolean } = {
      family: null, altFamily: null, personal: null, surname: false, adminOnly: false,
    }
    if (best) {
      const idx = sorted.findIndex((r) => r.id === best!.id)
      const nx = sorted[idx + 1]
      if (nx) {
        next = nx
        const alt = altMap[`${best.id}->${nx.id}`]
        need = {
          family: reqOrNull(mainMap[`${best.id}->${nx.id}`]),
          altFamily: reqOrNull(alt?.family_contracts),
          personal: reqOrNull(alt?.tuning_contracts),
          surname: !!Number(alt?.require_surname_change || 0),
          adminOnly: !!mainAdmin[`${best.id}->${nx.id}`] || !!Number(alt?.admin_only || 0) ||
            [
              mainMap[`${best.id}->${nx.id}`], alt?.family_contracts, alt?.tuning_contracts,
            ].some((v) => Number(v || 0) > 1_000_000),
        }
      }
    }
    return {
      discord_id: m.user.id,
      username: m.user.username,
      avatar: m.user.avatar
        ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=128`
        : null,
      rank: best?.name || null,
      rank_order: best?.sort_order || 0,
      next_rank: next?.name || null,
      admin_only: need.adminOnly,
      family_done: famMap[m.user.id] || 0,
      family_need: need.family,
      alt_family_need: need.altFamily,
      personal_done: perMap[m.user.id] || 0,
      personal_need: need.personal,
      surname_required: need.surname,
      surname_changed: !!surnameMap[m.user.id],
    }
  })
  board.sort((a, b) => b.rank_order - a.rank_order || b.family_done - a.family_done)

  return c.json({ members: board })
})

export const guildsRoutes = guilds
