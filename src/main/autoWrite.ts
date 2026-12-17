// Auto-write steps: the AI turns the clicks into written steps, like /process-demo.
// If no AI is set up, or the AI fails, Quick steps are made instead with a plain message.
import { nativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AutoWriteResult } from '@shared/api'
import { aiImageSize, assembleProject, buildAutoWritePrompt, drawClickRing, parseAiAnswer } from '@shared/autoWrite'
import { checkEventsFile, PROJECT_FILE, validateProject } from '@shared/project'
import type { EventsFile } from '@shared/recording'
import { checkTranscript, TRANSCRIPT_FILE, type TranscriptSegment } from '@shared/transcript'
import { AiProblem, askGemini, type AiImage } from './ai'
import { log } from './log'
import { describeLoaded, ensureFolderIsKnown, EVENTS_FILE, makeQuickSteps, readJson, writeProject } from './project'
import { readSettings } from './settings'

export async function autoWrite(folder: string, replace: boolean, consent: boolean): Promise<AutoWriteResult> {
  if (!ensureFolderIsKnown(folder)) return { kind: 'error', message: 'Choose the project folder again, then click Auto-write steps.' }

  // Same checks and questions as Quick steps, so the two buttons behave alike.
  if (existsSync(join(folder, PROJECT_FILE)) && !replace) {
    const parsed = readJson(join(folder, PROJECT_FILE))
    const steps = parsed.ok && typeof parsed.value === 'object' && parsed.value !== null ? (parsed.value as { steps?: unknown }).steps : null
    return { kind: 'confirm-replace', stepCount: Array.isArray(steps) ? steps.length : 0 }
  }
  const parsedEvents = existsSync(join(folder, EVENTS_FILE)) ? readJson(join(folder, EVENTS_FILE)) : null
  const events = parsedEvents?.ok ? checkEventsFile(parsedEvents.value) : null
  if (!events || events.clicks.length === 0) return quickStepsInstead(folder, null)

  const settings = readSettings()
  if (settings.aiProvider !== 'gemini') {
    return quickStepsInstead(folder, 'no AI is set up yet. To use it, open Settings on the start screen, choose Google Gemini and paste a key')
  }
  const transcript = readTranscript(folder)

  if (!settings.geminiKeyEncrypted) {
    return quickStepsInstead(folder, 'no Gemini key is saved. Open Settings on the start screen and paste a free key from Google AI Studio')
  }
  // Gemini sends screenshots to Google: never without the user's clear yes, every time.
  if (!consent) {
    return { kind: 'needs-consent', screenshots: events.clicks.length, hasTranscript: transcript !== null, model: settings.geminiModel }
  }

  const providerName = `Google Gemini (${settings.geminiModel})`
  try {
    const images = prepareImages(folder, events)
    if (images.length === 0) throw new AiProblem("the screenshots in this folder couldn't be read. Check that the whole project folder was copied")
    const prompt = buildAutoWritePrompt(events, transcript)
    log(`Auto-write: asking ${providerName} about ${events.clicks.length} clicks (${images.length} screenshots)`)

    const reply = await askGemini(settings.geminiModel, prompt, images)

    const parsed = parseAiAnswer(reply)
    if (!parsed.ok) {
      log(`Auto-write: the AI's answer could not be used (${parsed.problem})`, reply.slice(0, 4000))
      throw new AiProblem("the AI's answer wasn't in the right format. Try again; if it keeps happening, try another model")
    }
    const built = assembleProject(events, parsed.answer)
    if (!built.ok) {
      log(`Auto-write: the AI's steps could not be used (${built.problem})`, reply.slice(0, 4000))
      throw new AiProblem("the AI's steps didn't match the recorded clicks. Try again; if it keeps happening, try another model")
    }
    // The same checks as any project.json, before anything is saved.
    const checked = validateProject(built.project)
    if (!checked.ok) {
      log('Auto-write: the built project failed validation', checked.problems)
      throw new AiProblem("the AI's steps didn't pass the project checks")
    }
    writeProject(folder, checked.project)
    log(`Auto-write: ${events.clicks.length} clicks became ${checked.project.steps.length} steps, written by ${providerName}`)
    return { kind: 'loaded', loaded: describeLoaded(folder, checked.project, checked.warnings), writtenBy: providerName }
  } catch (err) {
    if (err instanceof AiProblem) return quickStepsInstead(folder, err.message)
    log('Auto-write failed unexpectedly', err instanceof Error ? (err.stack ?? err.message) : String(err))
    return quickStepsInstead(folder, 'something unexpected went wrong. Details are in the log file')
  }
}

/** Makes Quick steps (the steps are replaced: the user already agreed), with a message saying why. */
function quickStepsInstead(folder: string, reason: string | null): AutoWriteResult {
  const result = makeQuickSteps(folder, true)
  if (result.kind !== 'loaded') return result.kind === 'error' ? result : { kind: 'error', message: 'Quick steps could not be made.' }
  if (reason === null) return { kind: 'loaded', loaded: result.loaded }
  log(`Auto-write fell back to Quick steps: ${reason}`)
  return {
    kind: 'loaded',
    loaded: result.loaded,
    fallback: `Auto-write didn't work: ${reason}. Quick steps were made instead, so you can type the text yourself.`
  }
}

function readTranscript(folder: string): TranscriptSegment[] | null {
  const file = join(folder, TRANSCRIPT_FILE)
  if (!existsSync(file)) return null
  const parsed = readJson(file)
  const transcript = parsed.ok ? checkTranscript(parsed.value) : null
  return transcript && transcript.segments.length > 0 ? transcript.segments : null
}

/** One JPEG per click: shrunk, with a red ring where the click was. Unreadable screenshots are skipped. */
function prepareImages(folder: string, events: EventsFile): AiImage[] {
  const images: AiImage[] = []
  for (const click of [...events.clicks].sort((a, b) => a.time - b.time)) {
    const file = join(folder, ...click.screenshot.split('/'))
    const original = existsSync(file) ? nativeImage.createFromPath(file) : null
    if (!original || original.isEmpty()) {
      log(`Auto-write: screenshot missing or unreadable: ${click.screenshot}`)
      continue
    }
    const full = original.getSize()
    const size = aiImageSize(full.width, full.height)
    const resized = size.width === full.width ? original : original.resize({ width: size.width, height: size.height, quality: 'good' })
    const actual = resized.getSize()
    const pixels = new Uint8Array(resized.toBitmap())
    // Click positions are in video pixels; the screenshot has the video's size.
    const scaleX = actual.width / (events.video_size.width || full.width)
    const scaleY = actual.height / (events.video_size.height || full.height)
    drawClickRing(pixels, actual.width, actual.height, click.x * scaleX, click.y * scaleY)
    const marked = nativeImage.createFromBitmap(Buffer.from(pixels), { width: actual.width, height: actual.height })
    images.push({ click: click.index, jpegBase64: marked.toJPEG(80).toString('base64') })
  }
  return images
}
