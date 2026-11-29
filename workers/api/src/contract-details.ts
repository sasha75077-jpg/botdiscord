// Русские подписи для деталей контракта в отчёте-эмбеде.

export const CONTRACT_TYPE_LABELS: Record<string, string> = {
  'активация': 'Активация',
  'дары-моря': 'Дары моря',
  'металлургия-сдача': 'Металлургия — сдача',
  'металлургия-добыча': 'Металлургия — добыча',
  'товары': 'Товары',
  'ателье': 'Ателье',
  'агитации-маркетплейс': 'Агитации — маркетплейс',
  'агитации-wn': 'Агитации — WN',
  'тюнинг': 'Тюнинг',
  'курьер-еды': 'Курьер еды',
}

const FIELD_LABELS: Record<string, string> = {
  price: 'Сумма',
  fishType: 'Вид рыбы',
  fishQty: 'Количество',
  oreType: 'Руда',
  iron: 'Железо',
  silver: 'Серебро',
  copper: 'Медь',
  tin: 'Олово',
  gold: 'Золото',
  loading: 'Погрузка',
  delivery: 'Доставка',
  totalUniforms: 'Форма',
  links: 'Ссылки',
  wnCategory: 'Категория',
  wn_screenshots_count: 'Скриншотов',
}

const BOOLEAN_KEYS = new Set(['loading', 'delivery'])
const IGNORE_KEYS = new Set(['payout', 'images', 'attachments', 'upload', 'fields'])
const YES = new Set(['YES', 'TRUE', '1', 'ДА', 'Да', 'да'])

function normWn(v: unknown): string {
  const s = String(v || '').toLowerCase()
  if (s.includes('зелен')) return 'Зеленка(чат)'
  if (s.includes('уведомл') || s.includes('обзвон')) return 'Уведомление'
  return String(v || '')
}

function valueText(key: string, value: unknown): string {
  if (BOOLEAN_KEYS.has(key)) return YES.has(String(value ?? '').trim()) ? 'Да' : 'Нет'
  if (key === 'wnCategory') return normWn(value)
  if (Array.isArray(value)) return value.map((x) => String(x)).join(', ')
  return String(value ?? '')
}

export function contractTypeLabel(type: string): string {
  return CONTRACT_TYPE_LABELS[type] || type
}

export function contractDetailsText(details: unknown): string | null {
  if (!details || typeof details !== 'object') return null
  const det = details as Record<string, any>
  const fields = det.fields && typeof det.fields === 'object' ? det.fields as Record<string, any> : {}
  const merged: Record<string, any> = { ...fields }
  for (const [key, value] of Object.entries(det)) {
    if (IGNORE_KEYS.has(key) || key === 'fields') continue
    if (merged[key] === undefined) merged[key] = value
  }

  const parts: string[] = []
  for (const [key, value] of Object.entries(merged)) {
    if (IGNORE_KEYS.has(key) || value === undefined || value === null) continue
    let text = valueText(key, value)
    if (text.length > 300) text = text.slice(0, 300) + '…'
    parts.push(`**${FIELD_LABELS[key] || key}**: ${text}`)
  }
  return parts.join('\n') || null
}
