import type { Env } from './index'
import { getSetting, clip } from './routes/_log'
import { sendDiscordChannel, sendDiscordDm } from './routes/contract-activations'
import {
  SET_ACTIVATION_CHANNEL,
  SET_ACTIVATION_PING_ROLE,
  SET_ACTIVATION_AUTO,
  SET_ACTIVATION_INTERVAL,
  SET_CD_CHANNEL,
  SET_CD_ROLE,
} from './contract-activation'
import { contractTypeLabel } from './contract-details'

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
}

function embed(title: string, description: string, color: number, content?: string) {
  const payload: any = {
    embeds: [{
      title: clip(title, 256),
      description: clip(description, 4000),
      color,
      timestamp: new Date().toISOString(),
    }],
  }
  if (content) payload.content = clip(content, 1900)
  return payload
}

async function deliver(env: Env, row: Row, payload: any, kind: 'activation' | 'cooldown'): Promise<boolean> {
  if (row.scope === 'personal') {
    return row.discord_id ? sendDiscordDm(env, String(row.discord_id), payload) : false
  }
  return sendDiscordChannel(env, await channelFor(env, row.guild_id, kind), payload)
}

async function pingContent(env: Env, guildId: string, kind: 'activation' | 'cooldown'): Promise<string | undefined> {
  const key = kind === 'cooldown' ? SET_CD_ROLE : SET_ACTIVATION_PING_ROLE
  const role = (await getSetting(env, guildId, key)).trim()
  return /^\d+$/.test(role) ? `<@&${role}>` : undefined
}

async function channelFor(env: Env, guildId: string, kind: 'activation' | 'cooldown'): Promise<string> {
  const primary = kind === 'cooldown' ? SET_CD_CHANNEL : SET_ACTIVATION_CHANNEL
  return (await getSetting(env, guildId, primary)).trim() ||
    (await getSetting(env, guildId, kind === 'cooldown' ? SET_ACTIVATION_CHANNEL : SET_CD_CHANNEL)).trim()
}

/**
 * Раз в минуту:
 * 1) активные контракты — повторное оповещение, если включено в настройках;
 * 2) завершённые контракты — сообщение об окончании КД.
 */
export async function runActivationSweep(env: Env): Promise<void> {
  const now = Date.now()
  const rows = await env.DB.prepare(
    `SELECT * FROM contract_activations
      WHERE status = 'active'
         OR (status = 'completed' AND notified_done = 0 AND cooldown_until IS NOT NULL)
      LIMIT 500`
  ).all<Row>()

  for (const row of rows.results || []) {
    try {
      if (row.status === 'completed') {
        const until = Date.parse(row.cooldown_until || '')
        if (!Number.isFinite(until) || until > now) continue

        const label = contractTypeLabel(row.contract_type)
        const payload = embed(
          row.scope === 'personal' ? `✅ Личный контракт доступен: ${label}` : `✅ Контракт доступен: ${label}`,
          row.scope === 'personal'
            ? 'Откат завершён. Можно взять новый личный контракт.'
            : 'Откат завершён. Можно активировать контракт снова.',
          0x2ECC71,
          row.scope === 'personal' ? undefined : await pingContent(env, row.guild_id, 'cooldown'),
        )
        const ok = await deliver(env, row, payload, 'cooldown')
        // История остаётся в action journal, сама запись больше не нужна.
        await env.DB.prepare('DELETE FROM contract_activations WHERE id = ?').bind(row.id).run()
        console.log(`[activations] cooldown done id=${row.id} notified=${ok} removed`)
        continue
      }

      const auto = (await getSetting(env, row.guild_id, SET_ACTIVATION_AUTO)).trim()
      if (auto !== '1' && auto.toLowerCase() !== 'true') continue

      const intervalMin = Number((await getSetting(env, row.guild_id, SET_ACTIVATION_INTERVAL)).trim() || '15')
      const intervalMs = Math.max(1, Number.isFinite(intervalMin) ? intervalMin : 15) * 60 * 1000
      const last = row.last_notified_at ? Date.parse(row.last_notified_at) : 0
      if (last && now - last < intervalMs) continue

      const label = contractTypeLabel(row.contract_type)
      const payload = embed(
        row.scope === 'personal' ? `🟢 Личный контракт активен: ${label}` : `🟢 Контракт активен: ${label}`,
        'Контракт всё ещё активен. Не забудьте выполнить.',
        0xF39C12,
        row.scope === 'personal' ? undefined : await pingContent(env, row.guild_id, 'activation'),
      )
      const ok = await deliver(env, row, payload, 'activation')
      await env.DB.prepare(
        `UPDATE contract_activations
           SET last_notified_at = ?, notify_count = notify_count + 1, updated_at = ?
         WHERE id = ?`
      ).bind(new Date().toISOString(), new Date().toISOString(), row.id).run()
      console.log(`[activations] reminder id=${row.id} notified=${ok}`)
    } catch (e) {
      console.warn('[activations] sweep row error', row.id, e)
    }
  }
}
