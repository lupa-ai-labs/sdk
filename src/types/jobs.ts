import type { Known } from './known.js'

export type JobStatus = 'queued' | 'processing' | 'completed' | 'failed'

export interface JobOutput {
  url: string
  thumbnail_url: string | null
  content_type: string
  width: number | null
  height: number | null
}

export interface JobError {
  code: Known<'content_policy' | 'timeout' | 'input_error' | 'provider_error'>
  message: string
}

/** A job exactly as the API returns it. */
export interface Job {
  object: 'job'
  id: string
  type: Known<'image_generation' | 'image_upscale' | 'video_generation'>
  status: JobStatus
  model: string | null
  /** Credits charged (1 credit = $0.01). */
  token_cost: number | null
  progress: number | null
  output: JobOutput | null
  error: JobError | null
  created_at: string
  started_at: string | null
  completed_at: string | null
}

export type CompletedJob = Job & { status: 'completed'; output: JobOutput }

/** The first job's fields, plus every job of the request in `jobs`. */
export type Submission = Job & {
  jobs: Job[]
  /** Credits charged for the whole request. 0 when `replayed`. */
  total_token_cost: number
  /** The API answered with an earlier request that used the same idempotency key. */
  replayed: boolean
}

/** The first completed job's fields, plus every completed job in `jobs`. */
export type Generation = CompletedJob & { jobs: CompletedJob[] }
