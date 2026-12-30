// Loads the built package by its own name, as a user would, from ESM and CJS.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { name } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const require = createRequire(import.meta.url)

for (const [format, sdk] of [
  ['esm', await import(name)],
  ['cjs', require(name)],
]) {
  assert.deepEqual(
    Object.keys(sdk)
      .filter((key) => !['default', 'module.exports'].includes(key))
      .sort(),
    ['Lupa', 'LupaError', 'lupa'],
  )
  const calls = []
  sdk.lupa.config({
    apiKey: 'lupa_sk_test',
    fetch: async (url) => {
      calls.push(new URL(url).pathname)
      return url.endsWith('/v1/models')
        ? Response.json({ image_models: [], video_models: [{ id: 'seedance-2-5' }], upscale_models: [] })
        : Response.json(
            {
              data: [{ id: 'v1', status: 'completed', output: { url: 'https://cdn.lupa.art/v1.mp4' } }],
              total_token_cost: 1,
            },
            { status: 202 },
          )
    },
  })
  const video = await sdk.lupa.generate({ model: 'seedance-2-5', prompt: 'A cat' })
  assert.equal(video.output.url, 'https://cdn.lupa.art/v1.mp4')
  assert.deepEqual(calls, ['/v1/models', '/v1/videos/generations'])
  console.log(`${name} ${format}: ok`)
}
