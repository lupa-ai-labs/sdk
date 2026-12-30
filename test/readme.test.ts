import { readFileSync } from 'node:fs'

import { expect, it } from 'vitest'

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

it('the README uses the name in package.json', () => {
  const { name } = JSON.parse(read('package.json')) as { name: string }
  const readme = read('README.md')
  const used = [...readme.matchAll(/from "([^"]+)"|require\("([^"]+)"\)|npm install (\S+)/g)].map(
    (m) => m[1] ?? m[2] ?? m[3]!,
  )
  const own = used.filter((specifier) => !specifier.startsWith('node:'))
  expect(own.length).toBeGreaterThan(0)
  expect(new Set(own)).toEqual(new Set([name]))
})
