// Waiting with a time limit, so a screen never shows "working…" forever.
// Pure logic, no Node or Electron imports.

export type TimeLimited<T> = { kind: 'done'; value: T } | { kind: 'failed'; error: unknown } | { kind: 'timed-out' }

/** Waits for `promise`, but gives up after `ms` milliseconds. Never throws. */
export function withTimeLimit<T>(promise: Promise<T>, ms: number): Promise<TimeLimited<T>> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ kind: 'timed-out' }), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve({ kind: 'done', value })
      },
      (error: unknown) => {
        clearTimeout(timer)
        resolve({ kind: 'failed', error })
      }
    )
  })
}
