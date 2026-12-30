import { abortedError } from './errors.js'

/** setTimeout fires at once above this. */
const MAX_TIMER_MS = 2 ** 31 - 1

/** Resolves after `ms`, or rejects as soon as the signal aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortedError(signal))
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortedError(signal))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

interface Deadline {
  /** `Infinity` for no limit. */
  ms: number
  signal: AbortSignal | undefined
  /** The error to throw when the time runs out. */
  onExpired: () => Error
}

/** Runs `task` with a signal that aborts when the time runs out or the caller's signal does. */
export async function withDeadline<T>(
  { ms, signal, onExpired }: Deadline,
  task: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  const onAbort = () => controller.abort(signal?.reason)
  if (signal?.aborted) onAbort()
  signal?.addEventListener('abort', onAbort, { once: true })

  let expired = false
  const onTimeout = () => {
    expired = true
    controller.abort()
  }
  const timer = Number.isFinite(ms) ? setTimeout(onTimeout, Math.min(ms, MAX_TIMER_MS)) : undefined

  try {
    return await task(controller.signal)
  } catch (error) {
    throw expired ? onExpired() : error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}
