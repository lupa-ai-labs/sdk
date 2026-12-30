# Lupa API for TypeScript

Generate images and videos and upscale images with the [Lupa API](https://api.lupa.art). No dependencies. Node 20 or newer, ESM and CommonJS.

[Console](https://api.lupa.art) · [Documentation](https://lupa.art/docs)

```sh
npm install @lupa-ai/api
```

Create an API key at https://api.lupa.art/api-keys and set it as `LUPA_API_KEY`.

> Keep the key on your server. It spends your credits, so never put it in code that runs in a browser or a mobile app.

## Generate

`generate` submits the request, waits for the result and returns it.

```ts
import { lupa } from "@lupa-ai/api";

const video = await lupa.generate({
  model: "seedance-2-5",
  prompt: "A cat asleep on a blue blanket",
  duration: 5,
  quality: "720p",
});
console.log(video.output.url);

const image = await lupa.generate({
  model: "gpt-image-2-6-sunburst",
  prompt: "A cat asleep on a blue blanket",
  resolution: "2k",
  aspect_ratio: "3:2",
});

const upscaled = await lupa.generate({
  model: "precision",
  source_job_id: image.id, // or image_url: "https://..."
  resolution: "4k",
});
```

The model decides the endpoint. The first call reads `GET /v1/models` to find it, and the answer is kept.

Fields go to the API exactly as you write them, so use the API's names:

| | Images | Videos | Upscales |
| --- | --- | --- | --- |
| Output resolution | `resolution` | `quality` | `resolution` |
| Quality tier | `gpt_image_2_quality` | none | none |
| Input media | `image_input` | `first_frame_url`, `last_frame_url`, `reference_image_urls`, ... | `image_url`, `image_urls`, `source_job_id` |
| Several outputs | `batch` | none | `image_urls`, `source_job_ids` |

The API ignores a field that the endpoint doesn't have. For example, `resolution` on a video does nothing, and the video comes out at the default `quality`.

## Several outputs

Each output is its own job. The result has the fields of the first one, and all of them in `jobs`.

```ts
const images = await lupa.generate({ model: "gpt-image-2-6-sunburst", prompt: "A cat", batch: 3 });
for (const job of images.jobs) console.log(job.output.url);
```

## Submit now, read later

```ts
const request = await lupa.submit({ model: "seedance-2-5", prompt: "A cat" });

const job = await lupa.requests.get(request.id);   // as it is now: check job.status
const video = await lupa.requests.wait(request.id); // waits, like generate
```

With several outputs, pass the whole `request` to `wait`, or its ids.

## Errors

Every failure is a `LupaError`. A failed job makes `generate` and `wait` throw, and its credits return to your balance.

```ts
import { lupa, LupaError } from "@lupa-ai/api";

try {
  await lupa.generate({ model: "seedance-2-5", prompt: "A cat" });
} catch (err) {
  if (!(err instanceof LupaError)) throw err;
  if (err.code === "insufficient_balance") console.log("Add credits", err.details);
  else console.log(err.status, err.code, err.message, err.requestId);
}
```

- `code`: the API's error `name`, or one from the SDK: `job_failed`, `timeout`, `aborted`, `connection_error`, `invalid_response`, `unknown_model`, `missing_api_key`, `http_error`.
- `jobs`: the jobs already submitted. After a `timeout` or `aborted` they keep running and stay charged: read them with `lupa.requests.wait(err.jobs.map((job) => job.id))`.
- `retryAfterMs`: how long the API asked to wait, if it did.
- `idempotencyKey`: the key of a submit that failed. Pass it again with the same request to retry without a second charge.

The SDK retries a 429, a 5xx and a network failure 3 times. All retries of a submit share one `Idempotency-Key`, so it is charged once.

## Options

```ts
await lupa.generate(params, {
  signal: controller.signal,    // stops waiting; doesn't cancel the job
  timeout: 10 * 60_000,         // wait for the jobs, default 20 minutes
  pollInterval: 5_000,          // default 3000, minimum 2000
  idempotencyKey: "order-1234", // default: a new UUID per call
  kind: "video",                // skips the endpoint lookup
});

lupa.config({ apiKey: "lupa_sk_...", baseUrl: "https://api.lupa.art", maxRetries: 3, requestTimeout: 60_000 });
```

For more than one key, create clients:

```ts
import { Lupa } from "@lupa-ai/api";

const acme = new Lupa({ apiKey: process.env.ACME_LUPA_API_KEY });
```

## Files, prices and balance

```ts
import { readFile } from "node:fs/promises";

const url = await lupa.upload(await readFile("room.png"), { filename: "room.png", content_type: "image/png" });
const { total_token_cost, sufficient } = await lupa.estimate({ model: "precision", image_url: url, resolution: "4k" });
const { balance } = await lupa.credits(); // 1 credit = $0.01
const catalog = await lupa.models();
```

## License

MIT
