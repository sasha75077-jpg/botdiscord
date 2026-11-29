// Локальный API панели: тот же код, что работал в Cloudflare Worker,
// но база — обычный SQLite-файл site.db на этом компьютере.
// Никаких записей в D1 и дневных лимитов.
//
// Запуск: node local-api/server.mjs   (слушает 127.0.0.1:8788)
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import api, { runActivationSweep } from './worker-bundle.mjs'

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

// Исходящий WebSocket к Worker. Сайт по-прежнему открывает прежний адрес,
// а Worker пересылает запросы сюда — туннель и постоянный домен не нужны.
const RELAY_URL = (cfg.RELAY_URL || 'https://melancholia-api.sasha75077.workers.dev/_relay').replace(/\/$/, '')

async function handleRelayMessage(ws, raw) {
  let msg
  try { msg = JSON.parse(String(raw)) } catch { return }
  if (msg?.type !== 'request') return

  const sendJson = (status, body) => {
    if (ws.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify({
      type: 'response',
      id: msg.id,
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      bodyB64: Buffer.from(JSON.stringify(body)).toString('base64'),
    }))
  }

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
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'response',
        id: msg.id,
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        bodyB64: buffer.toString('base64'),
      }))
    }
  } catch (e) {
    sendJson(500, { error: String(e?.message || e).slice(0, 300) })
  }
}

let relaySocket = null
let reconnectTimer = null

function scheduleReconnect() {
  if (reconnectTimer) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    connectRelay()
  }, 5000)
}

function connectRelay() {
  if (!env.SYNC_SECRET) {
    console.log('[relay] SYNC_SECRET пуст — мост к сайту выключен')
    return
  }
  const url = `${RELAY_URL}?secret=${encodeURIComponent(env.SYNC_SECRET)}`
  let ws
  try {
    ws = new WebSocket(url)
  } catch (e) {
    console.error('[relay] не удалось создать соединение:', e)
    scheduleReconnect()
    return
  }
  relaySocket = ws
  ws.onopen = () => console.log('[relay] подключено — сайт использует локальную базу')
  ws.onmessage = (event) => {
    handleRelayMessage(ws, event.data).catch((e) => console.error('[relay]', e))
  }
  ws.onerror = () => console.error('[relay] ошибка соединения с Worker')
  ws.onclose = () => {
    if (relaySocket === ws) relaySocket = null
    console.log('[relay] соединение закрыто, повтор через 5 сек')
    scheduleReconnect()
  }
}

connectRelay()

// После перезаливки Worker старый WebSocket может остаться «открытым»
// только на стороне компьютера. Проверяем, видит ли его Worker.
setInterval(async () => {
  if (!env.SYNC_SECRET || !relaySocket) return
  try {
    const url = `${RELAY_URL}/status?secret=${encodeURIComponent(env.SYNC_SECRET)}`
    const response = await fetch(url, { cache: 'no-store' })
    const data = await response.json()
    if (!data.connected) {
      console.log('[relay] Worker не видит соединение, переподключаемся')
      relaySocket.close()
    }
  } catch {
    // Временная ошибка сети — следующий цикл всё проверит.
  }
}, 20_000)
