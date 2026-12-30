import { inspect } from 'node:util'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { version } from '../package.json'
import { type GenerateParams, Lupa, LupaError, lupa } from '../src/index.js'
import { apiError, job, json, mockApi, submission } from './helpers.js'

const VIDEO: GenerateParams = {
  model: 'seedance-2-5',
  prompt: 'A cat asleep on a blue blanket',
  duration: 5,
  quality: '720p',
}
const VIDEOS = 'POST /v1/videos/generations'
const IMAGES = 'POST /v1/images/generations'
const UPSCALES = 'POST /v1/images/upscales'

const client = (api: { fetch: typeof fetch }) => new Lupa({ apiKey: 'lupa_sk_test', fetch: api.fetch })

/** Runs timers until the promise settles; resolves to its value or its LupaError. */
async function settle<T>(promise: Promise<T>): Promise<T | LupaError> {
  const settled = promise.catch((err: unknown) => {
    if (err instanceof LupaError) return err
    throw err
  })
  await vi.runAllTimersAsync()
  return settled
}

async function failure(promise: Promise<unknown>): Promise<LupaError> {
  const result = await settle(promise)
  expect(result).toBeInstanceOf(LupaError)
  return result as LupaError
}

async function success<T>(promise: Promise<T>): Promise<T> {
  const result = await settle(promise)
  if (result instanceof LupaError) throw result
  return result
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('generate', () => {
  it('submits, polls until the job completes and returns it', async () => {
    const api = mockApi({
      [VIDEOS]: submission(job('v1', 'queued')),
      'GET /v1/jobs/v1': [json(job('v1', 'processing')), json(job('v1', 'completed'))],
    })
    const video = await success(client(api).generate(VIDEO))

    expect(video.output.url).toBe('https://cdn.lupa.art/v1.mp4')
    expect(video.jobs).toHaveLength(1)
    expect(api.to('GET /v1/jobs/v1')).toHaveLength(2)
    const [submit] = api.to(VIDEOS)
    expect(submit!.body).toEqual(VIDEO)
    expect(submit!.headers.get('authorization')).toBe('Bearer lupa_sk_test')
  })

  it('does not poll a job that comes back completed', async () => {
    const api = mockApi({ [IMAGES]: submission(job('i1', 'completed')) })
    await success(client(api).generate({ model: 'nano-banana-2', prompt: 'A cat' }))
    expect(api.calls.filter((c) => c.path.startsWith('/v1/jobs'))).toHaveLength(0)
  })

  it('returns every image of a batch, in order, polling only the pending ones', async () => {
    const api = mockApi({
      [IMAGES]: submission(job('a', 'completed'), job('b', 'queued'), job('c', 'queued')),
      'GET /v1/jobs?ids=b,c': json({ object: 'list', data: [job('c', 'completed'), job('b', 'processing')] }),
      'GET /v1/jobs/b': json(job('b', 'completed')),
    })
    const images = await success(client(api).generate({ model: 'nano-banana-2', prompt: 'A cat', batch: 3 }))
    expect(images.id).toBe('a')
    expect(images.jobs.map((j) => j.output.url)).toEqual(['a', 'b', 'c'].map((id) => `https://cdn.lupa.art/${id}.mp4`))
  })

  it('throws when a job fails, keeping the ones that completed', async () => {
    const api = mockApi({
      [IMAGES]: submission(job('a', 'queued'), job('b', 'queued')),
      'GET /v1/jobs?ids=a,b': json({ object: 'list', data: [job('a', 'completed'), job('b', 'failed')] }),
    })
    const err = await failure(client(api).generate({ model: 'nano-banana-2', prompt: 'A cat', batch: 2 }))
    expect(err).toMatchObject({
      code: 'job_failed',
      status: null,
      message: 'Did not pass review.',
      details: { job_id: 'b', code: 'content_policy' },
    })
    expect(err.jobs.map((j) => j.status)).toEqual(['completed', 'failed'])
  })

  it('times out with the submitted jobs, even in the middle of a hung poll', async () => {
    const api = mockApi({
      [VIDEOS]: submission(job('v1', 'queued')),
      'GET /v1/jobs/v1': (_call, signal) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
    })
    const started = Date.now()
    const err = await failure(client(api).generate(VIDEO, { timeout: 10_000 }))
    expect(err.code).toBe('timeout')
    expect(err.jobs.map((j) => j.id)).toEqual(['v1'])
    expect(Date.now() - started).toBe(10_000)
  })

  it('stops on abort and reports the jobs already submitted', async () => {
    const api = mockApi({ [VIDEOS]: submission(job('v1', 'queued')), 'GET /v1/jobs/v1': json(job('v1', 'processing')) })
    const controller = new AbortController()
    setTimeout(() => controller.abort('user left'), 7_000)
    const err = await failure(client(api).generate(VIDEO, { signal: controller.signal }))
    expect(err).toMatchObject({ code: 'aborted', cause: 'user left' })
    expect(err.jobs.map((j) => j.id)).toEqual(['v1'])
    expect(api.to('GET /v1/jobs/v1')).toHaveLength(2)
  })

  it('never polls faster than the API allows', async () => {
    const api = mockApi({ [VIDEOS]: submission(job('v1', 'queued')), 'GET /v1/jobs/v1': json(job('v1', 'processing')) })
    await failure(client(api).generate(VIDEO, { pollInterval: 1, timeout: 9_000 }))
    expect(api.to('GET /v1/jobs/v1')).toHaveLength(4)
  })

  it('keeps the submitted jobs on an error while polling', async () => {
    const api = mockApi({
      [VIDEOS]: submission(job('v1', 'queued')),
      'GET /v1/jobs/v1': apiError(401, 'invalid_api_key'),
    })
    const err = await failure(client(api).generate(VIDEO))
    expect(err).toMatchObject({ code: 'invalid_api_key', status: 401 })
    expect(err.jobs.map((j) => j.id)).toEqual(['v1'])
  })
})

describe('endpoint choice', () => {
  it.each([
    [{ model: 'seedance-2-5', prompt: 'x' }, VIDEOS],
    [{ model: 'nano-banana-2', prompt: 'x' }, IMAGES],
    [{ model: 'precision', image_url: 'https://example.com/a.jpg', resolution: '4k' }, UPSCALES],
  ])('sends %j to %s', async (params, route) => {
    const api = mockApi({ [route]: submission(job('j', 'queued')) })
    await success(client(api).submit(params))
    expect(api.to(route)).toHaveLength(1)
  })

  it('reads the catalog once', async () => {
    const api = mockApi({ [VIDEOS]: submission(job('v1', 'queued')) })
    const c = client(api)
    await success(c.submit(VIDEO))
    await success(c.submit(VIDEO))
    expect(api.to('GET /v1/models')).toHaveLength(1)
  })

  it('re-reads the catalog for a model launched after the first read', async () => {
    const api = mockApi({
      'GET /v1/models': [
        json({ image_models: [{ id: 'nano-banana-2' }] }),
        json({ video_models: [{ id: 'new-video' }] }),
      ],
      [IMAGES]: submission(job('i1', 'queued')),
      [VIDEOS]: submission(job('v1', 'queued')),
    })
    const c = client(api)
    await success(c.submit({ model: 'nano-banana-2', prompt: 'x' }))
    await success(c.submit({ model: 'new-video', prompt: 'x' }))
    expect(api.to(VIDEOS)).toHaveLength(1)
  })

  it('skips the catalog with `kind`, and for an accepted id the catalog leaves out', async () => {
    const api = mockApi({ [VIDEOS]: submission(job('v1', 'queued')), [IMAGES]: submission(job('i1', 'queued')) })
    await success(client(api).submit({ model: 'beta-model', prompt: 'x' }, { kind: 'video' }))
    await success(client(api).submit({ model: 'ideogram-4-5', prompt: 'x' }))
    expect(api.to('GET /v1/models')).toHaveLength(0)
  })

  it.each(['nope', 'toString', ''])('rejects the unknown model "%s" without submitting', async (model) => {
    const api = mockApi({})
    expect((await failure(client(api).submit({ model, prompt: 'x' }))).code).toBe('unknown_model')
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('passes unknown fields through untouched', async () => {
    const api = mockApi({ [VIDEOS]: submission(job('v1', 'queued')) })
    const params = { ...VIDEO, brand_new_field: { a: [1, null] } }
    await success(client(api).submit(params))
    expect(api.to(VIDEOS)[0]!.body).toEqual(params)
  })
})

describe('submit', () => {
  it('returns at once with the id, the jobs and the cost', async () => {
    const api = mockApi({ [VIDEOS]: submission(job('v1', 'queued')) })
    const request = await success(client(api).submit(VIDEO))
    expect(request).toMatchObject({ id: 'v1', status: 'queued', total_token_cost: 105, replayed: false })
    expect(request.jobs).toHaveLength(1)
  })

  it('retries 429, 5xx and network failures with one Idempotency-Key and body', async () => {
    const api = mockApi({
      [VIDEOS]: [
        new TypeError('fetch failed'),
        apiError(429, 'rate_limit_exceeded', { 'Retry-After': '12' }),
        new Response('<html>524</html>', { status: 524 }),
        submission(job('v1', 'queued')),
      ],
    })
    const started = Date.now()
    await success(client(api).submit(VIDEO))
    const calls = api.to(VIDEOS)
    expect(calls).toHaveLength(4)
    expect(new Set(calls.map((c) => c.headers.get('idempotency-key'))).size).toBe(1)
    expect(calls[0]!.headers.get('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/)
    expect(new Set(calls.map((c) => JSON.stringify(c.body))).size).toBe(1)
    expect(Date.now() - started).toBeGreaterThanOrEqual(12_000)
  })

  it('uses a new key per call, or the one given', async () => {
    const api = mockApi({ [VIDEOS]: submission(job('v1', 'queued')) })
    const c = client(api)
    await success(c.submit(VIDEO))
    await success(c.submit(VIDEO))
    await success(c.submit(VIDEO, { idempotencyKey: 'order-1234' }))
    const keys = api.to(VIDEOS).map((call) => call.headers.get('idempotency-key'))
    expect(new Set(keys).size).toBe(3)
    expect(keys[2]).toBe('order-1234')
  })

  it('reports a replay', async () => {
    const replay = json({ data: [job('v1', 'processing')], total_token_cost: 0 }, 202, {
      'Idempotent-Replayed': 'true',
    })
    const request = await success(client(mockApi({ [VIDEOS]: replay })).submit(VIDEO))
    expect(request).toMatchObject({ replayed: true, total_token_cost: 0 })
  })

  it.each([
    [400, 'validation_error'],
    [402, 'insufficient_balance'],
    [409, 'idempotency_conflict'],
    [500, 'provider_error'],
  ])('does not retry %i %s', async (status, name) => {
    const api = mockApi({ [VIDEOS]: apiError(status, name) })
    const err = await failure(client(api).submit(VIDEO, { idempotencyKey: 'order-1234' }))
    expect(err).toMatchObject({
      code: name,
      status,
      message: `${name} message`,
      details: { field: 'x' },
      requestId: 'req_1',
      idempotencyKey: 'order-1234',
    })
    expect(api.to(VIDEOS)).toHaveLength(1)
  })

  it('gives up after maxRetries, or when Retry-After is over a minute', async () => {
    const api = mockApi({ [VIDEOS]: apiError(503, 'service_unavailable') })
    expect((await failure(client(api).submit(VIDEO))).status).toBe(503)
    expect(api.to(VIDEOS)).toHaveLength(4)

    const slow = mockApi({ [VIDEOS]: apiError(429, 'rate_limit_exceeded', { 'Retry-After': '3600' }) })
    expect(await failure(client(slow).submit(VIDEO))).toMatchObject({ status: 429, retryAfterMs: 3_600_000 })
    expect(slow.to(VIDEOS)).toHaveLength(1)
  })

  it('gives up on a request that hangs and retries it', async () => {
    const hang = (_: unknown, signal: AbortSignal) =>
      new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    const api = mockApi({ [VIDEOS]: [hang, submission(job('v1', 'queued'))] })
    expect((await success(client(api).submit(VIDEO))).id).toBe('v1')
    expect(api.to(VIDEOS)).toHaveLength(2)
  })

  it('sends nothing when already aborted', async () => {
    const api = mockApi({})
    const err = await failure(client(api).submit(VIDEO, { signal: AbortSignal.abort() }))
    expect(err.code).toBe('aborted')
    expect(api.calls).toHaveLength(0)
  })

  it('reports an answer that is not JSON', async () => {
    const api = mockApi({ [VIDEOS]: new Response('oops', { status: 202 }) })
    expect((await failure(client(api).submit(VIDEO))).code).toBe('invalid_response')
  })
})

describe('requests', () => {
  it('get reads a job as it is, failed or not', async () => {
    const api = mockApi({ 'GET /v1/jobs/v1': json(job('v1', 'failed')) })
    expect(await success(client(api).requests.get('v1'))).toMatchObject({ id: 'v1', status: 'failed' })
  })

  it('wait takes an id and polls it at once', async () => {
    const api = mockApi({ 'GET /v1/jobs/v1': json(job('v1', 'completed')) })
    const started = Date.now()
    expect((await success(client(api).requests.wait('v1'))).output.url).toContain('v1')
    expect(Date.now()).toBe(started)
  })

  it('wait takes a submission', async () => {
    const api = mockApi({ [VIDEOS]: submission(job('v1', 'queued')), 'GET /v1/jobs/v1': json(job('v1', 'completed')) })
    const c = client(api)
    const request = await success(c.submit(VIDEO))
    expect((await success(c.requests.wait(request))).status).toBe('completed')
  })

  it('wait fails on an id the account does not have', async () => {
    const api = mockApi({ 'GET /v1/jobs?ids=a,b': json({ data: [job('a', 'processing')] }) })
    expect((await failure(client(api).requests.wait(['a', 'b']))).code).toBe('not_found')
  })
})

describe('other endpoints', () => {
  it.each([
    [VIDEO, 'video_generation'],
    [{ model: 'nano-banana-2', prompt: 'x' }, 'image_generation'],
    [{ model: 'precision', image_url: 'https://example.com/a.jpg', resolution: '4k' }, 'image_upscale'],
  ])('estimate adds the type to %j', async (params, type) => {
    const api = mockApi({ 'POST /v1/estimates': json({ object: 'estimate', total_token_cost: 105 }) })
    expect((await success(client(api).estimate(params))).total_token_cost).toBe(105)
    expect(api.to('POST /v1/estimates')[0]!.body).toEqual({ ...params, type })
  })

  it('credits reads the balance', async () => {
    const api = mockApi({ 'GET /v1/credits': json({ object: 'credits', balance: 1250, balance_usd: 12.5 }) })
    expect((await success(client(api).credits())).balance_usd).toBe(12.5)
  })

  it('upload puts the bytes without the API key and returns the public URL', async () => {
    const api = mockApi({
      'POST /v1/uploads': json({ upload_url: 'https://upload.lupa.art/f?sig=1', url: 'https://cdn.lupa.art/f.png' }),
      'PUT https://upload.lupa.art/f?sig=1': new Response('', { status: 200 }),
    })
    const bytes = new Uint8Array([1, 2, 3])
    const url = await success(client(api).upload(bytes, { filename: 'f.png', content_type: 'image/png' }))
    expect(url).toBe('https://cdn.lupa.art/f.png')
    const put = api.calls.at(-1)!
    expect(put.headers.get('authorization')).toBeNull()
    expect(put.headers.get('content-type')).toBe('image/png')
    expect(put.body).toBe(bytes)
  })
})

describe('configuration', () => {
  it('says which SDK version is calling', async () => {
    const api = mockApi({ 'GET /v1/credits': json({ balance: 1 }) })
    await success(client(api).credits())
    expect(api.calls[0]!.headers.get('user-agent')).toBe(`lupa-ts/${version}`)
  })

  it('takes the base URL from LUPA_BASE_URL', async () => {
    const api = mockApi({ 'GET https://staging.test/v1/credits': json({ balance: 1 }) })
    vi.stubEnv('LUPA_BASE_URL', 'https://staging.test')
    await success(client(api).credits())
    expect(api.calls).toHaveLength(1)
  })

  it('reads LUPA_API_KEY and the global fetch when a request is made', async () => {
    const api = mockApi({ 'GET /v1/credits': json({ balance: 1 }) })
    vi.stubEnv('LUPA_API_KEY', '')
    expect((await failure(lupa.credits())).code).toBe('missing_api_key')
    vi.stubEnv('LUPA_API_KEY', 'lupa_sk_env')
    vi.stubGlobal('fetch', api.fetch)
    await success(lupa.credits())
    expect(api.calls[0]!.headers.get('authorization')).toBe('Bearer lupa_sk_env')
  })

  it('merges settings, and an undefined apiKey keeps the environment default', async () => {
    const api = mockApi({ 'GET https://staging.test/v1/credits': json({ balance: 1 }) })
    vi.stubEnv('LUPA_API_KEY', 'lupa_sk_env')
    const c = new Lupa({ fetch: api.fetch })
    c.config({ apiKey: undefined })
    c.config({ baseUrl: 'https://staging.test/' })
    await success(c.credits())
    expect(api.calls[0]!.headers.get('authorization')).toBe('Bearer lupa_sk_env')
  })

  it('refuses a client whose own key is unset instead of using LUPA_API_KEY', () => {
    vi.stubEnv('LUPA_API_KEY', 'lupa_sk_env')
    expect(() => new Lupa({ apiKey: undefined })).toThrow(LupaError)
  })

  it('keeps clients apart and never prints the key', async () => {
    const api = mockApi({ 'GET /v1/credits': json({ balance: 1 }) })
    const [a, b] = ['lupa_sk_a', 'lupa_sk_b'].map((apiKey) => new Lupa({ apiKey, fetch: api.fetch }))
    await success(a!.credits())
    await success(b!.credits())
    expect(api.calls.map((c) => c.headers.get('authorization'))).toEqual(['Bearer lupa_sk_a', 'Bearer lupa_sk_b'])
    expect(inspect(a, { depth: 5, showHidden: true }) + JSON.stringify(a)).not.toContain('lupa_sk_a')
  })
})
