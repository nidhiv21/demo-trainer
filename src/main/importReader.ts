// Phase 9: opens a .docx or .pptx (a zip of XML files) and finds the steps in it:
// one picture plus its text per step. No Electron here (the pictures are converted
// in importGuide.ts), so this can be unit tested with real Office files.
import JSZip from 'jszip'
import {
  cleanStepTitle,
  docStepText,
  groupDocSteps,
  importedNarration,
  mainPicture,
  parseDocxBody,
  parseNotes,
  parseRels,
  parseSlide,
  relsPathFor,
  resolvePart,
  slideOrder,
  tidyLine,
  type Relationship
} from '@shared/importGuide'

export interface ImportedStep {
  title: string
  description: string
  narration_text: string
  /** The picture's bytes and its path inside the file (the extension says its format). */
  image: { part: string; data: Buffer }
}

export interface ImportedGuide {
  /** The guide's own title, or '' when it has none. */
  title: string
  steps: ImportedStep[]
  /** Slides or pictures that were left out, in plain words. */
  notes: string[]
}

/** A problem with the file itself, already in plain words. */
export class GuideReadError extends Error {}

const REL_IMAGE = /\/image$/
const REL_NOTES = /\/notesSlide$/

async function openZip(data: Buffer, kind: 'docx' | 'pptx'): Promise<JSZip> {
  const app = kind === 'docx' ? 'Word' : 'PowerPoint'
  // Password-protected Office files are not zip files at all.
  if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) {
    throw new GuideReadError(
      `This file couldn't be read as a ${app} file. It may be password-protected, damaged, or an older format renamed to .${kind}. Open it in ${app}, remove any password, use File > Save As to save a new .${kind} copy, and import that.`
    )
  }
  try {
    return await JSZip.loadAsync(data)
  } catch {
    throw new GuideReadError(`This file is damaged and couldn't be opened. Open it in ${app}, use File > Save As to save a new .${kind} copy, and import that.`)
  }
}

async function readText(zip: JSZip, part: string): Promise<string | null> {
  const file = zip.file(part)
  return file ? file.async('string') : null
}

async function readRels(zip: JSZip, part: string): Promise<Map<string, Relationship>> {
  const xml = await readText(zip, relsPathFor(part))
  return xml ? parseRels(xml) : new Map()
}

async function readImage(zip: JSZip, fromPart: string, rels: Map<string, Relationship>, rid: string): Promise<ImportedStep['image'] | null> {
  const rel = rels.get(rid)
  if (!rel || !REL_IMAGE.test(rel.type)) return null
  const part = resolvePart(fromPart, rel.target)
  const file = zip.file(part)
  if (!file) return null
  return { part, data: await file.async('nodebuffer') }
}

/** The title saved in the file's properties (File > Info > Title), if any. */
async function coreTitle(zip: JSZip): Promise<string> {
  const xml = await readText(zip, 'docProps/core.xml')
  const m = xml ? /<dc:title>([\s\S]*?)<\/dc:title>/.exec(xml) : null
  return m ? tidyLine(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) : ''
}

export async function readPptx(data: Buffer): Promise<ImportedGuide> {
  const zip = await openZip(data, 'pptx')
  const presentation = await readText(zip, 'ppt/presentation.xml')
  if (!presentation) throw new GuideReadError("This file isn't a PowerPoint presentation. Choose a .pptx file saved by PowerPoint.")
  const order = slideOrder(presentation, await readRels(zip, 'ppt/presentation.xml'))
  const steps: ImportedStep[] = []
  let title = ''
  let noPicture = 0
  for (const [i, slidePart] of order.entries()) {
    const xml = await readText(zip, slidePart)
    if (!xml) continue
    const slide = parseSlide(xml)
    const rels = await readRels(zip, slidePart)
    const picture = mainPicture(slide)
    const image = picture ? await readImage(zip, slidePart, rels, picture.rid) : null
    if (!image) {
      // A title slide: its title is the demo title.
      if (i === 0 && slide.title) title = slide.title
      else noPicture++
      continue
    }
    let notes = ''
    const notesRel = [...rels.values()].find((r) => REL_NOTES.test(r.type))
    if (notesRel) {
      const notesXml = await readText(zip, resolvePart(slidePart, notesRel.target))
      if (notesXml) notes = parseNotes(notesXml)
    }
    const description = slide.body.join(' ')
    steps.push({
      title: slide.title ? cleanStepTitle(slide.title) : '',
      description,
      narration_text: importedNarration(notes, description, slide.title),
      image
    })
  }
  const notes: string[] = []
  if (noPicture > 0) notes.push(`${noPicture} ${noPicture === 1 ? 'slide has' : 'slides have'} no picture, so ${noPicture === 1 ? 'it was' : 'they were'} left out.`)
  return { title: title || (await coreTitle(zip)), steps, notes }
}

export async function readDocx(data: Buffer): Promise<ImportedGuide> {
  const zip = await openZip(data, 'docx')
  const docPart = 'word/document.xml'
  const xml = await readText(zip, docPart)
  if (!xml) throw new GuideReadError("This file isn't a Word document. Choose a .docx file saved by Word.")
  const rels = await readRels(zip, docPart)
  const grouped = groupDocSteps(parseDocxBody(xml))
  const steps: ImportedStep[] = []
  let unreadable = 0
  for (const s of grouped.steps) {
    const image = await readImage(zip, docPart, rels, s.rid)
    if (!image) {
      unreadable++
      continue
    }
    const { title, description } = docStepText(s.texts)
    steps.push({ title, description, narration_text: importedNarration('', description, title), image })
  }
  const notes: string[] = []
  if (unreadable > 0) notes.push(`${unreadable} ${unreadable === 1 ? 'picture is' : 'pictures are'} linked from outside the document, so ${unreadable === 1 ? 'it was' : 'they were'} left out.`)
  return { title: grouped.title || (await coreTitle(zip)), steps, notes }
}
