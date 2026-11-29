import { Hono } from 'hono'
import type { Env } from '../index'
import { getAuth, requireAuth } from './_auth'
import { getSetting, writeActionLog, actorLabel, clip } from './_log'
import {
  ACTIVATION_SETTING_KEYS,
  SET_ACTIVATION_CHANNEL,
  SET_ACTIVATION_PING_ROLE,
  SET_ACTIVATION_AUTO,
  SET_ACTIVATION_INTERVAL,
  SET_CD_CHANNEL,
  SET_CD_ROLE,
  activationScope,
  cooldownSeconds,
  cooldownUntil,
  remainingSeconds,
  isActivatable,
} from '../contract-activation'
import { CONTRACT_TYPE_LABELS } from '../contract-details'

export { ACTIVATION_SETTING_KEYS }

const activations = new Hono<{ Bindings: Env }>()

const CONTRACT_TYPES = Object.keys(CONTRACT_TYPE_LABELS).filter(isActivatable)

function label(type: string): string {
  return CONTRACT_TYPE_LABELS[type] || type
}

function fmtDuration(seconds: number): string {
  if (seconds <= 0) return 'Готово'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const parts: string[] = []
  if (h) parts.push(`${h}ч`)
  if (m) parts.push(`${m}м`)
  if (s || !parts.length) parts.push(`${s}с`)
  return parts.join(' ')
}

export async function sendDiscordChannel(env: Env, channelId: string, payload: any): Promise<boolean> {
  if (!/^\d+$/.test(channelId) || !env.DISCORD_BOT_TOKEN) return false
  try {
    const r = await fetch(`${env.DISCORD_API_ENDPOINT}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    if (!r.ok) {
      console.warn('[activations] channel post failed', r.status)
      return false
    }
    return true
  } catch (e) {
    console.warn('[activations] channel post error', e)
    return false
  }
}

export async function sendDiscordDm(env: Env, discordId: string, payload: any): Promise<boolean> {
  if (!/^\d+$/.test(discordId) || !env.DISCORD_BOT_TOKEN) return false
  try {
    const dm = await fetch(`${env.DISCORD_API_ENDPOINT}/users/@me/channels`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ recipient_id: discordId }),
    })
    if (!dm.ok) {
      console.warn('[activations] DM channel open failed', dm.status)
      return false
    }
    const ch = await dm.json<{ id: string }>()
    return sendDiscordChannel(env, ch.id, payload)
  } catch (e) {
    console.warn('[activations] DM error', e)
    return false
  }
}

function embedPayload(opts: {
  title: string
  description: string
  color?: number
  fields?: Array<{ name: string; value: string; inline?: boolean }>
  content?: string
}) {
  const payload: any = {
    embeds: [{
      title: clip(opts.title, 256),
      description: clip(opts.description, 4000),
      color: opts.color ?? 0x9B7BFF,
      fields: (opts.fields || []).map((f) => ({
        name: clip(f.name, 256), value: clip(f.value || '—', 1000), inline: !!f.inline,
      })),
      timestamp: new Date().toISOString(),
    }],
  }
  if (opts.content) payload.content = clip(opts.content, 1900)
  return payload
}

async function notifyActivation(env: Env, guildId: string, row: any): Promise<boolean> {
  const scope = row.scope
  const title = label(row.contract_type)
  const payload = embedPayload({
    title: scope === 'personal' ? `🟢 Личный контракт: ${title}` : `🟢 Контракт активен: ${title}`,
    description: scope === 'personal'
      ? 'Контракт активирован. Можно приступать к выполнению.'
      : 'Гос-контракт активен. Можно приступать к выполнению.',
    color: 0x2ECC71,
    fields: [
      { name: 'Тип', value: title, inline: true },
      { name: 'Кто активировал', value: row.activated_by ? `<@${row.activated_by}>` : '—', inline: true },
    ],
  })

  if (scope === 'personal') {
    return row.discord_id ? sendDiscordDm(env, String(row.discord_id), payload) : false
  }

  let channelId = (await getSetting(env, guildId, SET_ACTIVATION_CHANNEL)).trim()
  if (!channelId) channelId = (await getSetting(env, guildId, SET_CD_CHANNEL)).trim()
  const roleId = (await getSetting(env, guildId, SET_ACTIVATION_PING_ROLE)).trim()
  if (roleId && /^\d+$/.test(roleId)) {
    payload.content = `<@&${roleId}>`
  }
  return sendDiscordChannel(env, channelId, payload)
}

async function notifyCompleted(env: Env, guildId: string, row: any): Promise<boolean> {
  const title = label(row.contract_type)
  const payload = embedPayload({
    title: `✅ Контракт завершён: ${title}`,
    description: `Откат: ${fmtDuration(cooldownSeconds(row.contract_type))}.`,
    color: 0x3498DB,
    fields: [
      { name: 'Тип', value: title, inline: true },
      { name: 'Кто завершил', value: row.completed_by ? `<@${row.completed_by}>` : '—', inline: true },
    ],
  })
  if (row.scope === 'personal') {
    return row.discord_id ? sendDiscordDm(env, String(row.discord_id), payload) : false
  }
  const channelId = (await getSetting(env, guildId, SET_CD_CHANNEL)).trim() ||
    (await getSetting(env, guildId, SET_ACTIVATION_CHANNEL)).trim()
  const roleId = (await getSetting(env, guildId, SET_CD_ROLE)).trim()
  if (roleId && /^\d+$/.test(roleId)) payload.content = `<@&${roleId}>`
  return sendDiscordChannel(env, channelId, payload)
}

/** Сообщение об окончании КД (или ручном сбросе) с пингом role ending. */
async function notifyCooldownDone(env: Env, guildId: string, row: any): Promise<boolean> {
  const title = label(row.contract_type)
  const payload = embedPayload({
    title: `✅ КД завершён: ${title}`,
    description: 'Откат закончен. Контракт убран из списка активных и откатов.',
    color: 0x2ECC71,
    fields: [{ name: 'Тип', value: title, inline: true }],
  })
  if (row.scope === 'personal') {
    return row.discord_id ? sendDiscordDm(env, String(row.discord_id), payload) : false
  }
  const channelId = (await getSetting(env, guildId, SET_CD_CHANNEL)).trim() ||
    (await getSetting(env, guildId, SET_ACTIVATION_CHANNEL)).trim()
  const roleId = (await getSetting(env, guildId, SET_CD_ROLE)).trim()
  if (roleId && /^\d+$/.test(roleId)) payload.content = `<@&${roleId}>`
  return sendDiscordChannel(env, channelId, payload)
}

type Row = {
  id: number
  guild_id: string
  contract_type: string
  scope: string
  discord_id: string | null
  status: string
  activated_at: string
  activated_by: string
  completed_at: string | null
  completed_by: string | null
  cooldown_until: string | null
  last_notified_at: string | null
  notify_count: number
  notified_done: number
  note: string | null
  created_at: string
  updated_at: string
}

function shape(row: Row) {
  const left = row.status === 'completed' ? remainingSeconds(row.cooldown_until) : 0
  return {
    ...row,
    contract_label: label(row.contract_type),
    cooldown_seconds: cooldownSeconds(row.contract_type),
    remaining_seconds: left,
    remaining_text: fmtDuration(left),
    is_cooldown: left > 0,
  }
}

async function readRow(env: Env, guildId: string, id: number): Promise<Row | null> {
  return await env.DB.prepare('SELECT * FROM contract_activations WHERE guild_id = ? AND id = ?')
    .bind(guildId, id).first<Row>()
}

// GET /guilds/:guildId/contract-activations
activations.get('/:guildId/contract-activations', async (c) => {
  const guildId = c.req.param('guildId')!
  const who = await requireAuth(c, c.env, guildId)
  if (!who) return c.json({ error: 'Forbidden' }, 403)

  const status = c.req.query('status') || ''
  const rows = await c.env.DB.prepare(
    `SELECT * FROM contract_activations
      WHERE guild_id = ? ${status ? 'AND status = ?' : ''}
      ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END,
               COALESCE(completed_at, activated_at) DESC
      LIMIT 200`
  ).bind(...(status ? [guildId, status] : [guildId])).all<Row>()

  const mine = who.role === 'user' || who.role === 'recruiter'
  const now = Date.now()
  const items = (rows.results || [])
    // Завершённые контракты с прошедшим/сброшенным КД больше не показываем.
    .filter((r) => r.status === 'active' || (r.cooldown_until && Date.parse(r.cooldown_until) > now))
    // Обычный участник видит только свои личные контракты.
    .filter((r) => !mine || (r.scope === 'personal' && r.discord_id === who.discord_id))
    .map(shape)

  return c.json({ activations: items, config: publicConfig() })
})

// GET /guilds/:guildId/contract-activations/config
activations.get('/:guildId/contract-activations/config', async (c) => {
  const guildId = c.req.param('guildId')!
  if (!(await requireAuth(c, c.env, guildId))) return c.json({ error: 'Forbidden' }, 403)
  const settings: Record<string, string> = {}
  for (const key of ACTIVATION_SETTING_KEYS) settings[key] = await getSetting(c.env, guildId, key)
  return c.json({ ...publicConfig(), settings })
})

function publicConfig() {
  const cooldowns: Record<string, number> = {}
  for (const type of CONTRACT_TYPES) cooldowns[type] = cooldownSeconds(type)
  return {
    contract_types: CONTRACT_TYPES.map((type) => ({
      type, label: label(type), scope: activationScope(type), cooldown_seconds: cooldownSeconds(type),
    })),
    cooldowns,
    personal_types: CONTRACT_TYPES
      .filter((t) => activationScope(t) === 'personal')
      .map((t) => ({
        type: t, label: label(t), scope: 'personal', cooldown_seconds: cooldownSeconds(t),
      })),
  }
}

async function canManage(c: any, env: Env, guildId: string): Promise<{ ok: boolean; who: any }> {
  const who = await getAuth(c, env)
  if (!who) return { ok: false, who: null }
  if (who.isBot || who.role === 'owner' || who.role === 'admin') return { ok: true, who }
  return { ok: false, who }
}

// POST /guilds/:guildId/contract-activations/activate
activations.post('/:guildId/contract-activations/activate', async (c) => {
  const guildId = c.req.param('guildId')!
  const { ok, who } = await canManage(c, c.env, guildId)
  if (!ok) {
    // Обычный игрок может взять только свой личный контракт.
    const caller = await requireAuth(c, c.env, guildId)
    if (!caller || caller.role !== 'user') return c.json({ error: 'Forbidden' }, 403)
  }

  const body = await c.req.json<any>().catch(() => ({}))
  const contractType = String(body?.contract_type || '').trim()
  if (!CONTRACT_TYPES.includes(contractType)) return c.json({ error: 'Неизвестный тип контракта' }, 400)

  const scope = activationScope(contractType)
  const caller = who || await getAuth(c, c.env)
  // Личный контракт всегда привязан к тому, кто его активировал.
  // discord_id из тела принимаем только от бота (он передаёт ID нажавшего).
  let discordId: string | null = scope === 'personal'
    ? (caller?.isBot && body?.discord_id ? String(body.discord_id) : caller?.discord_id || null)
    : null
  if (scope === 'personal' && !/^\d+$/.test(discordId || '')) {
    return c.json({ error: 'Не удалось определить пользователя контракта' }, 400)
  }

  const existing = await c.env.DB.prepare(
    `SELECT id FROM contract_activations
      WHERE guild_id = ? AND contract_type = ? AND status = 'active'
        AND ${discordId ? 'discord_id = ?' : 'discord_id IS NULL'}
      LIMIT 1`
  ).bind(...(discordId ? [guildId, contractType, discordId] : [guildId, contractType])).first()

  if (existing) return c.json({ error: 'Этот контракт уже активен', id: existing.id }, 409)

  const actor = discordId || 'system'
  const nowIso = new Date().toISOString()
  const result = await c.env.DB.prepare(
    `INSERT INTO contract_activations
       (guild_id, contract_type, scope, discord_id, status, activated_at, activated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)`
  ).bind(
    guildId, contractType, scope, discordId, nowIso, String(actor), nowIso, nowIso,
  ).run()

  const id = Number(result.meta?.last_row_id || 0)
  const row = await readRow(c.env, guildId, id)
  await writeActionLog(c.env, guildId, {
    action: 'contract_activated',
    entity_type: 'contract_activation',
    entity_id: id,
    actor_discord_id: String(actor),
    details: { contract_type: contractType, scope, discord_id: discordId },
  })
  const notified = await notifyActivation(c.env, guildId, row)
  if (row) {
    await c.env.DB.prepare(
      'UPDATE contract_activations SET last_notified_at = ?, notify_count = 1, updated_at = ? WHERE id = ?'
    ).bind(nowIso, nowIso, row.id).run()
  }

  return c.json({ activation: row ? shape(row) : null, notified })
})

// POST .../submit-personal — игрок сдал личный контракт.
// В юзер-панели нет шага «взять контракт»: нажатие «Сдал личный контракт»
// сразу создаёт завершённую запись и запускает КД (тюнинг 2 ч, курьер еды 1 ч 30 мин).
activations.post('/:guildId/contract-activations/submit-personal', async (c) => {
  const guildId = c.req.param('guildId')!
  const caller = await requireAuth(c, c.env, guildId)
  if (!caller) return c.json({ error: 'Forbidden' }, 403)

  const body = await c.req.json<any>().catch(() => ({}))
  const contractType = String(body?.contract_type || '').trim()
  if (activationScope(contractType) !== 'personal') {
    return c.json({ error: 'Неизвестный тип личного контракта' }, 400)
  }
  const discordId = caller.isBot && body?.discord_id
    ? String(body.discord_id)
    : caller.discord_id
  if (!discordId || !/^\d+$/.test(discordId)) {
    return c.json({ error: 'Не удалось определить пользователя контракта' }, 400)
  }

  const existing = await c.env.DB.prepare(
    `SELECT * FROM contract_activations
      WHERE guild_id = ? AND contract_type = ? AND status = 'active' AND discord_id = ?
      ORDER BY activated_at DESC LIMIT 1`
  ).bind(guildId, contractType, discordId).first<Row>()

  const nowIso = new Date().toISOString()
  const until = cooldownUntil(contractType, nowIso)
  let row: Row | null

  if (existing) {
    // Активировал личный контракт только его владелец — он же его и завершает.
    if (existing.discord_id !== discordId) {
      return c.json({ error: 'Личный контракт может завершить только активировавший его игрок' }, 403)
    }
    await c.env.DB.prepare(
      `UPDATE contract_activations
         SET status = 'completed', completed_at = ?, completed_by = ?, cooldown_until = ?,
             notified_done = 0, updated_at = ?
       WHERE id = ?`
    ).bind(nowIso, discordId, until, nowIso, existing.id).run()
    row = await readRow(c.env, guildId, existing.id)
  } else {
    const result = await c.env.DB.prepare(
      `INSERT INTO contract_activations
         (guild_id, contract_type, scope, discord_id, status, activated_at, activated_by,
          completed_at, completed_by, cooldown_until, notified_done, created_at, updated_at)
       VALUES (?, ?, 'personal', ?, 'completed', ?, ?, ?, ?, ?, 0, ?, ?)`
    ).bind(guildId, contractType, discordId, nowIso, discordId, nowIso, discordId, until, nowIso, nowIso).run()
    row = await readRow(c.env, guildId, Number(result.meta?.last_row_id || 0))
  }

  await writeActionLog(c.env, guildId, {
    action: 'contract_completed',
    entity_type: 'contract_activation',
    entity_id: row?.id ?? 0,
    actor_discord_id: discordId,
    details: { contract_type: contractType, scope: 'personal', cooldown_until: until, via: 'site' },
  })
  const notified = await notifyCompleted(c.env, guildId, row)
  return c.json({ activation: row ? shape(row) : null, notified })
})

// POST /guilds/:guildId/contract-activations/complete
activations.post('/:guildId/contract-activations/complete', async (c) => {
  const guildId = c.req.param('guildId')!
  const { ok, who } = await canManage(c, c.env, guildId)
  if (!ok) {
    const caller = await requireAuth(c, c.env, guildId)
    if (!caller || caller.role !== 'user') return c.json({ error: 'Forbidden' }, 403)
  }

  const body = await c.req.json<any>().catch(() => ({}))
  const caller = who || await getAuth(c, c.env)
  const actorId = caller?.isBot && body?.discord_id ? String(body.discord_id) : caller?.discord_id
  let row: Row | null = null
  if (body?.id) row = await readRow(c.env, guildId, Number(body.id))
  if (!row && body?.contract_type) {
    const type = String(body.contract_type)
    const targetUser = actorId || null
    row = await c.env.DB.prepare(
      `SELECT * FROM contract_activations
        WHERE guild_id = ? AND contract_type = ? AND status = 'active'
          AND ${targetUser ? 'discord_id = ?' : 'discord_id IS NULL'}
        ORDER BY activated_at DESC LIMIT 1`
    ).bind(...(targetUser ? [guildId, type, targetUser] : [guildId, type])).first<Row>()
  }
  if (!row) return c.json({ error: 'Активная запись не найдена' }, 404)
  // Личный контракт завершает только тот, кто его активировал.
  if (row.scope === 'personal' && row.discord_id !== actorId) {
    return c.json({ error: 'Личный контракт может завершить только активировавший его игрок' }, 403)
  }
  if (row.scope !== 'personal' && !ok) return c.json({ error: 'Forbidden' }, 403)

  const nowIso = new Date().toISOString()
  const until = cooldownUntil(row.contract_type, nowIso)
  await c.env.DB.prepare(
    `UPDATE contract_activations
       SET status = 'completed', completed_at = ?, completed_by = ?, cooldown_until = ?,
           notified_done = 0, updated_at = ?
     WHERE id = ?`
  ).bind(nowIso, String(actorId || 'system'), until, nowIso, row.id).run()

  const updated = await readRow(c.env, guildId, row.id)
  await writeActionLog(c.env, guildId, {
    action: 'contract_completed',
    entity_type: 'contract_activation',
    entity_id: row.id,
    actor_discord_id: String(caller?.discord_id || ''),
    details: { contract_type: row.contract_type, cooldown_until: until },
  })
  const notified = await notifyCompleted(c.env, guildId, updated)
  return c.json({ activation: updated ? shape(updated) : null, notified })
})

// POST /guilds/:guildId/contract-activations/remind — принудительное оповещение
activations.post('/:guildId/contract-activations/remind', async (c) => {
  const guildId = c.req.param('guildId')!
  if (!(await canManage(c, c.env, guildId)).ok) return c.json({ error: 'Forbidden' }, 403)
  const body = await c.req.json<any>().catch(() => ({}))
  const row = await readRow(c.env, guildId, Number(body?.id))
  if (!row) return c.json({ error: 'Запись не найдена' }, 404)
  const notified = await notifyActivation(c.env, guildId, row)
  const nowIso = new Date().toISOString()
  await c.env.DB.prepare(
    'UPDATE contract_activations SET last_notified_at = ?, notify_count = notify_count + 1, updated_at = ? WHERE id = ?'
  ).bind(nowIso, nowIso, row.id).run()
  return c.json({ notified })
})

// Общее правило: личный КД меняет только активировавший, гос — админ/owner/бот.
async function canChangeCooldown(c: any, env: Env, row: Row, body: any): Promise<boolean> {
  const who = await getAuth(c, env)
  if (!who) return false
  const actorId = who.isBot && body?.discord_id ? String(body.discord_id) : who.discord_id
  if (row.scope === 'personal') return row.discord_id === actorId
  return who.isBot || who.role === 'owner' || who.role === 'admin'
}

// POST .../edit-cooldown — изменить оставшееся КД по часам и минутам
activations.post('/:guildId/contract-activations/edit-cooldown', async (c) => {
  const guildId = c.req.param('guildId')!
  const body = await c.req.json<any>().catch(() => ({}))
  const row = await readRow(c.env, guildId, Number(body?.id))
  if (!row) return c.json({ error: 'Запись не найдена' }, 404)
  if (!(await canChangeCooldown(c, c.env, row, body))) {
    return c.json({ error: 'Менять это КД может только активировавший его игрок' }, 403)
  }
  const hours = Number(body?.hours ?? 0)
  const minutes = Number(body?.minutes ?? 0)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || minutes < 0 || (hours === 0 && minutes === 0)) {
    return c.json({ error: 'Укажите часы и/или минуты больше нуля' }, 400)
  }
  const nowIso = new Date().toISOString()
  const until = new Date(Date.now() + (hours * 3600 + minutes * 60) * 1000).toISOString()
  await c.env.DB.prepare(
    `UPDATE contract_activations
       SET cooldown_until = ?, notified_done = 0, completed_at = COALESCE(completed_at, ?), updated_at = ?
     WHERE id = ?`
  ).bind(until, nowIso, nowIso, row.id).run()
  const who = await getAuth(c, c.env)
  await writeActionLog(c.env, guildId, {
    action: 'contract_cooldown_edited', entity_type: 'contract_activation', entity_id: row.id,
    actor_discord_id: who?.discord_id || null,
    details: { contract_type: row.contract_type, hours, minutes, cooldown_until: until },
  })
  const updated = await readRow(c.env, guildId, row.id)
  return c.json({ activation: updated ? shape(updated) : null })
})

// POST .../reset — сброс КД с уведомлением и пингом роли окончания КД
activations.post('/:guildId/contract-activations/reset', async (c) => {
  const guildId = c.req.param('guildId')!
  const body = await c.req.json<any>().catch(() => ({}))
  const row = await readRow(c.env, guildId, Number(body?.id))
  if (!row) return c.json({ error: 'Запись не найдена' }, 404)
  if (!(await canChangeCooldown(c, c.env, row, body))) {
    return c.json({ error: 'Сбрасывать это КД может только активировавший его игрок' }, 403)
  }
  const who = await getAuth(c, c.env)
  await writeActionLog(c.env, guildId, {
    action: 'contract_cooldown_reset', entity_type: 'contract_activation', entity_id: row.id,
    actor_discord_id: who?.discord_id || null,
    details: { contract_type: row.contract_type },
  })
  const notified = await notifyCooldownDone(c.env, guildId, row)
  await c.env.DB.prepare('DELETE FROM contract_activations WHERE id = ?').bind(row.id).run()
  return c.json({ activation: null, notified })
})

export const contractActivationRoutes = activations
