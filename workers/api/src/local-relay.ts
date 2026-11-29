import { DurableObject } from 'cloudflare:workers'

// Мост к локальному API. Браузер ходит на прежний адрес Worker, Worker
// пересылает запрос через WebSocket на компьютер с site.db и получает ответ.
// Исходящее соединение инициирует компьютер — туннель и домен не нужны.

type Pending = {
  resolve: (response: Response) => void
  timeout: ReturnType<typeof setTimeout>
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

export class LocalRelay extends DurableObject {
  private sockets = new Set<WebSocket>()
  private pending = new Map<string, Pending>()

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair()
      const client = pair[0]
      const server = pair[1]
      this.ctx.acceptWebSocket(server)
      this.sockets.add(server)
      return new Response(null, { status: 101, webSocket: client })
    }

    if (url.pathname === '/status') {
      return json({ connected: this.sockets.size > 0 })
    }

    if (url.pathname === '/call' && request.method === 'POST') {
      if (this.sockets.size === 0) {
        return json({ error: 'Локальный API не подключён' }, 503)
      }
      const payload = (await request.json()) as {
        method: string
        path: string
        headers: Record<string, string>
        body: string
      }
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
        const socket = this.sockets.values().next().value as WebSocket | undefined
        try {
          socket!.send(JSON.stringify({ type: 'request', id, ...payload }))
        } catch {
          this.pending.delete(id)
          clearTimeout(timeout)
          resolve(json({ error: 'Соединение с локальным API разорвано' }, 503))
        }
      })
    }

    return json({ error: 'Not found' }, 404)
  }

  webSocketMessage(_socket: WebSocket, message: ArrayBuffer | string): void {
    let data: any
    try {
      data = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message))
    } catch {
      return
    }
    if (data?.type !== 'response' || !data.id) return
    const pending = this.pending.get(String(data.id))
    if (!pending) return
    this.pending.delete(String(data.id))

    const bytes = data.bodyB64
      ? Uint8Array.from(atob(String(data.bodyB64)), (ch) => ch.charCodeAt(0))
      : null
    pending.resolve(new Response(bytes, {
      status: Number(data.status) || 200,
      headers: data.headers || { 'Content-Type': 'application/json; charset=utf-8' },
    }))
  }

  webSocketClose(socket: WebSocket): void {
    this.sockets.delete(socket)
  }

  webSocketError(socket: WebSocket): void {
    this.sockets.delete(socket)
  }
}
