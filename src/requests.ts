import { addContext, LupaError } from './errors.js'
import type { HttpClient } from './http.js'
import { sleep, withDeadline } from './timing.js'
import type { CompletedJob, Generation, Job, RequestOptions, Submission, WaitOptions } from './types/index.js'

const DEFAULT_TIMEOUT_MS = 20 * 60_000
const DEFAULT_POLL_INTERVAL_MS = 3_000
/** The API asks for no faster than this. */
const MIN_POLL_INTERVAL_MS = 2_000

export class Requests {
  readonly #http: HttpClient

  constructor(http: HttpClient) {
    this.#http = http
  }

  /** One job as it is now. Doesn't wait, and doesn't throw when the job failed. */
  get(id: string, options: RequestOptions = {}): Promise<Job> {
    return this.#http.get<Job>(`/v1/jobs/${encodeURIComponent(id)}`, options)
  }

  /** Waits for a submission, or for jobs by id. Throws a `LupaError` if any job fails. */
  async wait(request: string | string[] | Submission, options: WaitOptions = {}): Promise<Generation> {
    const { timeout = DEFAULT_TIMEOUT_MS, pollInterval = DEFAULT_POLL_INTERVAL_MS, signal } = options
    const interval = Math.max(MIN_POLL_INTERVAL_MS, pollInterval)
    const jobs = trackedJobs(request)
    const ids = [...jobs.keys()]
    if (ids.length === 0) throw new LupaError('validation_error', 'Pass at least one job id.')

    const timedOut = () =>
      new LupaError('timeout', `Not finished within ${timeout} ms. These may still complete: ${ids.join(', ')}.`, {
        details: { job_ids: ids },
      })
    try {
      await withDeadline({ ms: timeout, signal, onExpired: timedOut }, (deadline) =>
        this.#pollUntilDone(jobs, interval, deadline),
      )
    } catch (error) {
      throw addContext(error, { jobs: [...jobs.values()].filter((job) => job !== undefined) })
    }
    return toGeneration([...jobs.values()] as Job[])
  }

  /** Fills `jobs` in place, so a wait that stops halfway still knows what it saw. */
  async #pollUntilDone(jobs: TrackedJobs, interval: number, signal: AbortSignal): Promise<void> {
    // Jobs just submitted need time; ids from earlier may be done already.
    let delay = [...jobs.values()].some(Boolean) ? interval : 0
    for (let ids = pendingIds(jobs); ids.length > 0; ids = pendingIds(jobs)) {
      await sleep(delay, signal)
      const latest = await this.#read(ids, signal)
      ids.forEach((id, index) => {
        jobs.set(id, latest[index])
      })
      delay = interval
    }
  }

  /** The jobs with these ids, in the same order. */
  async #read(ids: string[], signal: AbortSignal): Promise<Job[]> {
    const [first] = ids
    if (first !== undefined && ids.length === 1) return [await this.get(first, { signal })]

    const query = ids.map(encodeURIComponent).join(',')
    const { data } = await this.#http.get<{ data: Job[] }>(`/v1/jobs?ids=${query}`, { signal })
    const found = new Map(data.map((job) => [job.id.toLowerCase(), job]))
    return ids.map((id) => {
      const job = found.get(id.toLowerCase())
      // The API leaves unknown ids out; waiting for one would never end.
      if (!job) throw new LupaError('not_found', `No such job in this account: ${id}`, { details: { job_id: id } })
      return job
    })
  }
}

/** Each job id with the job as last seen, or undefined before its first read. */
type TrackedJobs = Map<string, Job | undefined>

function trackedJobs(request: string | string[] | Submission): TrackedJobs {
  if (typeof request === 'string') return new Map([[request, undefined]])
  if (Array.isArray(request)) return new Map(request.map((id) => [id, undefined]))
  return new Map(request.jobs.map((job) => [job.id, job]))
}

function pendingIds(jobs: TrackedJobs): string[] {
  return [...jobs].filter(([, job]) => job?.status !== 'completed' && job?.status !== 'failed').map(([id]) => id)
}

function toGeneration(jobs: Job[]): Generation {
  const failed = jobs.find((job) => job.status === 'failed')
  if (failed) {
    throw new LupaError('job_failed', failed.error?.message ?? 'The generation failed.', {
      details: { job_id: failed.id, code: failed.error?.code ?? null },
      jobs,
    })
  }
  const completed = jobs.filter(isCompleted)
  const [first] = completed
  if (!first || completed.length < jobs.length) {
    throw new LupaError('invalid_response', 'A job completed without an output.', { jobs })
  }
  return { ...first, jobs: completed }
}

function isCompleted(job: Job): job is CompletedJob {
  return job.status === 'completed' && job.output !== null
}
