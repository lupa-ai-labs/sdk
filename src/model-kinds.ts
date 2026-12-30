import { LupaError } from './errors.js'
import type { ModelCatalog, ModelKind } from './types/index.js'

/** Which kind each model id is, and so which endpoint takes it. An id never changes kind. */
export class ModelKinds {
  /** Starts with the ids the API accepts but its catalog leaves out. */
  readonly #kinds = new Map<string, ModelKind>([['ideogram-4-5', 'image']])

  learn({ image_models = [], video_models = [], upscale_models = [] }: Partial<ModelCatalog>): void {
    for (const { id } of image_models) this.#kinds.set(id, 'image')
    for (const { id } of video_models) this.#kinds.set(id, 'video')
    for (const { id } of upscale_models) this.#kinds.set(id, 'upscale')
  }

  has(model: string): boolean {
    return this.#kinds.has(model)
  }

  get(model: string): ModelKind {
    const kind = this.#kinds.get(model)
    if (kind) return kind
    const known = [...this.#kinds.keys()].join(', ')
    throw new LupaError('unknown_model', `The model "${model}" is not on sale. Known models: ${known}.`, {
      details: { field: 'model' },
    })
  }
}
