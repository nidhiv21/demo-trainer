// Phase 9: "Import Word/PPT". Turns an existing .docx or .pptx guide into a new
// project folder: one step per picture, with the guide's own text. Nothing is sent
// anywhere and nothing needs installing: the file is read inside the app.
import { dialog, nativeImage, type BrowserWindow } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { ImportResult } from '@shared/api'
import { guideKind, importedImagePath, importFolderName, titleFromFileName } from '@shared/importGuide'
import { defaultHighlightBox, newStepId, stepNeedsText, validateProject, type ProjectFile, type Step } from '@shared/project'
import { uniqueName } from '@shared/recording'
import { GuideReadError, readDocx, readPptx, type ImportedGuide } from './importReader'
import { log } from './log'
import { describeLoaded, rememberFolder, withDetails, writeProject } from './project'
import { projectsRoot } from './recorder'

const SAVE_AS_FIRST = {
  'old-doc':
    'This is an older Word file (.doc). Demo Trainer can only read .docx files. Open it in Word, click File > Save As, choose "Word Document (*.docx)", save it, then click Import Word/PPT again and choose the new file.',
  'old-ppt':
    'This is an older or different PowerPoint file. Demo Trainer can only read .pptx files. Open it in PowerPoint, click File > Save As, choose "PowerPoint Presentation (*.pptx)", save it, then click Import Word/PPT again and choose the new file.',
  other: 'Demo Trainer can import Word guides (.docx) and PowerPoint presentations (.pptx) only. Choose a .docx or .pptx file.'
} as const

export async function importGuide(parent: BrowserWindow | null): Promise<ImportResult> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose a Word guide or PowerPoint presentation to import',
    buttonLabel: 'Import',
    properties: ['openFile'],
    filters: [
      { name: 'Word or PowerPoint (.docx, .pptx)', extensions: ['docx', 'pptx', 'doc', 'ppt'] },
      { name: 'All files', extensions: ['*'] }
    ]
  }
  const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
  if (picked.canceled || picked.filePaths.length === 0) return { kind: 'cancelled' }
  return importGuideFile(picked.filePaths[0])
}

export async function importGuideFile(file: string): Promise<ImportResult> {
  const name = basename(file)
  const kind = guideKind(name)
  if (kind !== 'docx' && kind !== 'pptx') return { kind: 'error', message: SAVE_AS_FIRST[kind] }
  const app = kind === 'docx' ? 'Word' : 'PowerPoint'

  let data: Buffer
  try {
    data = readFileSync(file)
  } catch (err) {
    log(`Import: could not read ${file}`, err)
    const code = (err as NodeJS.ErrnoException).code
    return {
      kind: 'error',
      message:
        code === 'EBUSY' || code === 'EPERM' || code === 'EACCES'
          ? `${name} couldn't be read because another program is using it. Close it in ${app}, then try again.`
          : `${name} couldn't be read. Check that the file still exists, then try again.`
    }
  }

  let guide: ImportedGuide
  try {
    guide = kind === 'docx' ? await readDocx(data) : await readPptx(data)
  } catch (err) {
    if (err instanceof GuideReadError) return { kind: 'error', message: err.message }
    log(`Import: could not read ${file}`, err)
    return { kind: 'error', message: withDetails(`${name} couldn't be read. Open it in ${app}, use File > Save As to save a new copy, and import that.`) }
  }
  if (guide.steps.length === 0) {
    return {
      kind: 'error',
      message:
        kind === 'pptx'
          ? `No slides with a picture were found in ${name}, so there are no steps to make. Each step needs a screenshot on its slide.`
          : `No screenshots were found in ${name}, so there are no steps to make. Each step needs a screenshot in the document (pictures linked from outside the document can't be used).`
    }
  }

  // A new project folder, like a recording's.
  const root = projectsRoot()
  let folder: string
  try {
    mkdirSync(root, { recursive: true })
    folder = join(root, uniqueName(importFolderName(new Date()), (n) => existsSync(join(root, n))))
    mkdirSync(join(folder, 'screenshots'), { recursive: true })
  } catch (err) {
    log(`Import: could not create a project folder in ${root}`, err)
    return { kind: 'error', message: withDetails(`A new project folder couldn't be made in ${root}. Check there is free disk space, then try again.`) }
  }

  try {
    const taken = new Set<string>()
    const steps: Step[] = []
    let unreadable = 0
    for (const imported of guide.steps) {
      const image = nativeImage.createFromBuffer(imported.image.data)
      if (image.isEmpty()) {
        log(`Import: picture ${imported.image.part} could not be read`)
        unreadable++
        continue
      }
      const { width, height } = image.getSize()
      const rel = importedImagePath(steps.length + 1)
      writeFileSync(join(folder, ...rel.split('/')), image.toPNG())
      const id = newStepId(taken)
      taken.add(id)
      const step: Step = {
        id,
        title: imported.title,
        description: imported.description,
        screenshot: rel,
        // No click data: the box waits in the centre, hidden, until you place it.
        highlight_box: defaultHighlightBox(width / 2, height / 2, { width, height }),
        narration_text: imported.narration_text,
        start_time: steps.length,
        end_time: steps.length + 1,
        needs_text: false,
        show_box: false
      }
      step.needs_text = stepNeedsText(step)
      steps.push(step)
    }
    if (steps.length === 0) {
      rmSync(folder, { recursive: true, force: true })
      return {
        kind: 'error',
        message: `The pictures in ${name} are in a format Demo Trainer can't read (for example old drawing formats). Open the file in ${app}, replace the pictures with screenshots (PNG or JPG), save, and try again.`
      }
    }
    const notes = [...guide.notes]
    if (unreadable > 0) {
      notes.push(`${unreadable} ${unreadable === 1 ? "picture is in a format that can't be read" : "pictures are in a format that can't be read"} (for example old drawings), so ${unreadable === 1 ? 'that step was' : 'those steps were'} left out.`)
    }
    const project: ProjectFile = {
      schema_version: 1,
      title: guide.title || titleFromFileName(name),
      video: '',
      voice_source: 'ai',
      source: 'import',
      imported_from: name,
      steps
    }
    const checked = validateProject(project)
    if (!checked.ok) {
      log('Import: the project failed validation', checked.problems)
      throw new Error('validation failed')
    }
    writeProject(folder, checked.project)
    rememberFolder(folder)
    log(`Import: ${name} became ${steps.length} steps in ${folder}`)
    return { kind: 'loaded', loaded: describeLoaded(folder, checked.project, []), notes }
  } catch (err) {
    log(`Import: could not make the project from ${file}`, err)
    rmSync(folder, { recursive: true, force: true })
    return { kind: 'error', message: withDetails(`The steps from ${name} couldn't be saved. Check there is free disk space, then try again.`) }
  }
}
