// Phase 9: "Tidy the text with AI" for imported guides, with Google Gemini.
// Sends the screenshots and the imported text only after the user clicked
// "I understand, send". The answer goes back to the editor as unsaved changes.
import { nativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { TidyResult } from '@shared/api'
import { aiImageSize } from '@shared/autoWrite'
import { isImported, validateProject } from '@shared/project'
import { applyTidy, buildTidyPrompt, parseTidyAnswer } from '@shared/tidyText'
import { AiProblem, askGemini, type AiImage } from './ai'
import { log } from './log'
import { ensureFolderIsKnown } from './project'
import { readSettings } from './settings'

export async function tidyText(folder: string, data: unknown, consent: boolean): Promise<TidyResult> {
  if (!ensureFolderIsKnown(folder)) return { kind: 'error', message: 'Demo Trainer lost track of this project folder. Click Open project and choose it again.' }
  const checked = validateProject(data)
  if (!checked.ok) {
    log('Tidy: the project on screen failed validation', checked.problems)
    return { kind: 'error', message: 'The steps on screen have a problem, so nothing was sent. Click Save to see what is wrong.' }
  }
  const project = checked.project
  if (!isImported(project)) return { kind: 'error', message: 'Tidy the text with AI is for imported Word and PowerPoint guides. For recordings, use Auto-write steps.' }

  const settings = readSettings()
  if (settings.aiProvider !== 'gemini' || !settings.geminiKeyEncrypted) {
    return {
      kind: 'error',
      message: 'No AI is set up yet. Go back to the start screen, open Settings, choose Google Gemini and paste a free key. Until then, edit the text yourself.'
    }
  }
  // Screenshots go to Google: never without the user's clear yes, every time.
  if (!consent) return { kind: 'needs-consent', screenshots: project.steps.length, model: settings.geminiModel }

  const providerName = `Google Gemini (${settings.geminiModel})`
  try {
    const images: AiImage[] = []
    project.steps.forEach((step, i) => {
      const file = join(folder, ...step.screenshot.split('/'))
      const original = existsSync(file) ? nativeImage.createFromPath(file) : null
      if (!original || original.isEmpty()) return
      const full = original.getSize()
      const size = aiImageSize(full.width, full.height)
      const resized = size.width === full.width ? original : original.resize({ width: size.width, height: size.height, quality: 'good' })
      images.push({ click: i + 1, jpegBase64: resized.toJPEG(80).toString('base64') })
    })
    log(`Tidy: asking ${providerName} about ${project.steps.length} steps (${images.length} screenshots)`)
    const reply = await askGemini(settings.geminiModel, buildTidyPrompt(project), images, 'Step')
    const parsed = parseTidyAnswer(reply, project.steps.length)
    if (!parsed.ok) {
      log(`Tidy: the AI's answer could not be used (${parsed.problem})`, reply.slice(0, 4000))
      throw new AiProblem("the AI's answer wasn't in the right format. Try again; if it keeps happening, try another model in Settings")
    }
    const tidied = validateProject(applyTidy(project, parsed.answer))
    if (!tidied.ok) {
      log('Tidy: the result failed validation', tidied.problems)
      throw new AiProblem("the AI's text didn't pass the project checks")
    }
    log(`Tidy: ${parsed.answer.steps.length} of ${project.steps.length} steps rewritten by ${providerName}`)
    return { kind: 'tidied', project: tidied.project, writtenBy: providerName }
  } catch (err) {
    if (err instanceof AiProblem) return { kind: 'error', message: `Tidy the text didn't work: ${err.message}. Nothing was changed.` }
    log('Tidy failed unexpectedly', err instanceof Error ? (err.stack ?? err.message) : String(err))
    return { kind: 'error', message: 'Tidy the text didn\'t work because something unexpected went wrong. Nothing was changed. Details are in the log file.' }
  }
}
