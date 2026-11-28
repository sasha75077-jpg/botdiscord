import type { Env } from '../index'
import { verifyToken } from './auth'

export type Caller = {
  role: string
  guild_id?: string | null
  discord_id?: string
  user_type?: string
  isBot: boolean
}

/**
 * Кто вызывает: валидный JWT участника или SYNC_SECRET бота.
 *
 * Анонимы и гости (role='stranger' — им выдаётся JWT без guild_id)
 * не проходят: возвращается null.
 *
 * Раньше у ряда GET-эндпоинтов (/settings, /users/, /permissions, /ranks,
 * /requirements, /guilds/:id, /modules) авторизации не было вовсе — любой
 * по прямой ссылке читал настройки, список участников и роли.
 */
export async function getAuth(c: any, env: Env): Promise<Caller | null> {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) return null

  const token = header.substring(7)

  // Бот: синк шлёт PANEL_SYNC_SECRET
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) {
    return { role: 'bot', isBot: true }
  }

  const payload: any = await verifyToken(token, env.SECRET_KEY)
  if (!payload) return null

  // Гость/незнакомец: JWT есть, но доступа к гильдии нет
  if (payload.role === 'stranger') return null

  return {
    role: payload.role as string,
    guild_id: payload.guild_id,
    discord_id: payload.discord_id as string | undefined,
    user_type: payload.user_type as string | undefined,
    isBot: false,
  }
}

/**
 * Гвард для GET-эндпоинтов: закрыт для анонимов и гостей,
 * открыт для вошедшего участника СВОЕЙ гильдии, владельца и бота.
 *
 * @param guildId Если указан — обычный участник может читать только свою
 *   гильдию (иначе рекрутер одного сервера читал бы участников и настройки
 *   чужого). Owner и бот проходят в любую.
 *
 * Использование: `if (!(await requireAuth(c, c.env, guildId))) return c.json({ error: 'Forbidden' }, 403)`
 */
export async function requireAuth(c: any, env: Env, guildId?: string): Promise<Caller | null> {
  const caller = await getAuth(c, env)
  if (!caller) return null
  if (caller.isBot) return caller
  if (caller.role === 'owner' || caller.user_type === 'owner') return caller
  if (guildId && caller.guild_id !== guildId) return null
  return caller
}
