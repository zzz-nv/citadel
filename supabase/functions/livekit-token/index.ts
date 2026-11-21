// @ts-nocheck
import { corsHeaders } from 'npm:@supabase/supabase-js@^2/cors'


import { AccessToken } from 'npm:livekit-server-sdk@^2'
import { createClient } from 'npm:@supabase/supabase-js@^2'

const LIVEKIT_API_KEY = Deno.env.get('LIVEKIT_API_KEY')
const LIVEKIT_API_SECRET = Deno.env.get('LIVEKIT_API_SECRET')
// Returned to the client alongside the token so the app never needs the URL
// compiled in. Set with `supabase secrets set LIVEKIT_URL=wss://...`.
const LIVEKIT_URL = Deno.env.get('LIVEKIT_URL')

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// Decode (never verify) the JWT payload so the logs show exactly what LiveKit
// will receive. `iss` is the API key — compare it with the LiveKit project the
// client is pointed at, and `video.room` is the room the token grants access to.
function decodeJwtPayload(token: string): Record<string, any> {
  const [, payload] = token.split('.')
  const b64 = payload.replace(/-/g, '+').replace(/_/g, '/')
  return JSON.parse(atob(b64))
}

Deno.serve(async (req: Request): Promise<Response> => {
  // 1. Handle Preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders })
  }
  
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  // 2. Validate the user manually (since we disabled gateway verification)
  console.log('[livekit-token] incoming request', {
    method: req.method,
    hasAuthHeader: Boolean(req.headers.get('Authorization')),
    hasSupabaseUrl: Boolean(Deno.env.get('SUPABASE_URL')),
    hasSupabaseAnonKey: Boolean(Deno.env.get('SUPABASE_ANON_KEY')),
    hasLivekitKey: Boolean(LIVEKIT_API_KEY),
    hasLivekitSecret: Boolean(LIVEKIT_API_SECRET),
  })

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    console.warn('[livekit-token] rejected: missing Authorization header')
    return json({ error: 'Missing auth header' }, 401)
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } }
  )
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) {
    console.error('[livekit-token] rejected: getUser failed', {
      message: authError?.message,
      status: authError?.status,
      hasUser: Boolean(user),
    })
    return json({ error: 'Unauthorized' }, 401)
  }

    // 3. Build the token
  try {
    const { roomName, participantName } = await req.json()
    console.log('[livekit-token] request body', { roomName, participantName })

    if (!roomName) return json({ error: 'Missing roomName' }, 400)

    // --- SECURITY CHECK (F1) ---
    if (roomName.startsWith('dm:')) {
      const ids = roomName.split(':')
      if (!ids.includes(user.id)) {
        console.warn(`[livekit-token] UNAUTHORIZED: User ${user.id} tried to join ${roomName}`)
        return json({ error: 'Unauthorized: You are not a participant in this DM.' }, 403)
      }
    } else {
      // Normal channel: it must exist before a token is minted. A query error
      // still allows the token, so a transient database problem does not break
      // voice for everyone — but "no such channel" does not.
      try {
        const { data: channel, error: channelError } = await supabase
          .from('channels')
          .select('id')
          .eq('name', roomName)
          .maybeSingle()

        if (!channelError && !channel) {
          console.warn(`[livekit-token] Channel ${roomName} not found; refusing token.`)
          return json({ error: 'That channel does not exist.' }, 403)
        }

        if (channelError) {
          console.warn(`[livekit-token] Channel check failed for ${roomName}:`, channelError.message)
        }
      } catch (err) {
        console.warn(`[livekit-token] Channel check threw:`, err)
      }
    }
    // --- END SECURITY CHECK ---

    const identity = user.user_metadata.username || user.id
    console.log('[livekit-token] building grant', {
      roomName,
      identity,
      apiKeyPrefix: LIVEKIT_API_KEY?.slice(0, 8),
    })

    const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity,
      name: participantName || user.user_metadata.username || 'User',
      ttl: '2h',
    })

    const grant = {
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
    }
    at.addGrant(grant)

    const token = await at.toJwt()
    const claims = decodeJwtPayload(token)

    // This is the key diagnostic line: `video.room` must equal the room the
    // client asked for, and `iss` must be the API key of the LiveKit project
    // LIVEKIT_URL points at.
    console.log('[livekit-token] minted token', {
      roomNameFromRequest: roomName,
      grant,
      tokenLength: token.length,
      tokenPrefix: token.slice(0, 24) + '...',
      claims: {
        iss: claims.iss,
        sub: claims.sub,
        name: claims.name,
        videoRoom: claims.video?.room,
        exp: claims.exp ? new Date(claims.exp * 1000).toISOString() : null,
      },
    })

    // Uncomment for a one-off deep dive (prints a usable 2h credential to logs):
    // console.log('[livekit-token] full token', token)

    return json({ token, url: LIVEKIT_URL ?? null, identity: at.identity, roomName })
  } catch (err) {
    console.error('[livekit-token] failed to mint token:', err)
    return json({ error: err.message }, 500)
  }
})