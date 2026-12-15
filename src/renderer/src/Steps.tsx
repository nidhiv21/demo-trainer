import { useState } from 'react'
import type { LoadedProject, ProjectFolderInfo, StepsResult } from '@shared/api'
import { TEXT_HINTS, type HighlightBox, type Step } from '@shared/project'
import { formatClock } from '@shared/recording'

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

/** The list of steps in a project (read-only; editing comes in Phase 3). */
export function StepList({
  loaded,
  error,
  onDismissError,
  onReload,
  onBack
}: {
  loaded: LoadedProject
  error: string | null
  onDismissError: () => void
  onReload: () => void
  onBack: () => void
}): React.JSX.Element {
  const { project, folder, assetBase, warnings, missingScreenshots } = loaded
  const needText = project.steps.filter((s) => s.needs_text).length
  const missing = new Set(missingScreenshots)

  return (
    <main className="home wide">
      <div className="screen-top">
        <button className="small-button secondary" onClick={onBack}>
          ← Back to start
        </button>
        <button className="small-button secondary" onClick={onReload}>
          Reload steps
        </button>
        <button className="small-button secondary" onClick={() => void window.demoTrainer.openFolder(folder)}>
          Open the folder
        </button>
      </div>
      <h1>{project.title || 'Untitled demo'}</h1>
      <div className="path muted">{folder}</div>

      <div className="summary">
        <span>
          {project.steps.length} {project.steps.length === 1 ? 'step' : 'steps'}
        </span>
        {needText > 0 ? (
          <span className="badge needs-text">
            {needText} {needText === 1 ? 'step needs' : 'steps need'} text
          </span>
        ) : (
          <span className="badge all-good">✔ All steps have text</span>
        )}
      </div>

      {error && (
        <div className="panel error">
          <strong>The steps could not be reloaded</strong>
          <div className="message">{error}</div>
          <div className="panel-buttons">
            <button className="small-button secondary" onClick={onDismissError}>
              OK
            </button>
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="panel warning">
          {warnings.map((w) => (
            <div key={w}>⚠ {w}</div>
          ))}
        </div>
      )}

      <ol className="step-list">
        {project.steps.map((step, i) => (
          <StepCard key={step.id} step={step} number={i + 1} imageUrl={missing.has(step.id) ? null : assetBase + step.screenshot} />
        ))}
      </ol>
    </main>
  )
}

function StepCard({ step, number, imageUrl }: { step: Step; number: number; imageUrl: string | null }): React.JSX.Element {
  return (
    <li className="step-card">
      <div className="step-number">{number}</div>
      <Thumbnail url={imageUrl} box={step.highlight_box} />
      <div className="step-text">
        <div className="step-head">
          <Text className="step-title" value={step.title} hint={TEXT_HINTS.title} />
          {step.needs_text && <span className="badge needs-text">Needs text</span>}
        </div>
        <Text className="step-description" value={step.description} hint={TEXT_HINTS.description} />
        <div className="step-narration">
          <span className="field-label">Voice: </span>
          <Text value={step.narration_text} hint={TEXT_HINTS.narration_text} />
        </div>
        <div className="step-time">
          {formatClock(step.start_time)} – {formatClock(step.end_time)}
        </div>
      </div>
    </li>
  )
}

function Text({ value, hint, className }: { value: string; hint: string; className?: string }): React.JSX.Element {
  const empty = value.trim() === ''
  return <span className={`${className ?? ''}${empty ? ' hint-text' : ''}`}>{empty ? hint : value}</span>
}

function Thumbnail({ url, box }: { url: string | null; box: HighlightBox }): React.JSX.Element {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [broken, setBroken] = useState(false)
  if (!url || broken) return <div className="thumb missing">Screenshot missing</div>
  return (
    <div className="thumb">
      <img
        src={url}
        alt=""
        onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        onError={() => setBroken(true)}
      />
      {size && (
        <div
          className="thumb-box"
          style={{
            left: `${(box.x / size.w) * 100}%`,
            top: `${(box.y / size.h) * 100}%`,
            width: `${(box.w / size.w) * 100}%`,
            height: `${(box.h / size.h) * 100}%`
          }}
        />
      )}
    </div>
  )
}
