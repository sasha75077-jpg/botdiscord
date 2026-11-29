import { Hono } from 'hono'
import { SignJWT, jwtVerify } from 'jose'
import type { Env } from '../index'

const auth = new Hono<{ Bindings: Env }>()

// JWT helpers
async function createToken(payload: any, secret: string, expiresIn: string) {
  const encoder = new TextEncoder()
  const secretKey = encoder.encode(secret)

  const jwt = await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretKey)

  return jwt
}

export async function verifyToken(token: string, secret: string) {
  try {
    const encoder = new TextEncoder()
    const secretKey = encoder.encode(secret)
    const { payload } = await jwtVerify(token, secretKey)
    return payload
  } catch {
    return null
  }
}

// Пишущий доступ: JWT пользователя или сервисный ключ бота
export async function requireWriter(c: any, env: Env): Promise<boolean> {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) return false
  const token = header.substring(7)
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) return true
  const payload = await verifyToken(token, env.SECRET_KEY)
  return !!payload
}

// Hash password (simple SHA-256 for now)
async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(password)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

// GET /auth/discord/url
auth.get('/discord/url', async (c) => {
  const guildId = c.req.query('guild_id')
  const state = guildId ? `guild:${guildId}` : 'none'

  const params = new URLSearchParams({
    client_id: c.env.DISCORD_CLIENT_ID,
    redirect_uri: `${c.env.FRONTEND_URL}/auth/callback`, // Discord redirects to frontend
    response_type: 'code',
    scope: 'identify guilds email',
    state,
  })

  const url = `${c.env.DISCORD_API_ENDPOINT}/oauth2/authorize?${params}`
  return c.json({ url })
})

// POST /auth/discord/callback
auth.post('/discord/callback', async (c) => {
  const { code, guild_id } = await c.req.json<{ code: string; guild_id?: string }>()

  if (!code) {
    return c.json({ error: 'Missing code' }, 400)
  }

  try {
    // Exchange code for token
    const tokenResponse = await fetch(`${c.env.DISCORD_API_ENDPOINT}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: c.env.DISCORD_CLIENT_ID,
        client_secret: c.env.DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${c.env.FRONTEND_URL}/auth/callback`,
      }),
    })

    if (!tokenResponse.ok) {
      return c.json({ error: 'Failed to exchange code' }, 400)
    }

    const tokenData = await tokenResponse.json<{ access_token: string }>()

    // Get user info
    const userResponse = await fetch(`${c.env.DISCORD_API_ENDPOINT}/users/@me`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })

    if (!userResponse.ok) {
      return c.json({ error: 'Failed to get user info' }, 400)
    }

    const userData = await userResponse.json<{
      id: string
      username: string
      global_name?: string | null
      avatar: string | null
    }>()
    const discordId = userData.id
    // Профиль Discord нужен панели, чтобы показывать аватар и ник
    // авторизовавшегося человека вместо хардкода «User».
    const profile = {
      username: userData.username || null,
      global_name: userData.global_name || null,
      avatar: userData.avatar
        ? `https://cdn.discordapp.com/avatars/${discordId}/${userData.avatar}.png?size=128`
        : null,
    }

    // Get user guilds
    const guildsResponse = await fetch(`${c.env.DISCORD_API_ENDPOINT}/users/@me/guilds`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })

    if (!guildsResponse.ok) {
      return c.json({ error: 'Failed to get guilds' }, 400)
    }

    const userGuilds = await guildsResponse.json<Array<{ id: string }>>()

    let targetGuildId: string | null

    if (guild_id) {
      // Check user is in this guild
      const userGuildIds = userGuilds.map(g => g.id)
      if (!userGuildIds.includes(guild_id)) {
        return c.json({ error: 'You are not a member of this guild' }, 403)
      }
      targetGuildId = guild_id
    } else {
      // Find first registered guild
      const registeredGuilds = await c.env.DB.prepare(
        'SELECT guild_id FROM guilds WHERE is_active = 1'
      ).all<{ guild_id: string }>()

      const registeredGuildIds = registeredGuilds.results.map(g => g.guild_id)
      const userGuildIds = userGuilds.map(g => g.id)
      const commonGuilds = userGuildIds.filter(id => registeredGuildIds.includes(id))

      // Незнакомец: ни одного общего сервера -> гостевая сессия (только витрина)
      if (commonGuilds.length === 0) {
        const strangerPayload = {
          user_type: 'discord', discord_id: discordId, guild_id: null, role: 'stranger', ...profile,
        }
        const accessToken = await createToken(strangerPayload, c.env.SECRET_KEY, '1h')
        const refreshToken = await createToken(strangerPayload, c.env.SECRET_KEY, '7d')
        return c.json({ access_token: accessToken, refresh_token: refreshToken })
      }

      targetGuildId = commonGuilds[0]
    }

    // Get user role
    const permission = await c.env.DB.prepare(
      'SELECT role FROM permissions WHERE discord_id = ? AND guild_id = ?'
    ).bind(discordId, targetGuildId).first<{ role: string }>()

    const role = permission?.role || 'user'

    // Create JWT tokens
    const discordPayload = {
      user_type: 'discord',
      discord_id: discordId,
      guild_id: targetGuildId,
      role,
      ...profile,
    }
    const accessToken = await createToken(discordPayload, c.env.SECRET_KEY, '1h')
    const refreshToken = await createToken(discordPayload, c.env.SECRET_KEY, '7d')

    return c.json({
      access_token: accessToken,
      refresh_token: refreshToken,
    })
  } catch (error) {
    console.error('OAuth callback error:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})

// POST /auth/owner/login
auth.post('/owner/login', async (c) => {
  const { email, password } = await c.req.json<{ email: string; password: string }>()

  // Get or create owner account
  let owner = await c.env.DB.prepare(
    'SELECT * FROM owner_account WHERE id = 1'
  ).first<{ email: string; password_hash: string }>()

  if (!owner) {
    const passwordHash = await hashPassword(c.env.OWNER_PASSWORD)
    await c.env.DB.prepare(
      'INSERT INTO owner_account (id, email, password_hash) VALUES (1, ?, ?)'
    ).bind(c.env.OWNER_EMAIL, passwordHash).run()

    owner = { email: c.env.OWNER_EMAIL, password_hash: passwordHash }
  }

  // Verify credentials
  if (owner.email !== email) {
    return c.json({ error: 'Incorrect email or password' }, 401)
  }

  const passwordHash = await hashPassword(password)
  if (owner.password_hash !== passwordHash) {
    return c.json({ error: 'Incorrect email or password' }, 401)
  }

  // Update last login
  await c.env.DB.prepare(
    'UPDATE owner_account SET last_login = CURRENT_TIMESTAMP WHERE id = 1'
  ).run()

  // Create tokens
  const accessToken = await createToken(
    { user_type: 'owner', email: owner.email, role: 'owner' },
    c.env.SECRET_KEY,
    '1h'
  )

  const refreshToken = await createToken(
    { user_type: 'owner', email: owner.email, role: 'owner' },
    c.env.SECRET_KEY,
    '7d'
  )

  return c.json({
    access_token: accessToken,
    refresh_token: refreshToken,
  })
})

// POST /auth/refresh
auth.post('/refresh', async (c) => {
  const { refresh_token } = await c.req.json<{ refresh_token: string }>()

  const payload = await verifyToken(refresh_token, c.env.SECRET_KEY)

  if (!payload) {
    return c.json({ error: 'Invalid or expired refresh token' }, 401)
  }

  const userType = payload.user_type as string

  let accessToken: string
  let newRefreshToken: string

  if (userType === 'owner') {
    accessToken = await createToken(
      { user_type: 'owner', email: payload.email, role: 'owner' },
      c.env.SECRET_KEY,
      '1h'
    )
    newRefreshToken = await createToken(
      { user_type: 'owner', email: payload.email, role: 'owner' },
      c.env.SECRET_KEY,
      '7d'
    )
  } else if (userType === 'discord') {
    // Гильдия из токена могла исчезнуть (бот вышел/сервер удален). Старый
    // токен продолжал бы стучаться в неё и давать 403/пустые данные — перед
    // выпуском новых токенов проверяем, что сервер всё ещё активен, и при
    // необходимости берем первый активный сервер с правами пользователя.
    let guildId = payload.guild_id as string | null
    if (guildId) {
      const activeGuild = await c.env.DB.prepare(
        'SELECT 1 FROM guilds WHERE guild_id = ? AND is_active = 1'
      ).bind(guildId).first()
      if (!activeGuild) {
        const fallback = await c.env.DB.prepare(
          `SELECT p.guild_id FROM permissions p
           JOIN guilds g ON g.guild_id = p.guild_id
           WHERE p.discord_id = ? AND g.is_active = 1
           ORDER BY g.joined_at ASC LIMIT 1`
        ).bind(payload.discord_id as string).first<{ guild_id: string }>()
        guildId = fallback?.guild_id || null
      }
    }

    // Гость без сервера остается гостем
    const profile = {
      username: payload.username || null,
      global_name: payload.global_name || null,
      avatar: payload.avatar || null,
    }
    if (!guildId) {
      const strangerPayload = {
        user_type: 'discord', discord_id: payload.discord_id, guild_id: null,
        role: 'stranger', ...profile,
      }
      accessToken = await createToken(strangerPayload, c.env.SECRET_KEY, '1h')
      newRefreshToken = await createToken(strangerPayload, c.env.SECRET_KEY, '7d')
    } else {
      // Refresh role from DB
      const permission = await c.env.DB.prepare(
        'SELECT role FROM permissions WHERE discord_id = ? AND guild_id = ?'
      ).bind(payload.discord_id as string, guildId)
        .first<{ role: string }>()

      const role = permission?.role || 'user'

      const discordPayload = {
        user_type: 'discord',
        discord_id: payload.discord_id,
        guild_id: guildId,
        role,
        ...profile,
      }
      accessToken = await createToken(discordPayload, c.env.SECRET_KEY, '1h')
      newRefreshToken = await createToken(discordPayload, c.env.SECRET_KEY, '7d')
    }
  } else {
    return c.json({ error: 'Invalid token payload' }, 400)
  }

  return c.json({
    access_token: accessToken,
    refresh_token: newRefreshToken,
  })
})

// POST /auth/switch - сменить активный сервер (discord-сессии)
auth.post('/switch', async (c) => {
  const authHeader = c.req.header('Authorization')

  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ error: 'Missing authorization' }, 401)
  }

  const payload = await verifyToken(authHeader.substring(7), c.env.SECRET_KEY)

  if (!payload || payload.user_type !== 'discord') {
    return c.json({ error: 'Invalid token' }, 401)
  }

  const { guild_id } = await c.req.json<{ guild_id: string }>()

  if (!guild_id) {
    return c.json({ error: 'Missing guild_id' }, 400)
  }

  const discordId = payload.discord_id as string

  // Проверка членства: строка в users/permissions ИЛИ живой состав Discord
  let isMember = false
  const member = await c.env.DB.prepare(
    'SELECT 1 FROM users WHERE discord_id = ? AND guild_id = ? UNION SELECT 1 FROM permissions WHERE discord_id = ? AND guild_id = ? LIMIT 1'
  ).bind(discordId, guild_id, discordId, guild_id).first()
  if (member) {
    isMember = true
  } else if (c.env.DISCORD_BOT_TOKEN) {
    try {
      const mresp = await fetch(
        `${c.env.DISCORD_API_ENDPOINT}/guilds/${guild_id}/members/${discordId}`,
        { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
      )
      isMember = mresp.ok
    } catch {
      isMember = false
    }
  }
  if (!isMember) {
    return c.json({ error: 'You are not a member of this guild' }, 403)
  }

  const permission = await c.env.DB.prepare(
    'SELECT role FROM permissions WHERE discord_id = ? AND guild_id = ?'
  ).bind(discordId, guild_id).first<{ role: string }>()

  const role = permission?.role || 'user'

  const discordPayload = {
    user_type: 'discord',
    discord_id: discordId,
    guild_id,
    role,
    username: payload.username || null,
    global_name: payload.global_name || null,
    avatar: payload.avatar || null,
  }
  const accessToken = await createToken(discordPayload, c.env.SECRET_KEY, '1h')
  const refreshToken = await createToken(discordPayload, c.env.SECRET_KEY, '7d')

  return c.json({ access_token: accessToken, refresh_token: refreshToken })
})

// GET /auth/family-status —.check whether the Discord user already has one of
// the bound family/first-rank roles, and which bot servers they are on.
auth.get('/family-status', async (c) => {
  const authHeader = c.req.header('Authorization')
  if (!authHeader?.startsWith('Bearer ')) return c.json({ error: 'Missing authorization' }, 401)
  const payload = await verifyToken(authHeader.substring(7), c.env.SECRET_KEY)
  if (!payload || payload.user_type !== 'discord' || !payload.discord_id) {
    return c.json({ error: 'Invalid token' }, 401)
  }
  const discordId = String(payload.discord_id)

  const active = await c.env.DB.prepare(
    'SELECT guild_id FROM guilds WHERE is_active = 1 ORDER BY joined_at ASC'
  ).all<{ guild_id: string }>()
  const settingsRows = await c.env.DB.prepare(
    "SELECT guild_id, setting_value FROM guild_settings WHERE setting_key IN ('family_member_role_ids','first_rank_role_ids')"
  ).all<{ guild_id: string; setting_value: string }>()
  const rankRows = await c.env.DB.prepare(
    'SELECT guild_id, role_id FROM ranks WHERE sort_order = 1'
  ).all<{ guild_id: string; role_id: number | string }>()
  const showcaseRows = await c.env.DB.prepare(
    'SELECT guild_id, title, invite_url FROM showcase_servers WHERE is_active = 1 ORDER BY sort_order ASC, id ASC'
  ).all<{ guild_id: string | null; title: string; invite_url: string }>()

  const guilds: Array<{
    id: string; name: string; icon_url: string | null;
    member: boolean; has_family_role: boolean;
    invite_url: string | null; invite_title: string | null;
  }> = []
  let inFamily = false

  for (const g of active.results) {
    const roleIds = new Set<string>()
    for (const r of settingsRows.results) {
      if (r.guild_id !== g.guild_id) continue
      String(r.setting_value || '').split(',')
        .map((id) => id.trim()).filter(Boolean).forEach((id) => roleIds.add(id))
    }
    const rank = rankRows.results.find((r) => r.guild_id === g.guild_id)
    if (rank) roleIds.add(String(rank.role_id))

    const invites = showcaseRows.results.filter((s) => s.guild_id === g.guild_id)
    let member = false
    let hasFamilyRole = false
    let name = g.guild_id
    let iconUrl: string | null = null

    if (c.env.DISCORD_BOT_TOKEN) {
      try {
        const headers = { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` }
        const memberResp = await fetch(
          `${c.env.DISCORD_API_ENDPOINT}/guilds/${g.guild_id}/members/${discordId}`,
          { headers }
        )
        member = memberResp.ok
        if (member) {
          const m = await memberResp.json<{ roles?: string[] }>()
          hasFamilyRole = (m.roles || []).some((r) => roleIds.has(String(r)))
          if (hasFamilyRole) inFamily = true
        }
        const guildResp = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${g.guild_id}`, { headers })
        if (guildResp.ok) {
          const gd = await guildResp.json<{ name?: string; icon?: string | null }>()
          name = gd.name || name
          iconUrl = gd.icon
            ? `https://cdn.discordapp.com/icons/${g.guild_id}/${gd.icon}.png?size=64`
            : null
        }
      } catch { /* ignore */ }
    }

    guilds.push({
      id: g.guild_id,
      name,
      icon_url: iconUrl,
      member,
      has_family_role: hasFamilyRole,
      invite_url: invites[0]?.invite_url || null,
      invite_title: invites[0]?.title || null,
    })
  }

  return c.json({
    in_family: inFamily,
    guild_id: payload.guild_id || null,
    guilds,
  })
})

// GET /auth/me
auth.get('/me', async (c) => {
  const authHeader = c.req.header('Authorization')

  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ error: 'Missing authorization' }, 401)
  }

  const token = authHeader.substring(7)
  const payload = await verifyToken(token, c.env.SECRET_KEY)

  if (!payload) {
    return c.json({ error: 'Invalid token' }, 401)
  }

  return c.json(payload)
})

export const authRoutes = auth
