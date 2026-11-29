// Единый расчёт базовой выплаты по контракту.
// Используется и в премиях (bonus.ts), и в сводке по персоналу (guilds.ts),
// чтобы сайт и Discord-бот показывали одну и ту же сумму.

type PriceMap = Record<string, number>

const YES = new Set(['YES', 'TRUE', '1', 'ДА', 'Да', 'да'])

const isYes = (v: unknown) => YES.has(String(v ?? '').trim())
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function asList(v: unknown): unknown[] {
  if (Array.isArray(v)) return v
  if (typeof v === 'string') {
    return v.split(/[\n,]/).map((x) => x.trim()).filter(Boolean)
  }
  return []
}

export function contractBasePrice(
  contractType: string,
  storedPrice: unknown,
  rawDetails: unknown,
  prices: PriceMap
): number {
  const det = rawDetails && typeof rawDetails === 'object'
    ? rawDetails as Record<string, any>
    : {}
  const fields = det.fields && typeof det.fields === 'object'
    ? det.fields as Record<string, any>
    : {}
  const payout = det.payout && typeof det.payout === 'object'
    ? det.payout as Record<string, any>
    : {}

  // Discord-бот кладёт нормализованные поля наверх details,
  // сайт — внутрь details.fields. Поддерживаем оба вида.
  const get = (key: string) => {
    if (det[key] !== undefined && det[key] !== null) return det[key]
    if (payout[key] !== undefined && payout[key] !== null) return payout[key]
    return fields[key]
  }
  const p = (key: string) => num(prices[key])

  let base = 0
  switch (contractType) {
    case 'активация':
      base = num(storedPrice) || num(get('price'))
      break
    case 'ателье':
      base = num(get('totalUniforms')) * p('atelier.uniform')
      break
    case 'металлургия-сдача': {
      const oreMap: Record<string, string> = {
        'Железная руда': 'ore.delivery.iron',
        'Серебряная руда': 'ore.delivery.silver',
        'Медная руда': 'ore.delivery.copper',
        'Оловянная руда': 'ore.delivery.tin',
        'Золотая руда': 'ore.delivery.gold',
      }
      base = p(oreMap[String(get('oreType') || '')] || '')
      break
    }
    case 'металлургия-добыча':
      base = num(get('iron')) * p('ore_unit:iron')
        + num(get('silver')) * p('ore_unit:silver')
        + num(get('copper')) * p('ore_unit:copper')
        + num(get('tin')) * p('ore_unit:tin')
        + num(get('gold')) * p('ore_unit:gold')
      break
    case 'товары':
      base = (isYes(get('delivery')) ? p('goods.delivery') : 0)
        + (isYes(get('loading')) ? p('goods.loading') : 0)
      break
    case 'агитации-маркетплейс':
      base = asList(get('links')).length * p('agit:marketplace_link')
      break
    case 'агитации-wn': {
      const cat = String(get('wnCategory') || '').toLowerCase()
      const key = cat.includes('зелен') ? 'agit:wn_green'
        : cat.includes('уведомл') ? 'agit:wn_notice'
          : cat.includes('обзвон') ? 'agit:wn_notice' : ''
      let count = num(get('wn_screenshots_count'))
      if (!count && Array.isArray(det.attachments)) count = det.attachments.length
      base = key ? count * p(key) : 0
      break
    }
    case 'тюнинг':
      base = p('tuning:with_screenshot')
      break
    case 'курьер-еды':
      base = p('courier:delivery')
      break
    default:
      base = 0
  }

  // Старые строки без деталей, но с уже посчитанной суммой из бота.
  if (!base && contractType !== 'дары-моря' && contractType !== 'активация') {
    return num(storedPrice)
  }
  return base
}
