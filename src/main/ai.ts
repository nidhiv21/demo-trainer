// Auto-write's AI: Google Gemini (online), with a free key pasted in Settings
// (the user's own, or one a colleague shared). The key is kept encrypted for this Windows user
// (Electron safeStorage) in the app's data folder, never in a project folder,
// and is never written to the log.
//
// Gemini is the ONLY internet call the app makes, and only after the user has
// clicked "I understand, send" (see autoWrite.ts).
import { safeStorage } from 'electron'
import type { AiSettings, AiSettingsChange, SimpleResult } from '@shared/api'
import { cleanGeminiKey, DEFAULT_GEMINI_MODEL } from '@shared/autoWrite'
import { log } from './log'
import { readSettings, updateSettings } from './settings'

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
export const GEMINI_TIMEOUT_MS = 3 * 60 * 1000

/** One image for the AI: which click (or step) number it belongs to and the JPEG bytes as base64. */
export interface AiImage {
  click: number
  jpegBase64: string
}

/** A failure the user can do something about, already in plain words. */
export class AiProblem extends Error {}

export function aiSettingsForScreen(): AiSettings {
  const s = readSettings()
  return {
    provider: s.aiProvider,
    geminiModel: s.geminiModel,
    hasGeminiKey: s.geminiKeyEncrypted !== null,
    canSaveKey: safeStorage.isEncryptionAvailable()
  }
}

/** Model names like "gemini-flash-latest". "models/" in front is dropped. */
export function cleanModelName(name: unknown): string | null {
  if (typeof name !== 'string') return null
  const n = name.trim().replace(/^models\//, '')
  return /^[A-Za-z0-9._:\-/]{1,100}$/.test(n) && !n.includes('..') ? n : null
}

export function changeAiSettings(value: unknown): AiSettings {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof AiSettingsChange, unknown>>
  updateSettings({
    aiProvider: v.provider === 'gemini' ? 'gemini' : 'none',
    geminiModel: cleanModelName(v.geminiModel) ?? DEFAULT_GEMINI_MODEL
  })
  return aiSettingsForScreen()
}

export function saveGeminiKey(key: unknown): SimpleResult {
  const pasted = typeof key === 'string' ? key.trim() : ''
  if (!pasted) return { ok: false, message: 'The key box is empty. Paste your key from Google AI Studio, then click Save key.' }
  const k = cleanGeminiKey(pasted)
  if (!k) {
    return {
      ok: false,
      message:
        "That doesn't look like a Gemini API key. A key is one long code of letters and numbers, usually starting with AQ. or AIza. Copy the whole key again from Google AI Studio (or from the message it was shared in) and paste it here."
    }
  }
  if (!safeStorage.isEncryptionAvailable()) {
    return { ok: false, message: "Windows can't protect the key on this PC, so it wasn't saved. Restart the PC and try again. Until then, use Quick steps and type the text yourself." }
  }
  try {
    updateSettings({ geminiKeyEncrypted: safeStorage.encryptString(k).toString('base64') })
  } catch (err) {
    log('The Gemini key could not be encrypted', err instanceof Error ? err.message : 'unknown error')
    return { ok: false, message: "The key couldn't be saved. Restart Demo Trainer and try again." }
  }
  log('A Gemini key was saved (encrypted)')
  return { ok: true }
}

export function removeGeminiKey(): AiSettings {
  updateSettings({ geminiKeyEncrypted: null })
  log('The Gemini key was removed')
  return aiSettingsForScreen()
}

function readGeminiKey(): string {
  const stored = readSettings().geminiKeyEncrypted
  if (!stored) throw new AiProblem('no Gemini key is saved. Open Settings and paste your key')
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch {
    throw new AiProblem('the saved Gemini key could not be read on this PC. Open Settings and paste your key again')
  }
}

/** fetch with a time limit. Throws AiProblem with `timeoutMessage` when it runs out. */
async function fetchWithLimit(url: string, init: RequestInit, ms: number, timeoutMessage: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (err) {
    if (controller.signal.aborted) throw new AiProblem(timeoutMessage)
    throw err
  } finally {
    clearTimeout(timer)
  }
}

// ---------- Gemini ----------

/** `label` names each image in the request: "Click 3:" for Auto-write, "Step 3:" for Tidy. */
export async function askGemini(model: string, prompt: string, images: AiImage[], label = 'Click'): Promise<string> {
  const key = readGeminiKey()
  const parts: unknown[] = [{ text: prompt }]
  for (const img of images) {
    parts.push({ text: `${label} ${img.click}:` })
    parts.push({ inline_data: { mime_type: 'image/jpeg', data: img.jpegBase64 } })
  }
  let res: Response
  try {
    res = await fetchWithLimit(
      `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
        })
      },
      GEMINI_TIMEOUT_MS,
      'Gemini took too long to answer. Try again in a few minutes'
    )
  } catch (err) {
    if (err instanceof AiProblem) throw err
    log('Gemini could not be reached', err instanceof Error ? err.message : String(err))
    throw new AiProblem("Gemini couldn't be reached. Check that this PC is connected to the internet")
  }

  const body = (await res.json().catch(() => null)) as GeminiReply | null
  if (!res.ok) {
    const status = body?.error?.status ?? ''
    const message = body?.error?.message ?? ''
    log(`Gemini answered ${res.status} ${status}`, message)
    if (res.status === 400 && /api key/i.test(message)) throw new AiProblem('Google says the Gemini key is not valid. Open Settings and paste your key again')
    if (res.status === 401 || res.status === 403) throw new AiProblem('Google refused the Gemini key. Open Settings and check your key, or make a new one in Google AI Studio')
    if (res.status === 404) throw new AiProblem(`the Gemini model "${model}" isn't available. Open Settings and set the model back to ${DEFAULT_GEMINI_MODEL}`)
    if (res.status === 429) throw new AiProblem("your free Gemini allowance is used up for now. Wait a while (or until tomorrow) and try again")
    if (res.status >= 500) throw new AiProblem('Gemini is having problems right now. Try again later')
    throw new AiProblem(`Gemini refused the request (error ${res.status})`)
  }
  if (body?.promptFeedback?.blockReason) {
    log('Gemini blocked the request', body.promptFeedback.blockReason)
    throw new AiProblem('Gemini refused to answer for these screenshots')
  }
  const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('')
  if (!text.trim()) throw new AiProblem('Gemini gave an empty answer')
  return text
}

interface GeminiReply {
  candidates?: { content?: { parts?: { text?: string }[] } }[]
  promptFeedback?: { blockReason?: string }
  error?: { status?: string; message?: string }
}
