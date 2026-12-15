import { useState } from 'react'
import type { LoadedProject, ProjectFolderInfo, StepsResult } from '@shared/api'

/** Choose how to get steps for a project: Quick steps or Load steps. */
export function StepsSource({
  info,
  onLoaded,
  onChooseOther,
  onBack
}: {
  info: ProjectFolderInfo
  onLoaded: (loaded: LoadedProject) => void
  onChooseOther: () => void
  onBack: () => void
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmReplace, setConfirmReplace] = useState<number | null>(null)

  const handle = (result: StepsResult): void => {
    setBusy(false)
    if (result.kind === 'loaded') onLoaded(result.loaded)
    else if (result.kind === 'confirm-replace') setConfirmReplace(result.stepCount)
    else setError(result.message)
  }
  const failed = (): void => {
    setBusy(false)
    setError('Demo Trainer did not answer. Restart Demo Trainer and try again.')
  }
  const quickSteps = (replace: boolean): void => {
    setBusy(true)
    setError(null)
    setConfirmReplace(null)
    void window.demoTrainer.makeQuickSteps(info.folder, replace).then(handle, failed)
  }
  const loadSteps = (): void => {
    setBusy(true)
    setError(null)
    setConfirmReplace(null)
    void window.demoTrainer.loadSteps(info.folder).then(handle, failed)
  }

  const canQuick = !busy && info.clickCount !== null && info.clickCount > 0
  const quickHint =
    info.clickCount === null
      ? 'No click log (events.json) in this folder'
      : info.clickCount === 0
        ? 'No clicks were recorded in this demo'
        : `One step per click (${info.clickCount} ${info.clickCount === 1 ? 'click' : 'clicks'}). You type the text.`

  return (
    <main className="home">
      <div className="screen-top">
        <button className="small-button secondary" onClick={onBack}>
          ← Back
        </button>
      </div>
      <h1>Make steps</h1>
      <p className="subtitle">Choose how to turn this demo into steps.</p>
      <div className="panel">
        <strong>Project folder</strong>
        <div className="path">{info.folder}</div>
        <div className="panel-buttons">
          <button className="small-button secondary" onClick={() => void window.demoTrainer.openFolder(info.folder)}>
            Open the folder
          </button>
          <button className="small-button secondary" onClick={onChooseOther}>
            Choose a different folder
          </button>
        </div>
      </div>

      <div className="big-buttons spaced">
        <button className="big-button" disabled={!canQuick} onClick={() => quickSteps(false)}>
          <span className="icon">⚡</span>
          <span className="label">Quick steps</span>
          <span className="hint">{quickHint}</span>
        </button>
        <button className="big-button" disabled={busy || !info.hasProject} onClick={loadSteps}>
          <span className="icon">☰</span>
          <span className="label">Load steps</span>
          <span className="hint">
            {info.hasProject
              ? 'Open the steps saved in this folder (for example by /process-demo)'
              : 'No steps saved yet. Run /process-demo on this folder first, then choose it again.'}
          </span>
        </button>
      </div>

      {busy && <div className="panel">Working…</div>}

      {confirmReplace !== null && (
        <div className="panel warning">
          <strong>This project already has {confirmReplace} {confirmReplace === 1 ? 'step' : 'steps'}</strong>
          <div>
            Quick steps replaces them with new, empty steps (one per click). Any text already written, for example by
            /process-demo, will be lost.
          </div>
          <div className="panel-buttons">
            <button className="small-button danger" onClick={() => quickSteps(true)}>
              Replace the steps
            </button>
            <button className="small-button secondary" onClick={loadSteps}>
              Keep them and load them
            </button>
            <button className="small-button secondary" onClick={() => setConfirmReplace(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="panel error">
          <strong>Something went wrong</strong>
          <div className="message">{error}</div>
          <div className="panel-buttons">
            <button className="small-button secondary" onClick={() => setError(null)}>
              OK
            </button>
          </div>
        </div>
      )}
    </main>
  )
}
