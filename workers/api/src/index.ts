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

const scheduled: ExportedHandlerScheduledHandler<Env> = async (_controller, env, ctx) => {
  ctx.waitUntil(runActivationSweep(env))
}

export default { fetch: app.fetch, scheduled }
