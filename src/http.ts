import { version } from '../package.json'
import { abortedError, errorFromResponse, LupaError } from './errors.js'
import { withRetries } from './retry.js'
import { withDeadline } from './timing.js'
import type { LupaConfig, RequestOptions } from './types/index.js'

const DEFAULT_BASE_URL = 'https://api.lupa.art'
const DEFAULT_MAX_RETRIES = 3
const DEFAULT_REQUEST_TIMEOUT_MS = 60_000

interface ApiRequest extends RequestOptions {
  method: 'GET' | 'POST'
  path: string
  body?: unknown
  headers?: Record<string, string>
}

interface ApiResponse<T> {
  data: T
  headers: Headers
}

/** Talks HTTP to the API: authentication, timeouts, retries and errors. */
export class HttpClient {
  #config: LupaConfig = {}

  configure(config: LupaConfig): void {
    const given = Object.entries(config).filter(([, value]) => value !== undefined)
    this.#config = { ...this.#config, ...Object.fromEntries(given) }
  }

  async get<T>(path: string, { signal }: RequestOptions): Promise<T> {
    const { data } = await this.request<T>({ method: 'GET', path, signal })
    return data
  }

  async post<T>(path: string, body: unknown, { signal }: RequestOptions): Promise<T> {
    const { data } = await this.request<T>({ method: 'POST', path, body, signal })
    return data
  }

  async request<T>({ method, path, body, headers, signal }: ApiRequest): Promise<ApiResponse<T>> {
    const init: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${this.#apiKey()}`,
        'User-Agent': `lupa-ts/${version}`,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }
    const response = await this.#send(`${this.#baseUrl()}${path}`, init, signal)
    return { data: parseJson<T>(response), headers: response.headers }
  }

  /** Sends bytes to an already signed URL: the API key must not travel with them. */
  async putFile(url: string, data: Blob | ArrayBuffer | Uint8Array, contentType: string, { signal }: RequestOptions) {
    await this.#send(url, { method: 'PUT', headers: { 'Content-Type': contentType }, body: data as BodyInit }, signal)
  }

  #send(url: string, init: RequestInit, signal: AbortSignal | undefined): Promise<TextResponse> {
    const {
      fetch = globalThis.fetch,
      maxRetries = DEFAULT_MAX_RETRIES,
      requestTimeout = DEFAULT_REQUEST_TIMEOUT_MS,
    } = this.#config
    return withRetries({ maxRetries, signal }, async () => {
      const response = await fetchText(fetch, url, init, requestTimeout, signal)
      if (!response.ok) throw errorFromResponse(response)
      return response
    })
  }

  #baseUrl(): string {
    return (this.#config.baseUrl ?? (readEnv('LUPA_BASE_URL') || DEFAULT_BASE_URL)).replace(/\/+$/, '')
  }

  /** Read per request, so importing the SDK before loading a .env file works. */
  #apiKey(): string {
    const key = (this.#config.apiKey || readEnv('LUPA_API_KEY'))?.trim()
    if (!key) throw new LupaError('missing_api_key', 'No API key. Set LUPA_API_KEY or call lupa.config({ apiKey }).')
    return key
  }
}

/** A response whose body has already been read. */
export interface TextResponse {
  ok: boolean
  status: number
  headers: Headers
  text: string
}

async function fetchText(
  fetch: typeof globalThis.fetch,
  url: string,
  init: RequestInit,
  timeout: number,
  signal: AbortSignal | undefined,
): Promise<TextResponse> {
  const timedOut = () => new LupaError('connection_error', `No response within ${timeout} ms.`)
  try {
    return await withDeadline({ ms: timeout, signal, onExpired: timedOut }, async (deadline) => {
      const response = await fetch(url, { ...init, signal: deadline })
      // Read here so that the deadline covers the body too.
      return { ok: response.ok, status: response.status, headers: response.headers, text: await response.text() }
    })
  } catch (cause) {
    if (cause instanceof LupaError) throw cause
    if (signal?.aborted) throw abortedError(signal)
    throw new LupaError('connection_error', 'Could not reach the server.', { cause })
  }
}

function parseJson<T>({ text, headers }: TextResponse): T {
  try {
    return JSON.parse(text) as T
  } catch (cause) {
    throw new LupaError('invalid_response', 'The API answered with something that is not JSON.', {
      requestId: headers.get('x-request-id'),
      cause,
    })
  }
}

function readEnv(name: string): string | undefined {
  return typeof process === 'undefined' ? undefined : process.env?.[name]
}
