import { describe, expectTypeOf, it } from 'vitest'

import type { GenerateParams, JobOutput, Lupa } from '../src/index.js'

/** Checked by `pnpm typecheck`; these never run a request. */
describe('types', () => {
  it('knows the documented fields and lets new ones through', () => {
    expectTypeOf({ model: 'seedance-2-5', duration: 5, quality: '720p', next_field: 1 }).toExtend<GenerateParams>()
    expectTypeOf({ model: 'seedance-2-5', duration: '5' }).not.toExtend<GenerateParams>()
    expectTypeOf({ prompt: 'no model' }).not.toExtend<GenerateParams>()
  })

  it('has an output only when the jobs are known to be complete', () => {
    type Generated = Awaited<ReturnType<Lupa['generate']>>
    type Submitted = Awaited<ReturnType<Lupa['submit']>>
    expectTypeOf<Generated['output']>().toEqualTypeOf<JobOutput>()
    expectTypeOf<Generated['jobs'][number]['output']>().toEqualTypeOf<JobOutput>()
    expectTypeOf<Submitted['output']>().toEqualTypeOf<JobOutput | null>()
  })
})
