// Единые правила активации контрактов и откатов.
// Используются и API, и cron-обработчиком уведомлений.

export const PERSONAL_CONTRACT_TYPES = new Set(['тюнинг', 'курьер-еды'])

// Не являются контрактами, которые можно «активировать» в планшете.
export const NON_ACTIVATABLE_TYPES = new Set([
  'активация',
  'металлургия-добыча',
  'агитации-wn',
  'агитации-маркетплейс',
])

export function isActivatable(type: string): boolean {
  return !NON_ACTIVATABLE_TYPES.has(type)
}

export const COOLDOWN_SECONDS: Record<string, number> = {
  'тюнинг': 2 * 3600,
  'курьер-еды': 1 * 3600 + 30 * 60,
}

export const DEFAULT_COOLDOWN_SECONDS = 24 * 3600

export function activationScope(contractType: string): 'government' | 'personal' {
  return PERSONAL_CONTRACT_TYPES.has(contractType) ? 'personal' : 'government'
}

export function cooldownSeconds(contractType: string): number {
  return COOLDOWN_SECONDS[contractType] ?? DEFAULT_COOLDOWN_SECONDS
}

export function cooldownUntil(contractType: string, completedAt: string): string {
  return new Date(Date.parse(completedAt) + cooldownSeconds(contractType) * 1000).toISOString()
}

export function remainingSeconds(iso: string | null | undefined, now = Date.now()): number {
  if (!iso) return 0
  const ms = Date.parse(iso) - now
  return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 1000) : 0
}

// Настройки уведомлений об активации (х stored как строки в guild_settings).
export const SET_ACTIVATION_CHANNEL = 'contracts_activation_channel_id'
export const SET_ACTIVATION_PING_ROLE = 'contracts_activation_ping_role_id'
export const SET_ACTIVATION_AUTO = 'contracts_activation_auto_notify'
export const SET_ACTIVATION_INTERVAL = 'contracts_activation_interval_min'
export const SET_CD_CHANNEL = 'contracts_cd_notify_channel_id'
export const SET_CD_ROLE = 'contracts_cd_notify_role_id'

export const ACTIVATION_SETTING_KEYS = [
  SET_ACTIVATION_CHANNEL,
  SET_ACTIVATION_PING_ROLE,
  SET_ACTIVATION_AUTO,
  SET_ACTIVATION_INTERVAL,
  SET_CD_CHANNEL,
  SET_CD_ROLE,
]
