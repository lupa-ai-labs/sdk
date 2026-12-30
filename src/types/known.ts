/** Suggests the known values and accepts any string: the API may add more. */
export type Known<T extends string> = T | (string & {})
