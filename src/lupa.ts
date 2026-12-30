import { addContext, LupaError } from './errors.js'
import { HttpClient } from './http.js'
import { ModelKinds } from './model-kinds.js'
import { Requests } from './requests.js'
import type {
  Credits,
  Estimate,
  GenerateOptions,
  GenerateParams,
  Generation,
  Job,
  LupaConfig,
  ModelCatalog,
  ModelKind,
  ModelOptions,
  RequestOptions,
  Submission,
  SubmitOptions,
  Upload,
  UploadParams,
} from './types/index.js'

const ENDPOINTS: Record<ModelKind, { path: string; estimateType: string }> = {
  image: { path: '/v1/images/generations', estimateType: 'image_generation' },
  video: { path: '/v1/videos/generations', estimateType: 'video_generation' },
  upscale: { path: '/v1/images/upscales', estimateType: 'image_upscale' },
}

export class Lupa {
  readonly #http = new HttpClient()
  readonly #kinds = new ModelKinds()

  /** Requests submitted earlier. */
  readonly requests = new Requests(this.#http)

  constructor(config: LupaConfig = {}) {
    // An unset variable must not fall back to LUPA_API_KEY and spend another account's credits.
    if ('apiKey' in config && !config.apiKey) {
      throw new LupaError('missing_api_key', 'The `apiKey` given to this client is empty.')
    }
    this.config(config)
  }

  /** Changes the given settings and keeps the rest. */
  config(config: LupaConfig): void {
    this.#http.configure(config)
  }

  /** Submits a request and waits for its result. Throws a `LupaError` if any job fails. */
  async generate(params: GenerateParams, options: GenerateOptions = {}): Promise<Generation> {
    const submission = await this.submit(params, options)
    return this.requests.wait(submission, options)
  }

  /** Submits a request and returns at once. */
  async submit(params: GenerateParams, options: SubmitOptions = {}): Promise<Submission> {
    const { path } = ENDPOINTS[await this.#kindOf(params.model, options)]
    // Every retry of this submit shares the key, so it is charged once.
    const idempotencyKey = options.idempotencyKey ?? crypto.randomUUID()
    try {
      const { data, headers } = await this.#http.request<{ data: Job[]; total_token_cost: number }>({
        method: 'POST',
        path,
        body: params,
        headers: { 'Idempotency-Key': idempotencyKey },
        signal: options.signal,
      })
      const [first] = data.data ?? []
      if (!first) throw new LupaError('invalid_response', 'The API returned no jobs.')
      return {
        ...first,
        jobs: data.data,
        total_token_cost: data.total_token_cost,
        replayed: headers.get('idempotent-replayed') === 'true',
      }
    } catch (error) {
      throw addContext(error, { idempotencyKey })
    }
  }

  /** What a request would cost right now. Spends nothing. */
  async estimate(params: GenerateParams, options: ModelOptions = {}): Promise<Estimate> {
    const { estimateType } = ENDPOINTS[await this.#kindOf(params.model, options)]
    return this.#http.post<Estimate>('/v1/estimates', { ...params, type: estimateType }, options)
  }

  /** The models on sale, with their options and prices. */
  async models(options: RequestOptions = {}): Promise<ModelCatalog> {
    const catalog = await this.#http.get<ModelCatalog>('/v1/models', options)
    this.#kinds.learn(catalog)
    return catalog
  }

  /** The account's balance. */
  credits(options: RequestOptions = {}): Promise<Credits> {
    return this.#http.get<Credits>('/v1/credits', options)
  }

  /** Uploads a file and returns the public URL to use as an input. */
  async upload(
    data: Blob | ArrayBuffer | Uint8Array,
    file: UploadParams,
    options: RequestOptions = {},
  ): Promise<string> {
    const target = await this.#http.post<Upload>('/v1/uploads', file, options)
    await this.#http.putFile(target.upload_url, data, file.content_type, options)
    return target.url
  }

  async #kindOf(model: string, options: ModelOptions): Promise<ModelKind> {
    if (options.kind) return options.kind
    if (!model) throw new LupaError('unknown_model', 'Pass a `model`.', { details: { field: 'model' } })
    if (!this.#kinds.has(model)) await this.models({ signal: options.signal })
    return this.#kinds.get(model)
  }
}
