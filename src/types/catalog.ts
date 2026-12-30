export type ModelKind = 'image' | 'video' | 'upscale'

export interface ImageModel {
  id: string
  default: boolean
  resolutions: string[]
  cost_per_image: Record<string, number>
  max_ref_images: number
  aspect_ratios: string[]
  quality_costs?: Record<string, Record<string, number>>
  quality_costs_with_images?: Record<string, Record<string, number>>
  output_formats?: {
    formats: string[]
    gif: {
      sizes: Record<string, { min_frames: number; max_frames: number }>
      frame_duration_ms: { min: number; max: number; step: number }
      defaults: { size: string; frame_count: number; frame_duration_ms: number }
    }
    svg_cost_per_image: number
  }
}

export interface VideoModel {
  id: string
  default: boolean
  durations: number[]
  qualities: string[]
  aspect_ratios: string[]
  cost_at_default_duration: Record<string, number>
  default_duration_seconds: number
  sound: boolean
  max_ref_images: number
}

export interface UpscaleModel {
  id: string
  token_cost: number | null
  cost_by_resolution?: Record<string, number>
  resolutions?: string[]
  scale_factors?: string[]
  priced_from_output_size: boolean
  note: string
}

export interface ModelCatalog {
  object: 'model_catalog'
  image_models: ImageModel[]
  video_models: VideoModel[]
  upscale_models: UpscaleModel[]
  presets: Array<{ slug: string; name: string; category: string }>
  aros_characters: Array<{ id: string; name: string; example: boolean }>
}

export interface Estimate {
  object: 'estimate'
  total_token_cost: number
  unit_cost: number
  units: number
  unit_label: string
  balance: number
  sufficient: boolean
  details: string | null
}

export interface Credits {
  object: 'credits'
  balance: number
  balance_usd: number
}

export interface Upload {
  object: 'upload'
  /** Where to PUT the bytes, within 5 minutes. */
  upload_url: string
  /** The file's public URL once uploaded. */
  url: string
  expires_at: string
}
