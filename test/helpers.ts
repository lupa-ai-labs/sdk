import type { Job } from '../src/index.js'

export const CATALOG = {
  object: 'model_catalog',
  image_models: [{ id: 'nano-banana-2' }],
  video_models: [{ id: 'seedance-2-5' }],
  upscale_models: [{ id: 'precision' }],
  presets: [],
  aros_characters: [],
}

export function job(id: string, status: Job['status'], extra: Partial<Job> = {}): Job {
  return {
    object: 'job',
    id,
    type: 'video_generation',
    status,
    model: 'seedance-2-5',
    token_cost: 105,
    progress: null,
    output:
      status === 'completed'
        ? {
            url: `https://cdn.lupa.art/${id}.mp4`,
            thumbnail_url: null,
            content_type: 'video/mp4',
            width: null,
            height: null,
          }
        : null,
    error: status === 'failed' ? { code: 'content_policy', message: 'Did not pass review.' } : null,
    created_at: '2026-12-30T00:00:00.000Z',
    started_at: null,
    completed_at: null,
    ...extra,
  }
}

export const submission = (...jobs: Job[]) =>
  json({ object: 'list', data: jobs, total_token_cost: 105 * jobs.length }, 202)

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

export const apiError = (status: number, name: string, headers: Record<string, string> = {}) =>
  json(
    { status_code: status, name, message: `${name} message`, details: { field: 'x' }, request_id: 'req_1' },
    status,
    headers,
  )

export interface Call {
  method: string
  path: string
  headers: Headers
  body: unknown
}

type Reply = Response | Error | ((call: Call, signal: AbortSignal) => Response | Promise<Response>)

/** A fetch that answers each `METHOD /path` with its replies in order (the last one repeats). */
export function mockApi(routes: Record<string, Reply | Reply[]>) {
  const calls: Call[] = []
  const queues = new Map<string, Reply[]>()
  for (const [route, replies] of Object.entries({ 'GET /v1/models': json(CATALOG), ...routes })) {
    queues.set(route, Array.isArray(replies) ? [...replies] : [replies])
  }
  const fetchMock = (async (url: string, init: RequestInit) => {
    const { pathname, search, origin } = new URL(url)
    const path = (origin === 'https://api.lupa.art' ? '' : origin) + pathname + search
    const call: Call = {
      method: init.method!,
      path,
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
    }
    calls.push(call)
    const queue = queues.get(`${call.method} ${path}`)
    if (!queue) throw new Error(`Unexpected call: ${call.method} ${path}`)
    const reply = queue.length > 1 ? queue.shift()! : queue[0]!
    if (typeof reply === 'function') return reply(call, init.signal!)
    if (reply instanceof Error) throw reply
    return reply.clone()
  }) as typeof fetch
  return { fetch: fetchMock, calls, to: (route: string) => calls.filter((c) => `${c.method} ${c.path}` === route) }
}
