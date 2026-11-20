// @ts-nocheck
//
// Mints storage upload URLs, and deletes files, using the service key that
// Supabase injects into every function. This is what lets a brand-new project
// work without the owner creating storage policies by hand: the browser never
// writes to storage directly with its own key.
//
// Uploads stay direct (browser -> storage), so file size is bounded by the
// bucket limit, not the function payload limit.
import { corsHeaders } from 'npm:@supabase/supabase-js@^2/cors'
import { createClient } from 'npm:@supabase/supabase-js@^2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
// Older projects expose SERVICE_ROLE_KEY; newer ones may expose SECRET_KEY.
const SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
  Deno.env.get('SUPABASE_SECRET_KEY') ??
  ''

const BUCKETS = new Set(['chat-attachments', 'avatars'])

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

const MAX_DELETE_PATHS = 100

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders })
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'Missing auth header' }, 401)

  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: { user }, error: authError } = await userClient.auth.getUser()
  if (authError || !user) {
    console.warn('[storage-sign] rejected: not signed in')
    return json({ error: 'Unauthorized' }, 401)
  }

  if (!SERVICE_KEY) {
    console.error('[storage-sign] no service key available')
    return json({ error: 'Storage is not configured' }, 500)
  }

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const body = await req.json()
    const bucket = String(body?.bucket || '')
    if (!BUCKETS.has(bucket)) return json({ error: 'Unknown bucket' }, 400)

    if (body.action === 'upload') {
      const contentType = String(body.contentType || 'image/jpeg')
      const ext = EXT_BY_TYPE[contentType]
      if (!ext) return json({ error: 'Unsupported file type' }, 400)

      // The path is generated here, never accepted from the client, so nobody
      // can ask for a URL that overwrites an existing file.
      const path = `${user.id}/${crypto.randomUUID()}.${ext}`
      const { data, error } = await admin.storage
        .from(bucket)
        .createSignedUploadUrl(path)
      if (error) throw error

      return json({ bucket, path: data.path, token: data.token })
    }

    if (body.action === 'delete') {
      const requested: unknown[] = Array.isArray(body.paths) ? body.paths : []
      const paths = requested
        .filter((p): p is string => typeof p === 'string' && p.length > 0)
        .slice(0, MAX_DELETE_PATHS)

      // Only files inside the caller's own folder are ever touched. Anything
      // else is reported as skipped, never deleted.
      const own = paths.filter((p) => p.startsWith(`${user.id}/`))
      const skipped = paths.length - own.length

      if (own.length > 0) {
        const { error } = await admin.storage.from(bucket).remove(own)
        if (error) throw error
      }

      return json({ removed: own.length, skipped })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    console.error('[storage-sign] failed:', err)
    return json({ error: err.message || 'Storage request failed' }, 500)
  }
})
