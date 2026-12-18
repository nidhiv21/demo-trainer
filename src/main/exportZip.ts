// Phase 9: "Save as zip". Packs the exported training.mp4, guide.docx and slides.pptx
// into one zip file, so they are easy to send. Uses JSZip, which the app already ships.
import { dialog, type BrowserWindow } from 'electron'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import type { SaveZipResult } from '@shared/api'
import { zipFileName } from '@shared/exportLayout'
import { EXPORTS_DIR } from './exports'
import { log } from './log'
import { ensureFolderIsKnown, loadSteps, withDetails } from './project'

const ZIPPED = ['training.mp4', 'guide.docx', 'slides.pptx'] as const

let lastSaved: string | null = null

/** The zip that was saved last (for "Show in folder"). */
export function lastSavedZip(): string | null {
  return lastSaved && existsSync(lastSaved) ? lastSaved : null
}

export async function saveExportsZip(folder: string, parent: BrowserWindow | null): Promise<SaveZipResult> {
  if (!ensureFolderIsKnown(folder)) return { kind: 'error', message: 'Demo Trainer lost track of this project folder. Click Open project and choose it again.' }
  const outDir = join(folder, EXPORTS_DIR)
  const present = ZIPPED.filter((name) => existsSync(join(outDir, name)))
  if (present.length === 0) return { kind: 'error', message: 'There is nothing to zip yet. Click Export first, then Save as zip.' }

  const loaded = loadSteps(folder)
  const title = loaded.kind === 'loaded' ? loaded.loaded.project.title : ''
  const options: Electron.SaveDialogOptions = {
    title: 'Save the training files as one zip',
    defaultPath: join(outDir, zipFileName(title)),
    buttonLabel: 'Save zip',
    filters: [{ name: 'Zip file', extensions: ['zip'] }]
  }
  const picked = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
  if (picked.canceled || !picked.filePath) return { kind: 'cancelled' }
  const target = /\.zip$/i.test(picked.filePath) ? picked.filePath : `${picked.filePath}.zip`

  const zip = new JSZip()
  try {
    for (const name of present) {
      // The video is already compressed: storing it as it is makes the zip much faster.
      zip.file(name, readFileSync(join(outDir, name)), { compression: name.endsWith('.mp4') ? 'STORE' : 'DEFLATE' })
    }
  } catch (err) {
    log(`Zip: could not read the exported files in ${outDir}`, err)
    return { kind: 'error', message: 'The exported files could not be read. Close them in Word, PowerPoint or the video player, then click Save as zip again.' }
  }
  const temp = `${target}.tmp`
  try {
    const data = await zip.generateAsync({ type: 'nodebuffer', compressionOptions: { level: 6 } })
    writeFileSync(temp, data)
    renameSync(temp, target)
  } catch (err) {
    log(`Zip: could not write ${target}`, err)
    rmSync(temp, { force: true })
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOSPC') return { kind: 'error', message: 'The zip could not be saved because the disk is full. Free up some space, then try again.' }
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      return { kind: 'error', message: 'The zip could not be saved there. If a zip with that name is open, close it; or choose another place, such as your Desktop.' }
    }
    return { kind: 'error', message: withDetails('The zip could not be saved. Choose another place, such as your Desktop, and try again.') }
  }
  lastSaved = target
  const missing = ZIPPED.filter((n) => !present.includes(n))
  log(`Zip: saved ${present.join(', ')} to ${target}${missing.length ? ` (missing: ${missing.join(', ')})` : ''}`)
  return { kind: 'saved', file: target }
}
