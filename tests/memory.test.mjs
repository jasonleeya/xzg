import assert from 'node:assert/strict'
import test from 'node:test'
import { createMemorySampler } from '../src/debug/memory.ts'

test('memory sampler reads once per interval and exposes heap values in MiB', () => {
  let now = 0
  let reads = 0
  const sampler = createMemorySampler({
    interval: 1000,
    clock: () => now,
    source: () => {
      reads++
      return {
        usedJSHeapSize: 8 * 1024 * 1024,
        totalJSHeapSize: 12 * 1024 * 1024,
        jsHeapSizeLimit: 64 * 1024 * 1024,
      }
    },
  })

  assert.deepEqual(sampler.sample(), { available: true, used: 8, allocated: 12, limit: 64 })
  assert.equal(sampler.sample().used, 8)
  assert.equal(reads, 1)
  now = 999
  sampler.sample()
  assert.equal(reads, 1)
  now = 1000
  sampler.sample()
  assert.equal(reads, 2)
})

test('memory sampler reports unsupported sources without throwing', () => {
  const sampler = createMemorySampler({ clock: () => 0, source: () => undefined })
  assert.deepEqual(sampler.sample(), { available: false })
  const restricted = createMemorySampler({
    source: () => {
      throw Error('disabled')
    },
  })
  assert.deepEqual(restricted.sample(), { available: false })
})
