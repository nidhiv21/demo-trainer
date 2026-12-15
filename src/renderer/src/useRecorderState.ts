import { useEffect, useState } from 'react'
import type { RecorderState } from '@shared/api'

/** The recorder's current state, kept up to date by the main process. */
export function useRecorderState(): RecorderState {
  const [state, setState] = useState<RecorderState>({ kind: 'idle' })
  useEffect(() => {
    const unsubscribe = window.demoTrainer.onRecorderState(setState)
    void window.demoTrainer.getRecorderState().then(setState)
    return unsubscribe
  }, [])
  return state
}
