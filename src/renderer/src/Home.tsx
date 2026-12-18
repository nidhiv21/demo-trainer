import { useEffect, useState } from 'react'
import type { FfmpegStatus, LoadedProject, ProjectFolderInfo } from '@shared/api'
import { formatClock } from '@shared/recording'
import { AiSettingsScreen } from './AiSettingsScreen'
import { StepEditor } from './Editor'
import { StepsSource } from './Steps'
import { useRecorderState } from './useRecorderState'
import { VoicePanel } from './VoicePanel'

type View =
  | { kind: 'home' }
  | { kind: 'source'; info: ProjectFolderInfo }
  | { kind: 'steps'; loaded: LoadedProject; startExport?: boolean }
  | { kind: 'settings'; back: View }

export function Home(): React.JSX.Element {
  const state = useRecorderState()
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus | null>(null)

  const checkFfmpeg = (): void => {
    setFfmpeg(null)
    void window.demoTrainer.checkFfmpeg().then(setFfmpeg)
  }
  useEffect(checkFfmpeg, [])

  const [view, setView] = useState<View>({ kind: 'home' })
  const [pickError, setPickError] = useState<string | null>(null)

  const pickProject = (mode: 'current' | 'choose'): void => {
    setPickError(null)
    void window.demoTrainer.pickProject(mode).then((result) => {
      if (result.kind === 'picked') setView({ kind: 'source', info: result.info })
      else if (result.kind === 'error') {
        setPickError(result.message)
        setView({ kind: 'home' })
      }
    })
  }
  const openProject = (): void => {
    setPickError(null)
    void window.demoTrainer.openProject().then(
      (result) => {
        if (result.kind === 'loaded') setView({ kind: 'steps', loaded: result.loaded })
        else if (result.kind === 'needs-steps') setView({ kind: 'source', info: result.info })
        else if (result.kind === 'error') {
          setPickError(result.message)
          setView({ kind: 'home' })
        }
      },
      () => setPickError('Demo Trainer did not answer. Restart Demo Trainer and try again.')
    )
  }
  // Export from the start screen: open the current project's steps, then export from the editor.
  const exportProject = (): void => {
    setPickError(null)
    void window.demoTrainer.pickProject('current').then(
      async (picked) => {
        if (picked.kind === 'cancelled') return
        if (picked.kind === 'error') {
          setPickError(picked.message)
          return
        }
        if (!picked.info.hasProject) {
          setView({ kind: 'source', info: picked.info })
          return
        }
        const result = await window.demoTrainer.loadSteps(picked.info.folder)
        if (result.kind === 'loaded') setView({ kind: 'steps', loaded: result.loaded, startExport: true })
        else if (result.kind === 'error') setPickError(result.message)
      },
      () => setPickError('Demo Trainer did not answer. Restart Demo Trainer and try again.')
    )
  }
  const goHome = (): void => setView({ kind: 'home' })
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  // Import Word/PPT: a new project from an existing guide, then straight to the editor.
  const importGuide = (): void => {
    setPickError(null)
    setImportError(null)
    setImporting(true)
    void window.demoTrainer.importGuide().then(
      (result) => {
        setImporting(false)
        if (result.kind === 'loaded') {
          const n = result.loaded.project.steps.length
          const intro = `Imported ${n} ${n === 1 ? 'step' : 'steps'} from ${result.loaded.project.imported_from ?? 'the file'}. The red box is hidden on every step: to show one, click "Move / resize highlight" and place it. Check the text, then click Save.`
          setView({ kind: 'steps', loaded: { ...result.loaded, warnings: [intro, ...result.notes, ...result.loaded.warnings] } })
        } else if (result.kind === 'error') setImportError(result.message)
      },
      () => {
        setImporting(false)
        setImportError('Demo Trainer did not answer. Restart Demo Trainer and try again.')
      }
    )
  }

  if (view.kind === 'source') {
    return (
      <StepsSource
        key={view.info.folder}
        info={view.info}
        onLoaded={(loaded) => setView({ kind: 'steps', loaded })}
        onChooseOther={() => pickProject('choose')}
        onOpenSettings={() => setView({ kind: 'settings', back: view })}
        onBack={goHome}
      />
    )
  }
  if (view.kind === 'settings') return <AiSettingsScreen onBack={() => setView(view.back)} />
  if (view.kind === 'steps') {
    return <StepEditor key={view.loaded.folder} loaded={view.loaded} onBack={goHome} startExport={view.startExport} />
  }

  const busy = state.kind === 'starting' || state.kind === 'recording' || state.kind === 'saving'
  const canRecord = ffmpeg?.ok === true && !busy

  return (
    <main className="home">
      <header className="home-header">
        <button className="small-button secondary settings-button" disabled={busy} onClick={() => setView({ kind: 'settings', back: { kind: 'home' } })}>
          ⚙ Settings
        </button>
        <h1>Demo Trainer</h1>
        <p className="subtitle">Record a software demo and turn it into training material.</p>
      </header>

      <FfmpegBanner status={ffmpeg} onRetry={checkFfmpeg} />

      {ffmpeg?.ok && <VoicePanel disabled={busy} />}

      <div className="big-buttons">
        <button className="big-button primary" disabled={!canRecord} onClick={() => void window.demoTrainer.startRecording()}>
          <span className="icon">●</span>
          <span className="label">Start recording</span>
          <span className="hint">Records your main screen and your clicks (and your voice, if &quot;Record my voice&quot; is on)</span>
        </button>
        <button className="big-button" disabled={busy} onClick={() => pickProject('current')}>
          <span className="icon">☰</span>
          <span className="label">Quick steps / Load steps</span>
          <span className="hint">Auto-write steps with AI, make Quick steps from the clicks, or load steps written by /process-demo</span>
        </button>
        <button className="big-button" disabled={busy} onClick={openProject}>
          <span className="icon">📂</span>
          <span className="label">Open project</span>
          <span className="hint">Open a saved demo folder to edit its steps (also one a colleague sent you)</span>
        </button>
        <button className="big-button" disabled={busy} onClick={exportProject}>
          <span className="icon">⇪</span>
          <span className="label">Export</span>
          <span className="hint">Make the training video, Word guide and PowerPoint slides</span>
        </button>
        <button className="big-button wide" disabled={busy || importing} onClick={importGuide}>
          <span className="icon">📄</span>
          <span className="label">{importing ? 'Importing…' : 'Import Word/PPT'}</span>
          <span className="hint">Turn an existing Word guide (.docx) or PowerPoint (.pptx) with screenshots into steps, then make a video from it</span>
        </button>
      </div>

      {pickError && (
        <div className="panel error">
          <strong>That folder can't be used</strong>
          <div className="message">{pickError}</div>
          <div className="panel-buttons">
            <button className="small-button" onClick={openProject}>
              Choose another folder
            </button>
            <button className="small-button secondary" onClick={() => setPickError(null)}>
              OK
            </button>
          </div>
        </div>
      )}

      {importError && (
        <div className="panel error">
          <strong>The file couldn't be imported</strong>
          <div className="message">{importError}</div>
          <div className="panel-buttons">
            <button className="small-button" onClick={importGuide}>
              Choose another file
            </button>
            <button className="small-button secondary" onClick={() => setImportError(null)}>
              OK
            </button>
          </div>
        </div>
      )}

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
            <div>{state.message ?? (state.total > 0 ? `Making screenshots: ${state.done} of ${state.total}` : 'Finishing the video file')}</div>
            {state.message ? <progress /> : <progress max={Math.max(1, state.total)} value={state.done} />}
          </div>
        )
      case 'finished':
        return (
          <div className="panel success">
            <strong>✔ Recording saved</strong>
            <div>
              {state.clickCount} {state.clickCount === 1 ? 'click' : 'clicks'} in {formatClock(state.duration)} of video
              {state.voiceRecorded ? ', with your voice.' : '.'}
            </div>
            {state.notes.map((n) => (
              <div key={n} className="message">
                ⚠ {n}
              </div>
            ))}
            <div className="path">{state.folder}</div>
            <div className="panel-buttons">
              <button className="small-button" onClick={() => pickProject('current')}>
                Next: make steps
              </button>
              <button className="small-button secondary" onClick={() => void window.demoTrainer.openLastProjectFolder()}>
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
