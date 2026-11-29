import type { Env } from '../index'

export interface Caller {
  role: string
  guild_id?: string | null
  discord_id?: string | null
}

// Роль «Управление премиями и контрактами» задаётся только на странице «Роли».
export const MANAGE_ROLE_KEY = 'bonus_manage_role_ids'

// Три независимых канала логов. Старый ключ остаётся fallback-ом, чтобы
// включённые логи не терялись до выбора новых каналов на странице «Журнал действий».
export type LogKind = 'bonus' | 'contract' | 'contract_delete' | 'promotion'
const LOG_CHANNEL_KEYS: Record<LogKind, string> = {
  bonus: 'bonus_action_log_channel_id',
  contract: 'contract_action_log_channel_id',
  contract_delete: 'contract_delete_log_channel_id',
  promotion: 'promotion_action_log_channel_id',
}
export const LEGACY_LOG_CHANNEL_KEY = 'action_log_channel_id'
export const LOG_CHANNEL_SETTING_KEYS = Object.values(LOG_CHANNEL_KEYS)

export async function getSetting(env: Env, guildId: string, key: string): Promise<string> {
  try {
    const row = await env.DB.prepare(
      'SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = ?'
    ).bind(guildId, key).first<{ setting_value: string }>()
    return String(row?.setting_value || '')
  } catch {
    return ''
  }
}

export function parseIds(value: string): string[] {
  return String(value || '').split(',').map((s) => s.trim()).filter(Boolean)
}

async function memberHasAnyRole(env: Env, guildId: string, discordId: string | null | undefined, ids: string[]): Promise<boolean> {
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

async function hasManageRole(env: Env, who: Caller | null, guildId: string): Promise<boolean> {
  if (!who || who.guild_id !== guildId || !who.discord_id) return false
  return memberHasAnyRole(env, guildId, who.discord_id, parseIds(await getSetting(env, guildId, MANAGE_ROLE_KEY)))
}

// Просмотр/принятие премий: владелец, бот, админ (как раньше) + новая роль.
export async function canManageBonuses(env: Env, who: Caller | null, guildId: string): Promise<boolean> {
  if (!who) return false
  if (who.role === 'owner' || who.role === 'bot' || who.role === 'admin') return true
  return hasManageRole(env, who, guildId)
}

// Удаление контракта — отдельная функция: владелец/бот + только новая роль.
export async function canDeleteContracts(env: Env, who: Caller | null, guildId: string): Promise<boolean> {
  if (!who) return false
  if (who.role === 'owner' || who.role === 'bot') return true
  return hasManageRole(env, who, guildId)
}

export function actorLabel(who: Caller | null): string {
  if (!who) return 'system'
  if (who.discord_id) return `<@${who.discord_id}> (${who.discord_id})`
  return who.role
}

export function clip(value: any, max = 1000): string {
  const s = String(value ?? '')
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

export interface ActionLogEntry {
  action: string
  entity_type: string
  entity_id?: string | number | null
  actor_discord_id?: string | null
  actor_username?: string | null
  reason?: string | null
  details?: Record<string, any> | null
}

export async function writeActionLog(env: Env, guildId: string, entry: ActionLogEntry): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO action_logs
        (guild_id, action, entity_type, entity_id, actor_discord_id, actor_username, reason, details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      guildId,
      entry.action,
      entry.entity_type,
      entry.entity_id == null ? null : String(entry.entity_id),
      entry.actor_discord_id || null,
      entry.actor_username || null,
      entry.reason || null,
      entry.details ? JSON.stringify(entry.details) : null
    ).run()
  } catch (e) {
    console.warn('[action-log] write failed', e)
  }
}

export interface LogEmbed {
  title: string
  description?: string
  color?: number
  fields?: Array<{ name: string; value: string; inline?: boolean }>
}

export async function postLogEmbed(env: Env, guildId: string, embed: LogEmbed, kind: LogKind): Promise<boolean> {
  try {
    const channelId = (
      (await getSetting(env, guildId, LOG_CHANNEL_KEYS[kind])).trim() ||
      (await getSetting(env, guildId, LEGACY_LOG_CHANNEL_KEY)).trim()
    )
    if (!/^\d+$/.test(channelId) || !env.DISCORD_BOT_TOKEN) return false
    const payload = {
      embeds: [{
        title: embed.title,
        description: clip(embed.description || '', 4000),
        color: embed.color || 0x95A5A6,
        fields: (embed.fields || []).map((f) => ({
          name: clip(f.name, 256),
          value: clip(f.value || '—', 1000),
          inline: !!f.inline,
        })),
        timestamp: new Date().toISOString(),
      }],
    }
    const r = await fetch(`${env.DISCORD_API_ENDPOINT}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    if (!r.ok) {
      console.warn('[action-log] discord post failed', r.status)
      return false
    }
    return true
  } catch (e) {
    console.warn('[action-log] discord post error', e)
    return false
  }
}
