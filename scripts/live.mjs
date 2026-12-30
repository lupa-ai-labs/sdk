// One real, paid image against the live API. Refuses to spend more than MAX_CREDITS.
import assert from 'node:assert/strict'
import { lupa } from '@lupa-ai/api'

const MAX_CREDITS = 10
const params = { model: 'gpt-image-2', prompt: 'A cat asleep on a blue blanket', resolution: '1k', aspect_ratio: '1:1' }

const catalog = await lupa.models()
console.log('models', catalog.image_models.length, catalog.video_models.length, catalog.upscale_models.length)
const before = await lupa.credits()
const estimate = await lupa.estimate(params)
console.log('balance', before.balance, 'estimate', estimate.total_token_cost)
assert.ok(estimate.total_token_cost <= MAX_CREDITS, `would cost ${estimate.total_token_cost} credits`)

const image = await lupa.generate(params, { timeout: 5 * 60_000 })
const file = await fetch(image.output.url)
assert.equal(file.status, 200)
console.log('image', image.status, file.headers.get('content-type'), image.output.url)
assert.equal((await lupa.requests.get(image.id)).status, 'completed')
console.log('charged', before.balance - (await lupa.credits()).balance)
