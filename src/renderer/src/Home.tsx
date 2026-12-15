import { useEffect, useState } from 'react'
import type { FfmpegStatus } from '@shared/api'
import { formatClock } from '@shared/recording'
import { useRecorderState } from './useRecorderState'

export function Home(): React.JSX.Element {
  const state = useRecorderState()
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus | null>(null)

  const checkFfmpeg = (): void => {
    setFfmpeg(null)
    void window.demoTrainer.checkFfmpeg().then(setFfmpeg)
  }
  useEffect(checkFfmpeg, [])

  const busy = state.kind === 'starting' || state.kind === 'recording' || state.kind === 'saving'
  const canRecord = ffmpeg?.ok === true && !busy

  return (
    <main className="home">
      <header>
        <h1>Demo Trainer</h1>
        <p className="subtitle">Record a software demo and turn it into training material.</p>
      </header>

      <FfmpegBanner status={ffmpeg} onRetry={checkFfmpeg} />

      <div className="big-buttons">
        <button className="big-button primary" disabled={!canRecord} onClick={() => void window.demoTrainer.startRecording()}>
          <span className="icon">●</span>
          <span className="label">Start recording</span>
          <span className="hint">Records your main screen and your clicks</span>
        </button>
        <button className="big-button" disabled title="Coming in Phase 2">
          <span className="icon">☰</span>
          <span className="label">Quick steps / Load steps</span>
          <span className="hint">Coming soon</span>
        </button>
        <button className="big-button" disabled title="Coming in Phase 3">
          <span className="icon">📂</span>
          <span className="label">Open project</span>
          <span className="hint">Coming soon</span>
        </button>
        <button className="big-button" disabled title="Coming in Phase 4">
          <span className="icon">⇪</span>
          <span className="label">Export</span>
          <span className="hint">Coming soon</span>
        </button>
      </div>

      <StatusPanel />
    </main>
  )

  function StatusPanel(): React.JSX.Element | null {
    switch (state.kind) {
      case 'idle':
        return null
      case 'starting':
        return <div className="panel">Starting the recording…</div>
      case 'recording':
        return <div className="panel">Recording. Press the Stop button at the top of your screen when you're done.</div>
      case 'saving':
        return (
          <div className="panel">
            <strong>Saving your recording…</strong>
            <div>{state.total > 0 ? `Making screenshots: ${state.done} of ${state.total}` : 'Finishing the video file'}</div>
            <progress max={Math.max(1, state.total)} value={state.done} />
          </div>
        )
      case 'finished':
        return (
          <div className="panel success">
            <strong>✔ Recording saved</strong>
            <div>
              {state.clickCount} {state.clickCount === 1 ? 'click' : 'clicks'} in {formatClock(state.duration)} of video.
            </div>
            <div className="path">{state.folder}</div>
            <div className="panel-buttons">
              <button className="small-button" onClick={() => void window.demoTrainer.openLastProjectFolder()}>
                Open the project folder
              </button>
              <button className="small-button secondary" onClick={() => void window.demoTrainer.resetRecorder()}>
                Done
              </button>
            </div>
          </div>
        )
      case 'error':
        return (
          <div className="panel error">
            <strong>Something went wrong</strong>
            <div className="message">{state.message}</div>
            <div className="panel-buttons">
              <button className="small-button secondary" onClick={() => void window.demoTrainer.resetRecorder()}>
                OK
              </button>
            </div>
          </div>
        )
    }
  }
}

function FfmpegBanner({ status, onRetry }: { status: FfmpegStatus | null; onRetry: () => void }): React.JSX.Element {
  if (!status) return <div className="banner checking">Checking for FFmpeg…</div>
  if (status.ok) {
    return (
      <div className="banner ok" title={status.path}>
        <span className="tick">✔</span> FFmpeg is ready ({status.source === 'bundled' ? 'built in' : 'installed on this PC'}, version{' '}
        {status.version})
      </div>
    )
  }
  return (
    <div className="banner problem">
      <span className="cross">✖</span>
      <span>{status.message}</span>
      <button className="small-button" onClick={onRetry}>
        Check again
      </button>
    </div>
  )
}
