import type { Known } from './known.js'

export type ModelId = Known<
  | 'gpt-image-2-6-sunburst'
  | 'gpt-image-2-6-flare'
  | 'gpt-image-2-5-sunburst'
  | 'gpt-image-2-5-flare'
  | 'gpt-image-2'
  | 'magi-2'
  | 'seedance-2-5'
  | 'seedance-2'
  | 'precision'
>

type Resolution = Known<'1k' | '1.5k' | '2k' | '4k' | '6k' | '8k'>

/** Fields of `POST /v1/images/generations`. */
export interface ImageFields {
  prompt?: string
  /** Images and upscales only. A video's resolution is `quality`. */
  resolution?: Resolution
  aspect_ratio?: string
  /** Reference image URLs (public https). */
  image_input?: string[]
  /** Number of images, 1 to 4. Each is its own job, charged separately. */
  batch?: number
  /** Quality tier, for the image models that have one. */
  gpt_image_2_quality?: Known<'low' | 'medium' | 'high'>
  output_format?: Known<'png' | 'gif' | 'svg'>
  gif_size?: string
  gif_frame_count?: number
  gif_frame_duration_ms?: number
  preset?: string
  character?: string
}

/** Fields of `POST /v1/videos/generations`. */
export interface VideoFields {
  prompt?: string
  /** Length in whole seconds. */
  duration?: number
  /** Videos only: the output resolution. An image's resolution is `resolution`. */
  quality?: Known<'480p' | '720p' | '768p' | '1080p' | '4k'>
  aspect_ratio?: string
  /** Generate an audio track. */
  sound?: boolean
  first_frame_url?: string
  first_frame_job_id?: string
  last_frame_url?: string
  reference_image_urls?: string[]
  reference_video_urls?: string[]
  reference_audio_urls?: string[]
  kling_mode?: Known<'reference' | 'keyframe'>
  magi_mode?: Known<'references' | 'frames'>
  keyframe_image_urls?: string[]
  keep_original_sound?: boolean
  multi_shots?: boolean
  multi_prompt?: Array<{ prompt: string; duration: number }>
}

/** Fields of `POST /v1/images/upscales`. */
export interface UpscaleFields {
  /** Source image: a public https URL. */
  image_url?: string
  /** Source image: the id of an earlier Lupa image job. */
  source_job_id?: string
  /** Several sources in one request, up to 10. Each is its own job. */
  image_urls?: string[]
  source_job_ids?: string[]
  /** Target resolution. */
  resolution?: Resolution
  with_grain?: boolean
  /** For estimates without an image. */
  original_width?: number
  /** For estimates without an image. */
  original_height?: number
}

/**
 * One flat object for every model: `model` decides the endpoint. Fields are
 * sent to the API exactly as given, including ones this version doesn't know.
 */
export interface GenerateParams extends ImageFields, VideoFields, UpscaleFields {
  model: ModelId
  [field: string]: unknown
}

export interface UploadParams {
  filename: string
  content_type: Known<
    | 'image/jpeg'
    | 'image/png'
    | 'image/webp'
    | 'image/avif'
    | 'image/gif'
    | 'image/bmp'
    | 'image/tiff'
    | 'video/mp4'
    | 'video/quicktime'
    | 'audio/wav'
    | 'audio/mpeg'
  >
}
