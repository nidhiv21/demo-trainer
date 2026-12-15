import { useEffect, useState } from 'react'
import { formatClock } from '@shared/recording'
import { useRecorderState } from './useRecorderState'

/** The small always-on-top bar shown while recording. */
export function Toolbar(): React.JSX.Element {
  const state = useRecorderState()
  const [now, setNow] = useState(Date.now())
  const [stopping, setStopping] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])

  const elapsed = state.kind === 'recording' ? (now - state.startedAtMs) / 1000 : 0

  return (
    <div className="toolbar">
      <span className="rec-dot" aria-hidden="true" />
      <span className="rec-time">{formatClock(elapsed)}</span>
      <button
        className="stop-button"
        disabled={stopping}
        onClick={() => {
          setStopping(true)
          void window.demoTrainer.stopRecording()
        }}
      >
        ■ Stop
      </button>
    </div>
  )
}
