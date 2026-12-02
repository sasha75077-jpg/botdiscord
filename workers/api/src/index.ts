import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { authRoutes } from './routes/auth'
import { guildsRoutes } from './routes/guilds'
import { contractsRoutes } from './routes/contracts'
import { usersRoutes } from './routes/users'
import { permissionsRoutes } from './routes/permissions'
import { logsRoutes } from './routes/logs'
import { syncRoutes } from './routes/sync'
import { applicationsRoutes } from './routes/applications'
import { showcaseRoutes } from './routes/showcase'
import { pricesRoutes } from './routes/prices'
import { bonusRoutes } from './routes/bonus'
import { panelsRoutes } from './routes/panels'
import { ranksRoutes } from './routes/ranks'
import { presenceRoutes } from './routes/presence'
import { contractActivationRoutes } from './routes/contract-activations'
import { promotionsRoutes } from './routes/promotions'
import { runActivationSweep } from './activation-cron'
import { LocalRelay } from './local-relay'

export { LocalRelay }

export interface Env {
  DB: D1Database
  CREDENTIALS_BUCKET?: R2Bucket
  CACHE?: KVNamespace
  DISCORD_CLIENT_ID: string
  DISCORD_CLIENT_SECRET: string
  DISCORD_BOT_TOKEN: string
  SECRET_KEY: string
  OWNER_EMAIL: string
  OWNER_PASSWORD: string
  DISCORD_API_ENDPOINT: string
  FRONTEND_URL: string
  SYNC_SECRET?: string
  LOCAL_RELAY?: DurableObjectNamespace
}

const app = new Hono<{ Bindings: Env }>()

// Без этого Hono отдаёт текстовый "Internal Server Error", и фронт показывает
// безликое «Ошибка решения» вместо реальной причины (например, лимита D1).
app.onError((err, c) => {
  const message = String((err as any)?.message || 'Internal Server Error')
  if (/free tier daily row write limit/i.test(message)) {
    return c.json({ error: 'D1: дневной лимит записи исчерпан. Повтори после 00:00 UTC или обнови тариф.' }, 503)
  }
  return c.json({ error: message.slice(0, 300) }, 500)
})

// CORS
app.use('*', cors({
  origin: ['https://sasha75077-jpg.github.io', 'https://melancholia-panel.sasha75077.workers.dev', 'https://botdiscord-87a.pages.dev', 'http://localhost:5173'],
  credentials: true,
  // Кэш префлайта: без него браузер шлёт OPTIONS на КАЖДЫЙ запрос с
  // Authorization — при7 параллельных запросах это7 лишних соединений,
  // которые на медленном/рвущемся канале стоят минуты.
  maxAge: 86400,
}))

// Health check
app.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }))

// Проверка со стороны агента: видит ли Worker его соединение.
app.get('/_relay/status', async (c) => {
  if (!c.env.SYNC_SECRET || c.req.query('secret') !== c.env.SYNC_SECRET) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  if (!c.env.LOCAL_RELAY) return c.json({ error: 'Relay not configured' }, 503)
  const stub = c.env.LOCAL_RELAY.get(c.env.LOCAL_RELAY.idFromName('panel-agent'))
  return stub.fetch('https://relay/status')
})

// Агент на компьютере забирает отсюда запросы сайта и присылает ответы.
app.get('/_relay/poll', async (c) => {
  if (!c.env.SYNC_SECRET || c.req.query('secret') !== c.env.SYNC_SECRET) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  if (!c.env.LOCAL_RELAY) return c.json({ error: 'Relay not configured' }, 503)
  const stub = c.env.LOCAL_RELAY.get(c.env.LOCAL_RELAY.idFromName('panel-agent'))
  return stub.fetch('https://relay/poll')
})

app.post('/_relay/result', async (c) => {
  if (!c.env.SYNC_SECRET || c.req.query('secret') !== c.env.SYNC_SECRET) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  if (!c.env.LOCAL_RELAY) return c.json({ error: 'Relay not configured' }, 503)
  const stub = c.env.LOCAL_RELAY.get(c.env.LOCAL_RELAY.idFromName('panel-agent'))
  return stub.fetch('https://relay/result', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: await c.req.text(),
  })
})

// Оставлено для совместимости со старым агентом (WebSocket).
app.all('/_relay', async (c) => {
  if (!c.env.SYNC_SECRET || c.req.query('secret') !== c.env.SYNC_SECRET) {
    return c.json({ error: 'Forbidden' }, 403)
  }
  if (!c.env.LOCAL_RELAY) return c.json({ error: 'Relay not configured' }, 503)
  const stub = c.env.LOCAL_RELAY.get(c.env.LOCAL_RELAY.idFromName('panel-agent'))
  return stub.fetch(c.req.raw)
})

// Routes
app.route('/auth', authRoutes)
app.route('/guilds', guildsRoutes)
app.route('/contracts', contractsRoutes)
app.route('/users', usersRoutes)
app.route('/permissions', permissionsRoutes)

// Nested under /guilds to match frontend (old backend contract):
// /guilds/:guildId/contracts/*, /guilds/:guildId/users/*, /guilds/:guildId/permissions/*
app.route('/guilds', contractsRoutes)
app.route('/guilds', usersRoutes)
app.route('/guilds', permissionsRoutes)
app.route('/guilds', logsRoutes)
app.route('/guilds', syncRoutes)
app.route('/guilds', applicationsRoutes)
app.route('/showcase', showcaseRoutes)
app.route('/prices', pricesRoutes)
app.route('/guilds', bonusRoutes)
app.route('/panels', panelsRoutes)
app.route('/guilds', ranksRoutes)
app.route('/guilds', presenceRoutes)
app.route('/guilds', contractActivationRoutes)
app.route('/guilds', promotionsRoutes)

const CORS_ORIGINS = [
  'https://sasha75077-jpg.github.io',
  'https://melancholia-panel.sasha75077.workers.dev',
  'https://botdiscord-87a.pages.dev',
  'http://localhost:5173',
]

function withCors(response: Response, request: Request): Response {
  const origin = request.headers.get('Origin') || ''
  const headers = new Headers(response.headers)
  headers.set('X-Local-Panel', '1')
  if (!CORS_ORIGINS.includes(origin)) {
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }
  headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Access-Control-Allow-Credentials', 'true')
  headers.set('Vary', 'Origin')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function relayStub(env: Env): DurableObjectStub | null {
  if (!env.LOCAL_RELAY) return null
  return env.LOCAL_RELAY.get(env.LOCAL_RELAY.idFromName('panel-agent'))
}

async function relayConnected(env: Env): Promise<boolean> {
  const stub = relayStub(env)
  if (!stub) return false
  try {
    const response = await stub.fetch('https://relay/status')
    return response.status === 200 && Boolean(((await response.json()) as any).connected)
  } catch {
    return false
  }
}

// Пока агент на компьютере подключён, сайт работает с локальной базой.
// Если компьютер выключен — остаётся старый режим D1, панель не падает.
async function viaLocal(request: Request, env: Env): Promise<Response | null> {
  const stub = relayStub(env)
  if (!stub || !(await relayConnected(env))) return null
  const url = new URL(request.url)
  const body = ['GET', 'HEAD'].includes(request.method.toUpperCase())
    ? ''
    : await request.text()
  const response = await stub.fetch('https://relay/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      method: request.method,
      path: url.pathname + url.search,
      headers: Object.fromEntries(request.headers),
      body,
    }),
  })
  return withCors(response, request)
}

const scheduled: ExportedHandlerScheduledHandler<Env> = async (_controller, env, ctx) => {
  // Проверку активаций делает локальный API, пока агент подключён.
  if (await relayConnected(env)) return
  ctx.waitUntil(runActivationSweep(env))
}

export default {
  fetch: async (request: Request, env: Env, ctx: ExecutionContext) => {
    const path = new URL(request.url).pathname
    // Preflight, подключение агента и health обрабатывает сам Worker.
    if (request.method === 'OPTIONS' || path.startsWith('/_relay') || path === '/health') {
      return app.fetch(request, env, ctx)
    }
    return (await viaLocal(request, env)) || app.fetch(request, env, ctx)
  },
  scheduled,
}
