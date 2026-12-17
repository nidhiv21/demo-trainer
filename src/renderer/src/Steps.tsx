import { useEffect, useState } from 'react'
import type { AiSettings, AutoWriteResult, LoadedProject, ProjectFolderInfo, StepsResult } from '@shared/api'

type Action = 'quick' | 'auto'
type Consent = Extract<AutoWriteResult, { kind: 'needs-consent' }>

/** Choose how to get steps for a project: Auto-write, Quick steps or Load steps. */
export function StepsSource({
  info,
  onLoaded,
  onChooseOther,
  onOpenSettings,
  onBack
}: {
  info: ProjectFolderInfo
  onLoaded: (loaded: LoadedProject) => void
  onChooseOther: () => void
  onOpenSettings: () => void
  onBack: () => void
}): React.JSX.Element {
  const [busy, setBusy] = useState<null | 'working' | 'ai'>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmReplace, setConfirmReplace] = useState<{ action: Action; stepCount: number } | null>(null)
  const [consent, setConsent] = useState<Consent | null>(null)
  const [ai, setAi] = useState<AiSettings | null>(null)

  useEffect(() => {
    void window.demoTrainer.getAiSettings().then(setAi)
  }, [])

  const handle = (action: Action, result: StepsResult | AutoWriteResult): void => {
    setBusy(null)
    if (result.kind === 'loaded') {
      // Show how the steps were made at the top of the editor.
      const note =
        'fallback' in result && result.fallback
          ? result.fallback
          : 'writtenBy' in result && result.writtenBy
            ? `These steps were written by AI (${result.writtenBy}). Read each one and fix anything that isn't right before you export.`
            : null
      onLoaded(note ? { ...result.loaded, warnings: [note, ...result.loaded.warnings] } : result.loaded)
    } else if (result.kind === 'confirm-replace') setConfirmReplace({ action, stepCount: result.stepCount })
    else if (result.kind === 'needs-consent') setConsent(result)
    else setError(result.message)
  }
  const failed = (): void => {
    setBusy(null)
    setError('Demo Trainer did not answer. Restart Demo Trainer and try again.')
  }
  const start = (): void => {
    setError(null)
    setConfirmReplace(null)
    setConsent(null)
  }
  const quickSteps = (replace: boolean): void => {
    start()
    setBusy('working')
    void window.demoTrainer.makeQuickSteps(info.folder, replace).then((r) => handle('quick', r), failed)
  }
  const autoWrite = (replace: boolean, agreed: boolean): void => {
    start()
    setBusy(ai && ai.provider !== 'none' ? 'ai' : 'working')
    void window.demoTrainer.autoWrite(info.folder, replace, agreed).then((r) => handle('auto', r), failed)
  }
  const loadSteps = (): void => {
    start()
    setBusy('working')
    void window.demoTrainer.loadSteps(info.folder).then((r) => handle('quick', r), failed)
  }

  const hasClicks = info.clickCount !== null && info.clickCount > 0
  const canMake = !busy && !consent && hasClicks
  const quickHint =
    info.clickCount === null
      ? 'No click log (events.json) in this folder'
      : info.clickCount === 0
        ? 'No clicks were recorded in this demo'
        : `One step per click (${info.clickCount} ${info.clickCount === 1 ? 'click' : 'clicks'}). You type the text.`
  const aiName = ai?.provider === 'gemini' ? 'Google Gemini' : null
  const autoHint = !hasClicks
    ? quickHint
    : aiName
      ? `${aiName} writes the titles, instructions and voice text, and merges double-clicks.`
      : 'No AI is set up yet (see Settings), so this makes Quick steps.'

  return (
    <main className="home">
      <div className="screen-top">
        <button className="small-button secondary" onClick={onBack}>
          ← Back
        </button>
        <button className="small-button secondary settings-button" disabled={!!busy} onClick={onOpenSettings}>
          ⚙ Settings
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

      <div className="big-buttons three spaced">
        <button className="big-button primary" disabled={!canMake} onClick={() => autoWrite(false, false)}>
          <span className="icon">✨</span>
          <span className="label">Auto-write steps</span>
          <span className="hint">{autoHint}</span>
        </button>
        <button className="big-button" disabled={!canMake} onClick={() => quickSteps(false)}>
          <span className="icon">⚡</span>
          <span className="label">Quick steps</span>
          <span className="hint">{quickHint}</span>
        </button>
        <button className="big-button" disabled={!!busy || !!consent || !info.hasProject} onClick={loadSteps}>
          <span className="icon">☰</span>
          <span className="label">Load steps</span>
          <span className="hint">
            {info.hasProject
              ? 'Open the steps saved in this folder (for example by /process-demo)'
              : 'No steps saved yet. Make steps first, or run /process-demo on this folder.'}
          </span>
        </button>
      </div>

      {busy === 'working' && <div className="panel">Working…</div>}
      {busy === 'ai' && (
        <div className="panel">
          <strong>{aiName} is writing the steps…</strong>
          <div>This usually takes under a minute. Please wait.</div>
          <progress />
        </div>
      )}

      {consent && (
        <div className="panel warning">
          <strong>Send this demo to Google?</strong>
          <div>Auto-write with Google Gemini ({consent.model}) sends these over the internet to Google:</div>
          <ul className="consent-list">
            <li>
              {consent.screenshots} {consent.screenshots === 1 ? 'screenshot' : 'screenshots'} of your screen (one per click)
            </li>
            <li>the list of clicks (times and positions)</li>
            {consent.hasTranscript && <li>what you said while recording (the text from your recorded voice)</li>}
          </ul>
          <div>
            On the free tier, <strong>Google may use this to improve its products</strong>. Don&apos;t use it if the screens show private,
            customer or company-confidential data: use Quick steps and type the text yourself instead.
          </div>
          <div className="panel-buttons">
            <button className="small-button" onClick={() => autoWrite(true, true)}>
              I understand, send
            </button>
            <button className="small-button secondary" onClick={() => setConsent(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {confirmReplace !== null && (
        <div className="panel warning">
          <strong>
            This project already has {confirmReplace.stepCount} {confirmReplace.stepCount === 1 ? 'step' : 'steps'}
          </strong>
          <div>
            {confirmReplace.action === 'auto' ? 'Auto-write replaces them with new steps.' : 'Quick steps replaces them with new, empty steps (one per click).'}{' '}
            Any text already written, for example by you or by /process-demo, will be lost.
          </div>
          <div className="panel-buttons">
            <button className="small-button danger" onClick={() => (confirmReplace.action === 'auto' ? autoWrite(true, false) : quickSteps(true))}>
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
