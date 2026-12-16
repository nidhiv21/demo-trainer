import { describe, expect, it, vi } from 'vitest'
import { withTimeLimit } from './timeLimit'

describe('withTimeLimit', () => {
  it('gives the answer when it comes in time', async () => {
    await expect(withTimeLimit(Promise.resolve(5), 1000)).resolves.toEqual({ kind: 'done', value: 5 })
  })

  it('reports a failure instead of throwing', async () => {
    const r = await withTimeLimit(Promise.reject(new Error('boom')), 1000)
    expect(r.kind).toBe('failed')
  })

  it('gives up when the answer never comes', async () => {
    vi.useFakeTimers()
    const waiting = withTimeLimit(new Promise<number>(() => {}), 60000)
    vi.advanceTimersByTime(60000)
    await expect(waiting).resolves.toEqual({ kind: 'timed-out' })
    vi.useRealTimers()
  })
})
