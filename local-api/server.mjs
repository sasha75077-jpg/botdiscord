// Локальный API панели: тот же код, что работал в Cloudflare Worker,
// но база — обычный SQLite-файл site.db на этом компьютере.
// Никаких записей в D1 и дневных лимитов.
//
// Запуск: node local-api/server.mjs   (слушает 127.0.0.1:8788)
import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import dns from 'node:dns'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import api, { runActivationSweep } from './worker-bundle.mjs'

// У этого провайдера IPv6-адреса Worker не отвечают. Без принудительного
// IPv4 fetch иногда уходит в потемки и результат не доходит до Worker.
dns.setDefaultResultOrder('ipv4first')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.LOCAL_API_PORT || 8788)
const DB_PATH = path.resolve(root, process.env.SITE_DB_PATH || 'site.db')

function readEnv(file) {
  const out = {}
  if (!fs.existsSync(file)) return out
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (!m) continue
    let value = m[2]
    if (value.startsWith('"')) {
      try { value = JSON.parse(value) } catch { value = value.replace(/^"|"$/g, '') }
    } else {
      value = value.replace(/^'|'$/g, '')
    }
    out[m[1]] = value
  }
  return out
}

// Секреты Worker скопированы в .env.local (не попадает в git); остальное из .env.
const cfg = {
  ...readEnv(path.join(root, '.env')),
  ...readEnv(path.join(root, 'local-api', '.env.local')),
}

// Минимальная реализация D1-интерфейса поверх node:sqlite (D1 prepare/bind/all/first/run/batch).
class Statement {
  constructor(database, sql, bindings) {
    this.database = database
    this.sql = sql
    this.bindings = bindings.map((v) => v === undefined ? null : v)
  }
  bind(...values) { return new Statement(this.database, this.sql, values) }
  _stmt() { return this.database.prepare(this.sql) }
  all() {
    return Promise.resolve({
      results: this._stmt().all(...this.bindings),
      success: true,
      meta: { rows_read: 0, rows_written: 0 },
    })
  }
  first(column) {
    const row = this._stmt().get(...this.bindings)
    if (row === undefined || row === null) return Promise.resolve(null)
    return Promise.resolve(column ? (row[column] ?? null) : row)
  }
  run() {
    const info = this._stmt().run(...this.bindings)
    return Promise.resolve({
      success: true,
      meta: {
        changes: Number(info.changes ?? 0),
        last_row_id: Number(info.lastInsertRowid ?? 0),
        rows_written: Number(info.changes ?? 0),
      },
    })
  }
  raw() {
    const rows = this._stmt().all(...this.bindings)
    return Promise.resolve(rows.map((r) => Object.values(r)))
  }
}

class DatabaseShim {
  constructor(file) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;')
  }
  prepare(sql) { return new Statement(this.db, sql, []) }
  batch(statements) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const stmt of statements) stmt.run()
      this.db.exec('COMMIT')
      return Promise.resolve([])
    } catch (e) {
      try { this.db.exec('ROLLBACK') } catch { /* ignore */ }
      throw e
    }
  }
  exec(sql) { this.db.exec(sql) }
}

const db = new DatabaseShim(DB_PATH)
const env = {
  DB: db,
  DISCORD_CLIENT_ID: cfg.DISCORD_CLIENT_ID || '',
  DISCORD_CLIENT_SECRET: cfg.DISCORD_CLIENT_SECRET || '',
  DISCORD_BOT_TOKEN: cfg.DISCORD_BOT_TOKEN || cfg.DISCORD_TOKEN || '',
  SECRET_KEY: cfg.SECRET_KEY || '',
  OWNER_EMAIL: cfg.OWNER_EMAIL || '',
  OWNER_PASSWORD: cfg.OWNER_PASSWORD || '',
  DISCORD_API_ENDPOINT: cfg.DISCORD_API_ENDPOINT || 'https://discord.com/api/v10',
  FRONTEND_URL: cfg.FRONTEND_URL || 'https://sasha75077-jpg.github.io/botdiscord',
  SYNC_SECRET: cfg.SYNC_SECRET || cfg.PANEL_SYNC_SECRET || '',
}

const ctx = {
  waitUntil(promise) { Promise.resolve(promise).catch((e) => console.error('[waitUntil]', e)) },
  passThroughOnException() {},
}

async function readBody(req) {
  const parts = []
  for await (const chunk of req) parts.push(chunk)
  return Buffer.concat(parts).toString('utf8')
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
    const headers = new Headers()
    for (const [key, value] of Object.entries(req.headers)) {
      if (['content-length', 'connection', 'host', 'transfer-encoding', 'accept-encoding'].includes(key)) continue
      if (Array.isArray(value)) value.forEach((v) => headers.append(key, v))
      else if (value !== undefined) headers.set(key, value)
    }

    const hasBody = !['GET', 'HEAD'].includes(req.method || 'GET')
    const body = hasBody ? await readBody(req) : undefined
    const request = new Request(url, { method: req.method || 'GET', headers, body })
    const response = await api.fetch(request, env, ctx)
    const buffer = Buffer.from(await response.arrayBuffer())
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
    res.end(buffer)
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: String(e?.message || e).slice(0, 300) }))
    console.error('[local-api]', e)
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[local-api] http://127.0.0.1:${PORT} -> ${DB_PATH}`)
  // В Worker это делал cron "* * * * *"; здесь свой таймер раз в минуту.
  setInterval(() => {
    runActivationSweep(env).catch((e) => console.error('[activation-cron]', e))
  }, 60_000)
})

// Опрос Worker: агент забирает запросы сайта и присылает ответы по HTTPS.
// WebSocket постоянно рвался при выгрузке Durable Object, из-за чего сайт
// получал 504. Опрос не зависит от времени жизни сокета.
const RELAY_URL = (cfg.RELAY_URL || 'https://melancholia-api.sasha75077.workers.dev/_relay').replace(/\/$/, '')

// Встроенный fetch (undici) на этом канале периодически «залипает» на
// переиспользованном соединении к Cloudflare. Обычный https с новым
// соединением на каждый запрос работает стабильно.
const relayAgent = new https.Agent({ keepAlive: false, family: 4, maxSockets: 32 })

function relayHttps(pathname, { method = 'GET', body, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, RELAY_URL)
    const req = https.request(url, {
      method,
      agent: relayAgent,
      family: 4,
      timeout: timeoutMs,
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
        ...(body !== undefined
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
          : {}),
      },
    }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode || 0, text: Buffer.concat(chunks).toString('utf8') }))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')))
    req.on('error', reject)
    if (body !== undefined) req.write(body)
    req.end()
  })
}

async function runLocalRequest(msg) {
  try {
    const url = new URL(msg.path || '/', `http://127.0.0.1:${PORT}`)
    const method = String(msg.method || 'GET')
    const bodyText = msg.bodyB64
      ? Buffer.from(msg.bodyB64, 'base64').toString('utf8')
      : (msg.body || undefined)
    const request = new Request(url, {
      method,
      headers: msg.headers || {},
      body: ['GET', 'HEAD'].includes(method.toUpperCase()) ? undefined : bodyText,
    })
    const response = await api.fetch(request, env, ctx)
    const buffer = Buffer.from(await response.arrayBuffer())
    return {
      id: msg.id,
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      bodyB64: buffer.toString('base64'),
    }
  } catch (e) {
    return {
      id: msg.id,
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      bodyB64: Buffer.from(JSON.stringify({ error: String(e?.message || e).slice(0, 300) })).toString('base64'),
    }
  }
}

let polling = false

// Один «зависший» HTTPS-запрос не должен парализовать весь опрос: иначе
// Worker дожидается 15 секунд и сайт показывает 504/«отмену».
async function postRelayResult(secret, result) {
  const body = JSON.stringify(result)
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await relayHttps(`/result?secret=${secret}`, { method: 'POST', body })
      if (response.status >= 200 && response.status < 300) return
      console.error('[relay] result', result.id, 'HTTP', response.status, response.text.slice(0, 200))
    } catch (e) {
      console.error('[relay] result', result.id, 'attempt', attempt + 1, String(e?.message || e).slice(0, 200))
      // Повторим: Durable Object идемпотентен — повторный result просто ok.
    }
  }
  console.error('[relay] не удалось отправить результат', result.id)
}

async function relayPoll() {
  if (!env.SYNC_SECRET || polling) return
  polling = true
  const secret = encodeURIComponent(env.SYNC_SECRET)
  let requests = []
  try {
    const response = await relayHttps(`/poll?secret=${secret}`)
    if (response.status !== 200) return
    requests = (JSON.parse(response.text).requests || [])
  } catch {
    // Worker временно недоступен — следующий опрос всё подберёт.
    return
  } finally {
    polling = false
  }

  // Освобождаем опрос ДО обработки: даже медленный ответ не сорвёт следующие
  // запросы. Дашборд шлёт пачку сразу — выполняем её параллельно.
  await Promise.allSettled(requests.map(async (msg) => {
    const result = await runLocalRequest(msg)
    await postRelayResult(secret, result)
  }))
}

if (env.SYNC_SECRET) {
  console.log('[relay] опрос Worker включён — сайт использует локальную базу')
  relayPoll()
  setInterval(relayPoll, 500)
} else {
  console.log('[relay] SYNC_SECRET пуст — мост к сайту выключен')
}
