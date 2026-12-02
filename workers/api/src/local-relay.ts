import { DurableObject } from 'cloudflare:workers'

// Мост к локальному API. Браузер ходит на прежний адрес Worker, Worker
// кладёт запрос в очередь, а компьютер забирает его обычным HTTPS-опросом
// и присылает результат. Так нет WebSocket, который рвётся при выгрузке DO.

type Pending = {
  resolve: (response: Response) => void
  timeout: ReturnType<typeof setTimeout>
}

type QueuedRequest = {
  id: string
  method: string
  path: string
  headers: Record<string, string>
  body: string
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

export class LocalRelay extends DurableObject {
  private queue: QueuedRequest[] = []
  private pending = new Map<string, Pending>()
  private lastPollAt = 0

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    // Агент опрашивает Worker раз в секунду — по этому признаку сайт понимает,
    // что компьютер включён и база доступна.
    if (url.pathname === '/status') {
      return json({ connected: Date.now() - this.lastPollAt < 5_000 })
    }

    if (url.pathname === '/poll') {
      this.lastPollAt = Date.now()
      const requests = this.queue
      this.queue = []
      return json({ requests })
    }

    if (url.pathname === '/result' && request.method === 'POST') {
      const data = (await request.json()) as {
        id: string
        status: number
        headers: Record<string, string>
        bodyB64: string
      }
      const id = String(data.id || '')
      const pending = this.pending.get(id)
      if (pending) {
        this.pending.delete(id)
        const bytes = data.bodyB64
          ? Uint8Array.from(atob(data.bodyB64), (ch) => ch.charCodeAt(0))
          : null
        pending.resolve(new Response(bytes, {
          status: Number(data.status) || 200,
          headers: data.headers || { 'Content-Type': 'application/json; charset=utf-8' },
        }))
      }
      return json({ ok: true })
    }

    if (url.pathname === '/call' && request.method === 'POST') {
      const payload = (await request.json()) as Omit<QueuedRequest, 'id'>
      const id = crypto.randomUUID()
      return await new Promise<Response>((resolve) => {
        const timeout = setTimeout(() => {
          this.pending.delete(id)
          resolve(json({ error: 'Локальный API не ответил за 15 секунд' }, 504))
        }, 15_000)
        this.pending.set(id, {
          timeout,
          resolve: (response) => {
            clearTimeout(timeout)
            resolve(response)
          },
        })
        this.queue.push({ id, ...payload })
      })
    }

    return json({ error: 'Not found' }, 404)
  }
}
