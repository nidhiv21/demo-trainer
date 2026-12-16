import { useEffect, useState } from 'react'
import type { MicLevel, MicListResult, SpeechStatus, VoiceSettings } from '@shared/api'

/**
 * Start screen: "Record my voice" switch, microphone list, level meter and
 * speech-to-text status. The meter only runs while this is on screen and not recording.
 */
export function VoicePanel({ disabled }: { disabled: boolean }): React.JSX.Element | null {
  const [settings, setSettings] = useState<VoiceSettings | null>(null)
  const [mics, setMics] = useState<MicListResult | null>(null)
  const [speech, setSpeech] = useState<SpeechStatus | null>(null)
  const [level, setLevel] = useState<MicLevel | null>(null)
  const [choosing, setChoosing] = useState(false)

  const save = (next: VoiceSettings): void => {
    setSettings(next)
    void window.demoTrainer.setVoiceSettings(next)
  }

  const loadMics = (current: VoiceSettings | null): void => {
    setMics(null)
    void window.demoTrainer.listMicrophones().then((result) => {
      setMics(result)
      // Pick the first microphone if none is chosen yet, or the chosen one is gone.
      if (result.ok && current && !result.microphones.some((m) => m.name === current.microphone)) {
        save({ ...current, microphone: result.microphones[0].name })
      }
    })
  }

  useEffect(() => {
    void window.demoTrainer.getVoiceSettings().then((s) => {
      setSettings(s)
      if (s.recordVoice) loadMics(s)
    })
    void window.demoTrainer.getSpeechStatus().then(setSpeech)
    return window.demoTrainer.onMicLevel(setLevel)
  }, [])

  // The level meter runs while "Record my voice" is on and a microphone is chosen.
  const meterOn = !!settings?.recordVoice && !!settings.microphone && mics?.ok === true && !disabled
  useEffect(() => {
    if (!meterOn || !settings?.microphone) return
    setLevel(null)
    window.demoTrainer.startMicMeter(settings.microphone)
    return () => window.demoTrainer.stopMicMeter()
  }, [meterOn, settings?.microphone])

  if (!settings) return null

  const toggle = (on: boolean): void => {
    const next = { ...settings, recordVoice: on }
    save(next)
    if (on && !mics) loadMics(next)
  }

  const chooseModel = (): void => {
    setChoosing(true)
    void window.demoTrainer.chooseSpeechModel().then((r) => {
      setChoosing(false)
      if (!('cancelled' in r)) setSpeech(r)
    })
  }

  return (
    <section className={`voice-panel${settings.recordVoice ? ' on' : ''}`}>
      <label className="switch-row">
        <input type="checkbox" checked={settings.recordVoice} disabled={disabled} onChange={(e) => toggle(e.target.checked)} />
        <span className="switch" aria-hidden />
        <span>
          <strong>🎙 Record my voice</strong>
          <span className="muted-text"> — talk while you record, and your own voice goes in the training video</span>
        </span>
      </label>

      {settings.recordVoice && (
        <div className="voice-details">
          {mics === null ? (
            <div className="muted-text">Looking for microphones…</div>
          ) : !mics.ok ? (
            <div className="voice-problem">
              <span>✖ {mics.message}</span>
              <button className="small-button secondary thin" onClick={() => loadMics(settings)}>
                Check again
              </button>
            </div>
          ) : (
            <>
              <label className="mic-row">
                <span className="field-label">Microphone</span>
                <select
                  value={settings.microphone ?? ''}
                  disabled={disabled}
                  onChange={(e) => save({ ...settings, microphone: e.target.value })}
                >
                  {mics.microphones.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <button className="small-button secondary thin" disabled={disabled} onClick={() => loadMics(settings)} title="Look for microphones again">
                  ↻
                </button>
              </label>
              <Meter level={level} running={meterOn} />
            </>
          )}
          <SpeechLine status={speech} choosing={choosing} onChoose={chooseModel} />
        </div>
      )}
    </section>
  )
}

function Meter({ level, running }: { level: MicLevel | null; running: boolean }): React.JSX.Element {
  if (!running) return <div className="muted-text">The level meter is paused while recording.</div>
  if (level?.kind === 'error' || level?.kind === 'silent') {
    return <div className="voice-problem">✖ {level.message}</div>
  }
  const fill = level?.kind === 'level' ? level.meter : 0
  return (
    <div className="meter-row">
      <div className="meter" title="Microphone level">
        <div className={`meter-fill${fill > 0.92 ? ' loud' : ''}`} style={{ width: `${Math.round(fill * 100)}%` }} />
      </div>
      <span className="muted-text">{level === null ? 'Starting the microphone…' : 'Say something: the green bar should move.'}</span>
    </div>
  )
}

function SpeechLine({ status, choosing, onChoose }: { status: SpeechStatus | null; choosing: boolean; onChoose: () => void }): React.JSX.Element | null {
  if (!status) return null
  if (status.ready) {
    return <div className="speech-line ok">✔ Speech-to-text is ready ({status.model}): the subtitles will match what you say. It works offline.</div>
  }
  return (
    <div className="speech-line">
      <span>ⓘ {status.message}</span>
      {status.canChoose && (
        <button className="small-button secondary thin" disabled={choosing} onClick={onChoose}>
          Choose speech model file
        </button>
      )}
    </div>
  )
}
