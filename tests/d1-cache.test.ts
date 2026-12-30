// Run with node_modules/.bin/esbuild tests/d1-cache.test.ts --bundle --platform=node | node --experimental-sqlite
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { d1CacheEnabled, deleteD1ReleaseHtmlExcept } from '../src/lib/d1-cache'

test('release cleanup respects D1 limits, repository boundaries and transient failures', async t => {
  process.env.D1_CACHE_ACCOUNT_ID = 'test'
  process.env.D1_CACHE_API_TOKEN = 'test'
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  let failNext = false
  let parameterCount = 0
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    const { sql, params } = JSON.parse(String(options.body))
    parameterCount = params.length
    if (failNext) {
      failNext = false
      throw new Error('simulated cleanup failure')
    }
    db.prepare(sql).run(...params)
    return Response.json({ success: true, result: { success: true } })
  })

  const clean = (ids: string[]) => deleteD1ReleaseHtmlExcept('owner', 'repo', ids)
  await clean([])
  const insert = db.prepare("INSERT INTO release_html VALUES (?, 'owner', ?, ?, '', 0, 0, 0, 0, 0, 0)")
  const keep = Array.from({ length: 250 }, (_, i) => String(i))
  for (const id of keep) insert.run(id, 'repo', id)
  insert.run('stale', 'repo', 'stale')
  insert.run('neighbor', 'other', 'stale')
  const keys = () => db.prepare('SELECT cache_key FROM release_html').all().map(row => row.cache_key).sort()

  await clean([...keep, keep[0]])
  assert.equal(parameterCount, 3)
  assert.deepEqual(keys(), [...keep, 'neighbor'].sort())

  failNext = true
  await clean([])
  assert.ok(d1CacheEnabled())
  assert.equal(keys().length, 251)
  await clean([])
  assert.deepEqual(keys(), ['neighbor'])
})
