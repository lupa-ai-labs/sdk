import { Lupa } from './lupa.js'

export { LupaError, type LupaErrorCode } from './errors.js'
export { Lupa } from './lupa.js'
export type { Requests } from './requests.js'
export type * from './types/index.js'

/** The default client. Uses `LUPA_API_KEY` unless `lupa.config({ apiKey })` is called. */
export const lupa = new Lupa()
