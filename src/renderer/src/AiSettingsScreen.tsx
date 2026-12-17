import { useEffect, useState } from 'react'
import type { AiSettings, AiSettingsChange } from '@shared/api'
import { DEFAULT_GEMINI_MODEL, type AiProvider } from '@shared/autoWrite'

/** Settings: whether "Auto-write steps" uses Google Gemini. None is the default. */
export function AiSettingsScreen({ onBack }: { onBack: () => void }): React.JSX.Element {
  const [settings, setSettings] = useState<AiSettings | null>(null)

  useEffect(() => {
    void window.demoTrainer.getAiSettings().then(setSettings)
  }, [])

  const change = (next: Partial<AiSettingsChange>): void => {
    if (!settings) return
    const merged: AiSettingsChange = { provider: settings.provider, geminiModel: settings.geminiModel, ...next }
    setSettings({ ...settings, ...merged })
    void window.demoTrainer.setAiSettings(merged).then(setSettings)
  }

  return (
    <main className="home">
      <div className="screen-top">
        <button className="small-button secondary" onClick={onBack}>
          ← Back
        </button>
      </div>
      <h1>Settings</h1>
      <p className="subtitle">
        Choose whether <strong>Auto-write steps</strong> uses AI. The AI writes the step titles, instructions and voice text for you.
        Everything else in Demo Trainer works without it.
      </p>

      {!settings ? (
        <div className="panel">Loading…</div>
      ) : (
        <>
          <fieldset className="ai-choice">
            <legend>AI provider</legend>
            <ProviderOption value="none" current={settings.provider} onChoose={(provider) => change({ provider })} title="None">
              Auto-write makes Quick steps, and you type the text yourself. Nothing is sent anywhere.
            </ProviderOption>
            <ProviderOption value="gemini" current={settings.provider} onChoose={(provider) => change({ provider })} title="Google Gemini (online)">
              Writes the steps for you. Needs only an internet connection and a free key (below). Nothing to install. Screenshots are sent to
              Google, and Demo Trainer asks you every time first.
            </ProviderOption>
          </fieldset>

          {settings.provider === 'gemini' && <GeminiSettings settings={settings} onChanged={setSettings} onModel={(geminiModel) => change({ geminiModel })} />}
        </>
      )}
    </main>
  )
}

function ProviderOption({
  value,
  current,
  onChoose,
  title,
  children
}: {
  value: AiProvider
  current: AiProvider
  onChoose: (p: AiProvider) => void
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <label className={`voice-option${current === value ? ' chosen' : ''}`}>
      <input type="radio" name="ai-provider" checked={current === value} onChange={() => onChoose(value)} />
      <span>
        <strong>{title}</strong>
        <span className="muted-text">{children}</span>
      </span>
    </label>
  )
}

function GeminiSettings({
  settings,
  onChanged,
  onModel
}: {
  settings: AiSettings
  onChanged: (s: AiSettings) => void
  onModel: (model: string) => void
}): React.JSX.Element {
  const [key, setKey] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [model, setModel] = useState(settings.geminiModel)
  const openStudio = (): void => void window.demoTrainer.openHelpPage('gemini-key')

  const saveKey = (): void => {
    setMessage(null)
    void window.demoTrainer.saveGeminiKey(key).then((r) => {
      if (r.ok) {
        setKey('')
        setMessage({ ok: true, text: 'Key saved. It is kept encrypted on this PC, for your Windows account only, and never in a project folder.' })
        void window.demoTrainer.getAiSettings().then(onChanged)
      } else setMessage({ ok: false, text: r.message })
    })
  }
  const removeKey = (): void => {
    setMessage(null)
    void window.demoTrainer.removeGeminiKey().then(onChanged)
  }

  return (
    <div className="panel">
      <strong>Your Gemini key</strong>
      {settings.hasGeminiKey ? (
        <div className="speech-line ok">✔ A key is saved on this PC. Auto-write is ready.</div>
      ) : (
        <div className="muted-text">
          No key saved yet. A key is a long code (it usually starts with AQ. or AIza) that lets Demo Trainer use Gemini. It&apos;s free. Get one in
          one of the two ways below, then paste it here.
        </div>
      )}
      {!settings.canSaveKey && (
        <div className="voice-problem">
          ✖ Windows can&apos;t protect a key on this PC, so a key can&apos;t be saved. Restart the PC and try again. Until then, use Quick steps.
        </div>
      )}
      <div className="key-row">
        <input
          type="password"
          value={key}
          placeholder={settings.hasGeminiKey ? 'Paste a new key to replace the saved one' : 'Paste the key here'}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setKey(e.target.value)}
        />
        <button className="small-button" disabled={!key.trim() || !settings.canSaveKey} onClick={saveKey}>
          Save key
        </button>
        {settings.hasGeminiKey && (
          <button className="small-button secondary" onClick={removeKey}>
            Remove key
          </button>
        )}
      </div>
      {message && <div className={message.ok ? 'speech-line ok' : 'voice-problem'}>{message.ok ? '✔' : '✖'} {message.text}</div>}

      <div className="help-box">
        <strong>Way 1: Get your own free key (about 2 minutes)</strong>
        <ol className="help-steps">
          <li>
            Click{' '}
            <button className="link-button" onClick={openStudio}>
              Open Google AI Studio
            </button>
            . It opens in your web browser.
          </li>
          <li>Sign in with a Google account. A personal Gmail account works best; some work accounts aren&apos;t allowed to use it.</li>
          <li>The first time, Google shows its terms. Read them and accept if you agree.</li>
          <li>
            Click <strong>Create API key</strong>. If it asks you to choose a project, choose <strong>Create API key in new project</strong>.
          </li>
          <li>Click the copy button next to the new key.</li>
          <li>Come back here, paste it in the box above and click Save key.</li>
        </ol>
        <div className="muted-text">
          It costs nothing. Don&apos;t click &quot;Set up billing&quot; or add a bank card. Without billing, the key stays on Google&apos;s free plan
          and you can never be charged.
        </div>
      </div>

      <div className="help-box">
        <strong>Way 2: Use a key someone shared with you</strong>
        <ol className="help-steps">
          <li>Ask the person who owns the key to send it to you privately, for example in a direct Teams chat.</li>
          <li>Copy the key from their message, paste it in the box above and click Save key.</li>
        </ol>
        <div className="muted-text">Good to know when a key is shared:</div>
        <ul className="help-steps">
          <li>Everyone using one key shares its free daily allowance. If Auto-write says the allowance is used up, wait until tomorrow, or get your own key (Way 1).</li>
          <li>What you send goes to the key owner&apos;s Google account.</li>
          <li>The owner can switch the key off at any time in Google AI Studio. It then stops working for everyone, and they can share a new one.</li>
          <li>
            <strong>Sharing your own key:</strong> open Google AI Studio, find the key under API keys, click copy, and send it in a private message
            only. Never put it in a project folder, a group email or a document. Demo Trainer never puts it in a project, so sending a project
            folder never shares it.
          </li>
        </ul>
      </div>

      <div className="panel warning">
        <strong>Privacy</strong>
        <div>
          Auto-write sends this demo&apos;s screenshots, the click list and (if you recorded your voice) what you said to Google. On the free
          plan, Google may use them to improve its products. Screenshots show your whole main screen, so close private windows and tabs before
          recording. Don&apos;t use Auto-write for screens that show private or customer data. Demo Trainer asks you every time before sending.
        </div>
      </div>

      <details className="advanced">
        <summary>Advanced: Gemini model</summary>
        <label className="key-row">
          <span className="field-label">Model</span>
          <input type="text" value={model} spellCheck={false} onChange={(e) => setModel(e.target.value)} onBlur={() => onModel(model.trim() || DEFAULT_GEMINI_MODEL)} />
          <button
            className="small-button secondary thin"
            onClick={() => {
              setModel(DEFAULT_GEMINI_MODEL)
              onModel(DEFAULT_GEMINI_MODEL)
            }}
          >
            Reset
          </button>
        </label>
        <div className="muted-text">
          Leave it as {DEFAULT_GEMINI_MODEL}. It always uses Google&apos;s current free &quot;Flash&quot; model. Only change it if Auto-write says the
          model isn&apos;t available.
        </div>
      </details>
    </div>
  )
}
