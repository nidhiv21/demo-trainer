import { useEffect, useRef, useState } from 'react'
import type { AiSettings, ExportFileName, ExportProgress, ExportResult, LoadedProject, SaveZipResult, TidyResult } from '@shared/api'
import {
  deleteStep,
  dragBox,
  fitBoxInFrame,
  moveStep,
  projectsDiffer,
  screenToImage,
  setStepBox,
  setStepBoxShown,
  setStepText,
  type BoxHandle,
  type TextField
} from '@shared/editor'
import { boxShown, isImported, TEXT_HINTS, type HighlightBox, type ProjectFile, type Step, type VoiceSource } from '@shared/project'
import { formatClock } from '@shared/recording'
import { withTimeLimit } from '@shared/timeLimit'

/** The step editor: edit text, reorder, delete, fix the highlight box, then Save. */
type ExportStage =
  | { kind: 'none' }
  | { kind: 'save-first' }
  | { kind: 'needs-text'; count: number }
  | { kind: 'working'; progress: ExportProgress }
  | { kind: 'finished'; result: ExportResult }

export function StepEditor({
  loaded,
  onBack,
  startExport = false
}: {
  loaded: LoadedProject
  onBack: () => void
  /** True when the user clicked Export on the start screen. */
  startExport?: boolean
}): React.JSX.Element {
  const { folder, assetBase, warnings } = loaded
  const [saved, setSaved] = useState<ProjectFile>(loaded.project)
  const [project, setProject] = useState<ProjectFile>(loaded.project)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [editingBox, setEditingBox] = useState<string | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)
  const [exportStage, setExportStage] = useState<ExportStage>({ kind: 'none' })
  const [openError, setOpenError] = useState<string | null>(null)
  const [zip, setZip] = useState<SaveZipResult | 'working' | null>(null)
  const saveZip = (): void => {
    setZip('working')
    void window.demoTrainer.saveExportsZip(folder).then(setZip, () =>
      setZip({ kind: 'error', message: 'Demo Trainer did not answer while saving the zip. Click Save as zip again.' })
    )
  }

  const imported = isImported(project)
  const missing = new Set(loaded.missingScreenshots)
  const unsaved = projectsDiffer(project, saved)
  const needText = project.steps.filter((s) => s.needs_text).length

  // Let the main window warn before closing with unsaved changes.
  useEffect(() => {
    window.demoTrainer.setUnsavedChanges(unsaved)
  }, [unsaved])
  useEffect(() => () => window.demoTrainer.setUnsavedChanges(false), [])

  const change = (next: ProjectFile): void => {
    setProject(next)
    setJustSaved(false)
  }

  const save = async (): Promise<boolean> => {
    setSaving(true)
    setError(null)
    try {
      const result = await window.demoTrainer.saveProject(folder, project)
      if (result.kind === 'saved') {
        setSaved(result.project)
        setProject(result.project)
        setJustSaved(true)
        return true
      }
      setError(result.message)
      return false
    } catch {
      setError('Demo Trainer did not answer while saving. Your changes are still on screen: click Save again. If it keeps happening, restart Demo Trainer.')
      return false
    } finally {
      setSaving(false)
    }
  }

  // Ctrl+S saves.
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault()
        void saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Export: always made from the saved project.json, so save first; then warn about empty text.
  const runExport = async (): Promise<void> => {
    setZip(null)
    setExportStage({ kind: 'working', progress: { stage: 'documents', fraction: 0 } })
    setOpenError(null)
    const stopListening = window.demoTrainer.onExportProgress((progress) =>
      setExportStage((s) => (s.kind === 'working' ? { kind: 'working', progress } : s))
    )
    try {
      setExportStage({ kind: 'finished', result: await window.demoTrainer.exportProject(folder) })
    } catch {
      setExportStage({
        kind: 'finished',
        result: { kind: 'error', message: 'Demo Trainer did not answer while exporting. Click Export again. If it keeps happening, restart Demo Trainer.' }
      })
    } finally {
      stopListening()
    }
  }
  const checkTextThenExport = (steps: Step[]): void => {
    const count = steps.filter((s) => s.needs_text).length
    if (count > 0) setExportStage({ kind: 'needs-text', count })
    else void runExport()
  }
  const startExporting = (): void => {
    if (unsaved) setExportStage({ kind: 'save-first' })
    else checkTextThenExport(project.steps)
  }
  const openExport = (what: ExportFileName | 'folder'): void => {
    setOpenError(null)
    void window.demoTrainer.openExport(folder, what).then((r) => {
      if (!r.ok) setOpenError(r.message)
    })
  }
  const startedFromHome = useRef(false)
  useEffect(() => {
    if (startExport && !startedFromHome.current) {
      startedFromHome.current = true
      checkTextThenExport(loaded.project.steps)
    }
    // Only once, when the editor opens from the start screen's Export button.
  }, [])

  const back = (): void => {
    if (unsaved) setConfirmLeave(true)
    else onBack()
  }

  const boxStep = editingBox ? project.steps.find((s) => s.id === editingBox) : undefined

  return (
    <main className="home wide editor">
      <div className="editor-bar">
        <button className="small-button secondary" onClick={back}>
          ← Back to start
        </button>
        <button className="small-button secondary" onClick={() => void window.demoTrainer.openFolder(folder)}>
          Open the folder
        </button>
        <span className="save-status">
          {saving ? 'Saving…' : unsaved ? <span className="unsaved">● Unsaved changes</span> : justSaved ? '✔ Saved' : 'No changes yet'}
        </span>
        <button className="small-button save-button" disabled={saving || !unsaved} onClick={() => void save()} title="Save (Ctrl+S)">
          💾 Save
        </button>
        <button
          className="small-button export-button"
          disabled={saving || exportStage.kind === 'working'}
          onClick={startExporting}
          title="Make the training video, Word guide and PowerPoint slides"
        >
          ⇪ Export
        </button>
      </div>

      <ExportPanel
        stage={exportStage}
        openError={openError}
        onSaveAndExport={() => {
          setExportStage({ kind: 'none' })
          void save().then((ok) => {
            if (ok) checkTextThenExport(project.steps)
          })
        }}
        onExportAnyway={() => void runExport()}
        onOpen={openExport}
        zip={zip}
        onSaveZip={saveZip}
        onClose={() => {
          setExportStage({ kind: 'none' })
          setOpenError(null)
          setZip(null)
        }}
      />

      {confirmLeave && (
        <div className="panel warning">
          <strong>You have unsaved changes</strong>
          <div>Save them before going back? If you don't, your changes since the last save will be lost.</div>
          <div className="panel-buttons">
            <button
              className="small-button"
              onClick={() => {
                setConfirmLeave(false)
                void save().then((ok) => ok && onBack())
              }}
            >
              Save and go back
            </button>
            <button className="small-button danger" onClick={onBack}>
              Go back without saving
            </button>
            <button className="small-button secondary" onClick={() => setConfirmLeave(false)}>
              Keep editing
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="panel error">
          <strong>The steps were not saved</strong>
          <div className="message">{error}</div>
          <div className="panel-buttons">
            <button className="small-button secondary" onClick={() => setError(null)}>
              OK
            </button>
          </div>
        </div>
      )}

      <label className="field project-title">
        <span className="field-label">Demo title</span>
        <input
          type="text"
          value={project.title}
          placeholder="Give this demo a title, e.g. How to save a file in Notepad"
          onChange={(e) => change({ ...project, title: e.target.value })}
        />
      </label>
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
      <p className="editor-help">
        Type in the boxes to change the text. Use ▲ ▼ or drag the ⠿ handle to change the order. Click a screenshot to move or resize the
        red highlight box. Click <strong>Save</strong> when you're done.
        {imported && ' The video is a slideshow: each picture is shown while the voice reads its text, in the order of the steps here.'}
      </p>

      {imported ? (
        <TidyPanel folder={folder} project={project} onTidied={(next) => change(next)} />
      ) : (
        <VoiceChoice
          value={project.voice_source}
          hasMyVoice={loaded.hasMyVoice}
          onChange={(voice_source) => change({ ...project, voice_source })}
        />
      )}

      {warnings.length > 0 && (
        <div className="panel warning">
          {warnings.map((w) => (
            <div key={w}>⚠ {w}</div>
          ))}
        </div>
      )}

      <ol className="step-list" onDragEnd={() => (setDragFrom(null), setDragOver(null))}>
        {project.steps.map((step, i) => {
          let dropClass = ''
          if (dragFrom !== null && dragOver === i && dragOver !== dragFrom) dropClass = dragFrom < i ? ' drop-after' : ' drop-before'
          return (
            <li
              key={step.id}
              className={`step-card editable${dragFrom === i ? ' dragging' : ''}${dropClass}`}
              onDragOver={(e) => {
                if (dragFrom === null) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dragOver !== i) setDragOver(i)
              }}
              onDrop={(e) => {
                if (dragFrom === null) return
                e.preventDefault()
                change(moveStep(project, dragFrom, i))
                setDragFrom(null)
                setDragOver(null)
              }}
            >
              <div className="step-side">
                <div className="step-number">{i + 1}</div>
                <button className="icon-button" title="Move this step up" disabled={i === 0} onClick={() => change(moveStep(project, i, i - 1))}>
                  ▲
                </button>
                <span
                  className="drag-handle"
                  title="Drag to change the order"
                  draggable
                  onDragStart={(e) => {
                    const card = e.currentTarget.closest('li')
                    if (card) e.dataTransfer.setDragImage(card, 30, 30)
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', step.id)
                    setDragFrom(i)
                  }}
                >
                  ⠿
                </span>
                <button
                  className="icon-button"
                  title="Move this step down"
                  disabled={i === project.steps.length - 1}
                  onClick={() => change(moveStep(project, i, i + 1))}
                >
                  ▼
                </button>
              </div>

              <div className="step-picture">
                <Thumbnail
                  url={missing.has(step.id) ? null : assetBase + step.screenshot}
                  box={boxShown(step) ? step.highlight_box : null}
                  onClick={missing.has(step.id) ? undefined : () => setEditingBox(step.id)}
                />
                {!missing.has(step.id) && (
                  <button className="small-button secondary thin" onClick={() => setEditingBox(step.id)}>
                    ✎ {boxShown(step) ? 'Move / resize highlight' : 'Place the red box'}
                  </button>
                )}
                {imported && (
                  <label className="box-toggle" title="Untick to leave the red box out of the video, guide and slides for this step">
                    <input type="checkbox" checked={boxShown(step)} onChange={(e) => change(setStepBoxShown(project, step.id, e.target.checked))} />
                    Show red box
                  </label>
                )}
              </div>

              <div className="step-text">
                <div className="step-head">
                  {!imported && (
                    <span className="step-time">
                      {formatClock(step.start_time)} – {formatClock(step.end_time)} in the video
                    </span>
                  )}
                  {step.needs_text && <span className="badge needs-text">Needs text</span>}
                </div>
                <TextInput step={step} field="title" label="Title" onChange={(f, v) => change(setStepText(project, step.id, f, v))} />
                <TextInput
                  step={step}
                  field="description"
                  label="Instruction"
                  multiline
                  onChange={(f, v) => change(setStepText(project, step.id, f, v))}
                />
                <TextInput
                  step={step}
                  field="narration_text"
                  label="Voice (what the narrator says)"
                  multiline
                  onChange={(f, v) => change(setStepText(project, step.id, f, v))}
                />
                <VoicePlayButton folder={folder} step={step} mine={project.voice_source === 'mine' && loaded.hasMyVoice} />
                <div className="step-actions">
                  {confirmDelete === step.id ? (
                    <>
                      <span>Delete step {i + 1}?</span>
                      <button
                        className="small-button danger thin"
                        onClick={() => {
                          change(deleteStep(project, step.id))
                          setConfirmDelete(null)
                        }}
                      >
                        Yes, delete it
                      </button>
                      <button className="small-button secondary thin" onClick={() => setConfirmDelete(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      className="small-button secondary thin delete"
                      disabled={project.steps.length <= 1}
                      title={project.steps.length <= 1 ? 'A demo needs at least one step' : 'Delete this step'}
                      onClick={() => setConfirmDelete(step.id)}
                    >
                      🗑 Delete step
                    </button>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ol>

      {boxStep && (
        <BoxEditor
          key={boxStep.id}
          url={assetBase + boxStep.screenshot}
          box={boxStep.highlight_box}
          title={`Step ${project.steps.indexOf(boxStep) + 1}: ${boxStep.title.trim() || 'highlight box'}`}
          onDone={(box) => {
            // Placing the box shows it (imported steps start with it hidden).
            change(setStepBoxShown(setStepBox(project, boxStep.id, box), boxStep.id, true))
            setEditingBox(null)
          }}
          onCancel={() => setEditingBox(null)}
        />
      )}
    </main>
  )
}

function ExportPanel({
  stage,
  openError,
  onSaveAndExport,
  onExportAnyway,
  onOpen,
  zip,
  onSaveZip,
  onClose
}: {
  stage: ExportStage
  openError: string | null
  onSaveAndExport: () => void
  onExportAnyway: () => void
  onOpen: (what: ExportFileName | 'folder') => void
  zip: SaveZipResult | 'working' | null
  onSaveZip: () => void
  onClose: () => void
}): React.JSX.Element | null {
  switch (stage.kind) {
    case 'none':
      return null
    case 'save-first':
      return (
        <div className="panel warning">
          <strong>Save your changes first</strong>
          <div>The video, Word guide and PowerPoint slides are made from the saved steps. Save your changes now and then export?</div>
          <div className="panel-buttons">
            <button className="small-button" onClick={onSaveAndExport}>
              Save and export
            </button>
            <button className="small-button secondary" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      )
    case 'needs-text':
      return (
        <div className="panel warning">
          <strong>
            {stage.count} {stage.count === 1 ? 'step still needs' : 'steps still need'} text
          </strong>
          <div>
            Steps with a yellow "Needs text" badge will appear in the video, guide and slides with that text missing (a step with no voice
            text is silent in the video). You can add the text first, or export anyway and export again later.
          </div>
          <div className="panel-buttons">
            <button className="small-button secondary" onClick={onClose}>
              Go back and add text
            </button>
            <button className="small-button" onClick={onExportAnyway}>
              Export anyway
            </button>
          </div>
        </div>
      )
    case 'working': {
      const { stage: part, fraction } = stage.progress
      // Rough share of the total time each part takes: the video is by far the longest.
      const overall = part === 'documents' ? fraction * 0.1 : part === 'voices' ? 0.1 + fraction * 0.1 : 0.2 + fraction * 0.8
      const label =
        part === 'documents'
          ? 'Making the Word guide and PowerPoint slides…'
          : part === 'voices'
            ? 'Preparing the voice and subtitles…'
            : `Making the training video… ${Math.round(fraction * 100)}%`
      return (
        <div className="panel">
          <strong>{label}</strong>
          <progress value={overall} max={1} />
          <div>The video can take a minute or two. Please keep Demo Trainer open until it is finished.</div>
        </div>
      )
    }
    case 'finished': {
      const r = stage.result
      if (r.kind === 'error') {
        return (
          <div className="panel error">
            <strong>The export didn't work</strong>
            <div className="message">{r.message}</div>
            <div className="panel-buttons">
              <button className="small-button secondary" onClick={onClose}>
                OK
              </button>
            </div>
          </div>
        )
      }
      const madeDocx = r.made.includes('guide.docx')
      const madePptx = r.made.includes('slides.pptx')
      const madeVideo = r.made.includes('training.mp4')
      const names = [madeVideo && 'training video', madeDocx && 'Word guide', madePptx && 'PowerPoint slides'].filter(Boolean) as string[]
      const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]
      return (
        <div className={`panel ${r.problems.length > 0 ? 'warning' : 'success'}`}>
          <strong>
            ✔ The {list} {names.length > 1 ? 'are' : 'is'} ready
          </strong>
          <div className="path">{r.exportsFolder}</div>
          {r.problems.map((p) => (
            <div key={p} className="message">
              ✖ {p}
            </div>
          ))}
          {r.warnings.map((w) => (
            <div key={w}>⚠ {w}</div>
          ))}
          {openError && <div className="message">✖ {openError}</div>}
          {zip === 'working' && <div>Making the zip… The video can take a moment.</div>}
          {zip !== null && zip !== 'working' && zip.kind === 'saved' && (
            <div>
              ✔ Zip saved: <span className="path">{zip.file}</span>{' '}
              <button className="link-button" onClick={() => void window.demoTrainer.showSavedZip()}>
                Show it in File Explorer
              </button>
            </div>
          )}
          {zip !== null && zip !== 'working' && zip.kind === 'error' && <div className="message">✖ {zip.message}</div>}
          <div className="panel-buttons wrap">
            {madeVideo && (
              <button className="small-button" onClick={() => onOpen('training.mp4')}>
                ▶ Play the training video
              </button>
            )}
            {madeDocx && (
              <button className="small-button" onClick={() => onOpen('guide.docx')}>
                Open the Word guide
              </button>
            )}
            {madePptx && (
              <button className="small-button" onClick={() => onOpen('slides.pptx')}>
                Open the PowerPoint slides
              </button>
            )}
            <button
              className="small-button"
              disabled={zip === 'working'}
              onClick={onSaveZip}
              title="Pack the training video, Word guide and PowerPoint slides into one zip file, ready to send"
            >
              🗜 Save as zip
            </button>
            <button className="small-button secondary" onClick={() => onOpen('folder')}>
              Open the exports folder
            </button>
            <button className="small-button secondary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      )
    }
  }
}

/** The longest Play waits for the Windows voice before showing a message. */
const VOICE_TIME_LIMIT_MS = 60000

// Only one voice plays at a time, across all steps.
let currentAudio: { audio: HTMLAudioElement; url: string; stop: () => void } | null = null

/** Plays the step's Windows voice. The voice is made again first if the text has changed. */
/** Which voice the training video uses. Saved in project.json as voice_source. */
function VoiceChoice({
  value,
  hasMyVoice,
  onChange
}: {
  value: VoiceSource
  hasMyVoice: boolean
  onChange: (value: VoiceSource) => void
}): React.JSX.Element {
  return (
    <fieldset className="voice-choice">
      <legend>Voice in the training video</legend>
      <label className={`voice-option${value === 'mine' ? ' chosen' : ''}${hasMyVoice ? '' : ' unavailable'}`}>
        <input type="radio" name="voice-source" checked={value === 'mine'} disabled={!hasMyVoice} onChange={() => onChange('mine')} />
        <span>
          <strong>🎙 Use my recorded voice</strong>
          <span className="muted-text">
            {hasMyVoice
              ? 'What you said while recording, in step with your clicks. The video is not paused.'
              : 'This demo was recorded without your voice. Turn on "Record my voice" on the start screen next time.'}
          </span>
        </span>
      </label>
      <label className={`voice-option${value === 'ai' ? ' chosen' : ''}`}>
        <input type="radio" name="voice-source" checked={value === 'ai'} onChange={() => onChange('ai')} />
        <span>
          <strong>🔊 Use AI voice (Windows)</strong>
          <span className="muted-text">The Windows voice reads each step's voice text. The video pauses before each click while it speaks.</span>
        </span>
      </label>
    </fieldset>
  )
}

function VoicePlayButton({ folder, step, mine }: { folder: string; step: Step; /** Play your recorded voice for this step instead. */ mine: boolean }): React.JSX.Element {
  const [state, setState] = useState<'idle' | 'making' | 'playing'>('idle')
  const [error, setError] = useState<string | null>(null)
  const empty = !mine && step.narration_text.trim() === ''
  const mounted = useRef(false)
  const ownAudio = useRef<typeof currentAudio>(null)
  /** Counts Play clicks, so an old, late answer is ignored. */
  const request = useRef(0)
  useEffect(() => {
    // Set here (not only in useRef) because in development React starts, stops and
    // restarts every part of the screen once, to catch mistakes.
    mounted.current = true
    return () => {
      mounted.current = false
      // Leaving the editor (or deleting the step) stops this step's voice.
      if (currentAudio && currentAudio === ownAudio.current) currentAudio.stop()
    }
  }, [])

  const stop = (): void => currentAudio?.stop()

  const play = async (): Promise<void> => {
    stop()
    setError(null)
    setState('making')
    const thisRequest = ++request.current
    const answer = await withTimeLimit(
      mine ? window.demoTrainer.playMyVoice(folder, step.start_time, step.end_time) : window.demoTrainer.playVoice(folder, step.id, step.narration_text),
      VOICE_TIME_LIMIT_MS
    )
    if (!mounted.current || thisRequest !== request.current) return
    const result =
      answer.kind === 'done'
        ? answer.value
        : {
            ok: false as const,
            message:
              answer.kind === 'timed-out'
                ? 'The Windows voice took too long and was stopped. Click "Play voice" to try again. If it keeps happening, restart Demo Trainer.'
                : 'Demo Trainer did not answer while making the voice. Click "Play voice" to try again. If it keeps happening, restart Demo Trainer.'
          }
    if (!result.ok) {
      setError(result.message)
      setState('idle')
      return
    }
    stop()
    const url = URL.createObjectURL(new Blob([result.wav as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }))
    const audio = new Audio(url)
    const entry = {
      audio,
      url,
      stop: () => {
        audio.pause()
        URL.revokeObjectURL(url)
        if (currentAudio === entry) currentAudio = null
        if (mounted.current) setState('idle')
      }
    }
    currentAudio = entry
    ownAudio.current = entry
    audio.onended = entry.stop
    setState('playing')
    audio.play().catch(() => {
      entry.stop()
      if (mounted.current) setError('The voice could not be played. Check that your speakers or headphones are connected and turned up.')
    })
  }

  return (
    <div className="voice-play">
      {state === 'playing' ? (
        <button className="small-button secondary thin" onClick={stop}>
          ■ Stop
        </button>
      ) : (
        <button
          className="small-button secondary thin"
          disabled={empty || state === 'making'}
          title={mine ? 'Hear what you said during this step' : empty ? 'Type the voice text first' : 'Hear the Windows voice read this text'}
          onClick={() => void play()}
        >
          {state === 'making' ? (mine ? 'Getting your voice…' : 'Making the voice…') : mine ? '▶ Play my voice' : '▶ Play voice'}
        </button>
      )}
      {error && <span className="voice-error">{error}</span>}
    </div>
  )
}

function TextInput({
  step,
  field,
  label,
  multiline,
  onChange
}: {
  step: Step
  field: TextField
  label: string
  multiline?: boolean
  onChange: (field: TextField, value: string) => void
}): React.JSX.Element {
  const value = step[field]
  const empty = value.trim() === ''
  return (
    <label className={`field${empty ? ' empty' : ''}`}>
      <span className="field-label">{label}</span>
      {multiline ? (
        <textarea rows={2} value={value} placeholder={TEXT_HINTS[field]} onChange={(e) => onChange(field, e.target.value)} />
      ) : (
        <input type="text" value={value} placeholder={TEXT_HINTS[field]} onChange={(e) => onChange(field, e.target.value)} />
      )}
    </label>
  )
}

/** A screenshot with its red box (`box` is null when the box is hidden). */
function Thumbnail({ url, box, onClick }: { url: string | null; box: HighlightBox | null; onClick?: () => void }): React.JSX.Element {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [broken, setBroken] = useState(false)
  if (!url || broken) return <div className="thumb missing">Screenshot missing</div>
  return (
    <div className={`thumb${onClick ? ' clickable' : ''}`} onClick={onClick} title={onClick ? 'Click to move or resize the highlight box' : undefined}>
      <img
        src={url}
        alt=""
        draggable={false}
        onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        onError={() => setBroken(true)}
      />
      {size && box && <div className="thumb-box" style={boxStyle(box, size)} />}
    </div>
  )
}

function boxStyle(box: HighlightBox, size: { w: number; h: number }): React.CSSProperties {
  return {
    left: `${(box.x / size.w) * 100}%`,
    top: `${(box.y / size.h) * 100}%`,
    width: `${(box.w / size.w) * 100}%`,
    height: `${(box.h / size.h) * 100}%`
  }
}

const HANDLES: Exclude<BoxHandle, 'move'>[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

/** A big view of one screenshot where the highlight box can be dragged and resized. */
function BoxEditor({
  url,
  box: initialBox,
  title,
  onDone,
  onCancel
}: {
  url: string
  box: HighlightBox
  title: string
  onDone: (box: HighlightBox) => void
  onCancel: () => void
}): React.JSX.Element {
  const imgRef = useRef<HTMLImageElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [box, setBox] = useState<HighlightBox>(initialBox)
  const drag = useRef<{ handle: BoxHandle; startX: number; startY: number; startBox: HighlightBox } | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const startDrag = (handle: BoxHandle) => (e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { handle, startX: e.clientX, startY: e.clientY, startBox: box }
  }
  const onMove = (e: React.PointerEvent<HTMLElement>): void => {
    const d = drag.current
    const img = imgRef.current
    if (!d || !img || !size) return
    const shown = img.getBoundingClientRect()
    const dx = screenToImage(e.clientX - d.startX, shown.width, size.w)
    const dy = screenToImage(e.clientY - d.startY, shown.height, size.h)
    setBox(dragBox(d.startBox, d.handle, dx, dy, { width: size.w, height: size.h }))
  }
  const endDrag = (): void => {
    drag.current = null
  }

  return (
    <div className="modal-backdrop">
      <div className="modal box-editor">
        <div className="modal-head">
          <strong>{title}</strong>
          <span className="muted-text">Drag the red box to move it. Drag its white squares to resize it.</span>
        </div>
        <div className="box-stage">
          <div className="box-image">
            <img
              ref={imgRef}
              src={url}
              alt=""
              draggable={false}
              onLoad={(e) => {
                const s = { w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }
                setSize(s)
                setBox((b) => fitBoxInFrame(b, { width: s.w, height: s.h }))
              }}
            />
            {size && (
              <div
                className="edit-box"
                style={boxStyle(box, size)}
                onPointerDown={startDrag('move')}
                onPointerMove={onMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                {HANDLES.map((h) => (
                  <span
                    key={h}
                    className={`handle handle-${h}`}
                    onPointerDown={startDrag(h)}
                    onPointerMove={onMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="modal-foot">
          <span className="muted-text">
            {box.w} × {box.h} pixels
          </span>
          <button className="small-button secondary" onClick={onCancel}>
            Cancel
          </button>
          <button className="small-button" disabled={!size} onClick={() => onDone(box)}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Imported guides: "Tidy the text with AI" (Gemini only). Asks before anything is sent,
 * every time. The new text appears as unsaved changes, so it can be checked first.
 */
function TidyPanel({ folder, project, onTidied }: { folder: string; project: ProjectFile; onTidied: (project: ProjectFile) => void }): React.JSX.Element {
  const [ai, setAi] = useState<AiSettings | null>(null)
  const [state, setState] = useState<'idle' | 'working' | Extract<TidyResult, { kind: 'needs-consent' }>>('idle')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    void window.demoTrainer.getAiSettings().then(setAi, () => setAi(null))
  }, [])
  const ready = ai?.provider === 'gemini' && ai.hasGeminiKey

  const run = (consent: boolean): void => {
    setMessage(null)
    setState(consent ? 'working' : 'idle')
    void window.demoTrainer.tidyText(folder, project, consent).then(
      (r) => {
        if (r.kind === 'needs-consent') setState(r)
        else {
          setState('idle')
          if (r.kind === 'tidied') {
            onTidied(r.project)
            setMessage({
              ok: true,
              text: `The text was rewritten by AI (${r.writtenBy}). Read each step and fix anything that isn't right, then click Save. To undo it, go back without saving.`
            })
          } else setMessage({ ok: false, text: r.message })
        }
      },
      () => {
        setState('idle')
        setMessage({ ok: false, text: 'Demo Trainer did not answer. Try again. If it keeps happening, restart Demo Trainer.' })
      }
    )
  }

  return (
    <div className="panel import-panel">
      <strong>
        Imported from {project.imported_from ?? 'a Word or PowerPoint file'}
      </strong>
      {ready ? (
        <>
          <div>The text below is copied from the file as it was. Google Gemini can rewrite it into clear titles, instructions and voice lines.</div>
          <div className="panel-buttons">
            <button className="small-button" disabled={state !== 'idle'} onClick={() => run(false)}>
              ✨ Tidy the text with AI
            </button>
          </div>
        </>
      ) : (
        <div className="muted-text">
          The text below is copied from the file as it was. To have AI tidy it, set up Google Gemini in Settings on the start screen. Or just edit
          it here.
        </div>
      )}
      {state === 'working' && (
        <div>
          <strong>Google Gemini is tidying the text…</strong> This usually takes under a minute. Please wait.
          <progress />
        </div>
      )}
      {typeof state === 'object' && (
        <div className="panel warning">
          <strong>Send these steps to Google?</strong>
          <div>Tidy the text with Google Gemini ({state.model}) sends these over the internet to Google:</div>
          <ul className="consent-list">
            <li>
              {state.screenshots} {state.screenshots === 1 ? 'screenshot' : 'screenshots'} (one per step)
            </li>
            <li>the text of every step and the demo title</li>
          </ul>
          <div>
            On the free tier, <strong>Google may use this to improve its products</strong>. Don&apos;t use it if the screens or text show private,
            customer or company-confidential data: edit the text yourself instead.
          </div>
          <div className="panel-buttons">
            <button className="small-button" onClick={() => run(true)}>
              I understand, send
            </button>
            <button className="small-button secondary" onClick={() => setState('idle')}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {message && <div className={message.ok ? '' : 'message'}>{message.ok ? '✔' : '✖'} {message.text}</div>}
    </div>
  )
}
