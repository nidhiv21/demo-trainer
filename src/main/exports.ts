// Export: rebuilds guide.docx, slides.pptx, training.mp4 and training.srt in the
// project's exports/ folder, always from the saved project.json (the single source of truth).
import { nativeImage } from 'electron'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ExportFileName, ExportProgress, ExportResult } from '@shared/api'
import { drawBoxOnPixels, highlightThickness } from '@shared/exportLayout'
import { boxShown, type ProjectFile } from '@shared/project'
import { buildGuideDocx, buildSlidesPptx, type StepImages } from './exportDocs'
import { exportVideo, VIDEO_FILE } from './exportVideo'
import { log, logFilePath } from './log'
import { ensureFolderIsKnown, loadSteps } from './project'

export const EXPORTS_DIR = 'exports'
type DocumentFileName = 'guide.docx' | 'slides.pptx'
const DOCUMENT_FILES: DocumentFileName[] = ['guide.docx', 'slides.pptx']
export const EXPORT_FILES: ExportFileName[] = [...DOCUMENT_FILES, 'training.mp4', 'training.srt']

const HIGHLIGHT_RED = { r: 239, g: 68, b: 68 }

/** Reads each step's screenshot and makes a copy with the highlight drawn on. */
function prepareImages(folder: string, project: ProjectFile): StepImages {
  const images: StepImages = new Map()
  for (const step of project.steps) {
    const file = join(folder, ...step.screenshot.split('/'))
    if (!existsSync(file)) continue
    const image = nativeImage.createFromPath(file)
    if (image.isEmpty()) {
      log(`Export: could not read the screenshot ${file}`)
      continue
    }
    const { width, height } = image.getSize()
    // Electron gives raw pixels in BGRA order on Windows.
    const plainPng = image.toPNG()
    if (!boxShown(step)) {
      images.set(step.id, { plainPng, highlightedPng: plainPng, width, height })
      continue
    }
    const pixels = Buffer.from(image.toBitmap())
    drawBoxOnPixels(pixels, { width, height }, step.highlight_box, highlightThickness({ width, height }), HIGHLIGHT_RED, 'bgra')
    const highlighted = nativeImage.createFromBitmap(pixels, { width, height })
    images.set(step.id, { plainPng, highlightedPng: highlighted.toPNG(), width, height })
  }
  return images
}

/** Writes a file safely: a temporary file first, then swapped in. Returns an error message, or null. */
function writeExport(target: string, data: Buffer, name: ExportFileName): string | null {
  const temp = `${target}.tmp`
  try {
    writeFileSync(temp, data)
    renameSync(temp, target)
    return null
  } catch (err) {
    log(`Export: could not write ${target}`, err)
    try {
      rmSync(temp, { force: true })
    } catch {
      // Leaving a stray .tmp file behind is harmless.
    }
    const code = (err as NodeJS.ErrnoException).code
    const app = name.endsWith('.docx') ? 'Word' : 'PowerPoint'
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      return `${name} could not be replaced because it is open in ${app} (or another program). Close it in ${app}, then click Export again.`
    }
    if (code === 'ENOSPC') return `${name} could not be saved because the disk is full. Free up some space, then click Export again.`
    return `${name} could not be saved. Check that the project folder still exists and isn't read-only, then click Export again.`
  }
}

export async function exportProject(folder: string, onProgress: (p: ExportProgress) => void): Promise<ExportResult> {
  if (!ensureFolderIsKnown(folder)) {
    return { kind: 'error', message: 'Demo Trainer lost track of this project folder. Click Open project, choose the folder again, then click Export.' }
  }
  if (!existsSync(folder)) {
    return { kind: 'error', message: 'The project folder is no longer where it was (it may have been moved or deleted). Click Open project and choose its new place, then click Export.' }
  }

  // Always rebuild from the saved project.json, never from what is on screen.
  const loaded = loadSteps(folder)
  if (loaded.kind === 'error') return loaded
  if (loaded.kind !== 'loaded') return { kind: 'error', message: 'The steps could not be read. Click Open project and try again.' }
  const project = loaded.loaded.project

  const outDir = join(folder, EXPORTS_DIR)
  try {
    mkdirSync(outDir, { recursive: true })
  } catch (err) {
    log(`Export: could not create ${outDir}`, err)
    return { kind: 'error', message: `The exports folder could not be created inside the project folder. Check that the folder isn't read-only, then try again.\n\nTechnical details were saved to: ${logFilePath()}` }
  }

  onProgress({ stage: 'documents', fraction: 0 })
  const images = prepareImages(folder, project)
  const missing = project.steps.length - images.size
  const warnings: string[] = []
  if (missing > 0) {
    warnings.push(
      `${missing} ${missing === 1 ? 'step has' : 'steps have'} no screenshot, so "(Screenshot missing)" was written there instead. Check that the whole project folder was copied or unzipped.`
    )
  }

  const builders: Record<DocumentFileName, () => Promise<Buffer>> = {
    'guide.docx': () => buildGuideDocx(project, images),
    'slides.pptx': () => buildSlidesPptx(project, images)
  }
  const made: ExportFileName[] = []
  const problems: string[] = []
  for (const name of DOCUMENT_FILES) {
    let data: Buffer
    try {
      data = await builders[name]()
    } catch (err) {
      log(`Export: could not build ${name}`, err)
      problems.push(`${name} could not be made. Try again. If it keeps happening, send the log file to the person who set up Demo Trainer.`)
      continue
    }
    const problem = writeExport(join(outDir, name), data, name)
    if (problem) problems.push(problem)
    else made.push(name)
  }

  onProgress({ stage: 'documents', fraction: 1 })

  // The video: voices first (only new or changed ones are made), then FFmpeg.
  const video = await exportVideo(folder, outDir, project, images, (stage, fraction) => onProgress({ stage, fraction }))
  if (video.ok) {
    made.push(VIDEO_FILE, 'training.srt')
    warnings.push(...video.warnings)
  } else {
    problems.push(video.message)
  }

  log(`Export: made ${made.join(', ') || 'nothing'} in ${outDir}`)
  if (made.length === 0) {
    return { kind: 'error', message: `${problems.join('\n')}\n\nTechnical details were saved to: ${logFilePath()}` }
  }
  return { kind: 'done', exportsFolder: outDir, made, problems, warnings }
}

/** Opens one exported file (in Word or PowerPoint), or the exports folder. */
export function exportPath(folder: string, what: ExportFileName | 'folder'): string | null {
  if (!ensureFolderIsKnown(folder)) return null
  if (what === 'folder') return join(folder, EXPORTS_DIR)
  return EXPORT_FILES.includes(what) ? join(folder, EXPORTS_DIR, what) : null
}
