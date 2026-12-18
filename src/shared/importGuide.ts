// Phase 9: reading an existing Word (.docx) or PowerPoint (.pptx) guide.
// Both are zip files full of XML. This file has the pure parts: a small XML reader,
// and the rules that turn slides or document paragraphs into steps.
// No Node or Electron here, so it is easy to unit test.

// ---------- A small XML reader ----------

export interface XmlNode {
  name: string
  attrs: Record<string, string>
  children: (XmlNode | string)[]
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole
    }
    return ENTITIES[code] ?? whole
  })
}

/**
 * Reads well-formed XML (as Office writes it) into a tree. Comments, the <?xml ?> line
 * and DOCTYPE are skipped. A stray closing tag is ignored rather than failing.
 */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [] }
  const stack: XmlNode[] = [root]
  const tag = /<(!--[\s\S]*?--|\?[\s\S]*?\?|!\[CDATA\[([\s\S]*?)\]\]|![^>]*|[^>]*)>/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = tag.exec(xml)) !== null) {
    const top = stack[stack.length - 1]
    if (m.index > last) {
      const text = xml.slice(last, m.index)
      if (text) top.children.push(decodeEntities(text))
    }
    last = tag.lastIndex
    const body = m[1]
    if (m[2] !== undefined) {
      top.children.push(m[2])
      continue
    }
    if (body.startsWith('!') || body.startsWith('?')) continue
    if (body.startsWith('/')) {
      const name = body.slice(1).trim()
      // Close the matching open element (and anything left open inside it).
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].name === name) {
          stack.length = i
          break
        }
      }
      continue
    }
    const selfClosing = body.endsWith('/')
    const inner = selfClosing ? body.slice(0, -1) : body
    const nameMatch = /^\s*([^\s/>]+)/.exec(inner)
    if (!nameMatch) continue
    const node: XmlNode = { name: nameMatch[1], attrs: {}, children: [] }
    const attr = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
    const rest = inner.slice(nameMatch[0].length)
    let a: RegExpExecArray | null
    while ((a = attr.exec(rest)) !== null) node.attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '')
    top.children.push(node)
    if (!selfClosing) stack.push(node)
  }
  return root
}

function isNode(c: XmlNode | string): c is XmlNode {
  return typeof c !== 'string'
}

/** All elements below `node` with this name (or matching the test), in document order. */
export function findAll(node: XmlNode, test: string | ((n: XmlNode) => boolean), skip?: (n: XmlNode) => boolean): XmlNode[] {
  const match = typeof test === 'string' ? (n: XmlNode) => n.name === test : test
  const out: XmlNode[] = []
  const visit = (n: XmlNode): void => {
    for (const c of n.children) {
      if (!isNode(c)) continue
      if (skip?.(c)) continue
      if (match(c)) out.push(c)
      visit(c)
    }
  }
  visit(node)
  return out
}

/** The first element below `node` with this name, or null. */
export function findFirst(node: XmlNode, name: string): XmlNode | null {
  for (const c of node.children) {
    if (!isNode(c)) continue
    if (c.name === name) return c
    const deeper = findFirst(c, name)
    if (deeper) return deeper
  }
  return null
}

// ---------- Relationships (which file an id like "rId3" points to) ----------

export interface Relationship {
  target: string
  type: string
}

/** Reads a .rels file. Links to the internet (TargetMode="External") are left out. */
export function parseRels(xml: string): Map<string, Relationship> {
  const rels = new Map<string, Relationship>()
  for (const r of findAll(parseXml(xml), 'Relationship')) {
    if (r.attrs.TargetMode === 'External') continue
    if (r.attrs.Id && r.attrs.Target) rels.set(r.attrs.Id, { target: r.attrs.Target, type: r.attrs.Type ?? '' })
  }
  return rels
}

/** "ppt/slides/slide1.xml" → "ppt/slides/_rels/slide1.xml.rels" */
export function relsPathFor(part: string): string {
  const slash = part.lastIndexOf('/')
  return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`
}

/** Resolves a relationship target against the part that uses it: ("ppt/slides/slide1.xml", "../media/a.png") → "ppt/media/a.png". */
export function resolvePart(fromPart: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = fromPart.split('/').slice(0, -1)
  for (const piece of decodeURIComponent(target).split('/')) {
    if (piece === '..') parts.pop()
    else if (piece !== '.' && piece !== '') parts.push(piece)
  }
  return parts.join('/')
}

// ---------- Text helpers ----------

/** Squeezes spaces and trims. */
export function tidyLine(text: string): string {
  return text.replace(/[\s ]+/g, ' ').trim()
}

/** "Step 3: Open the File menu" → "Open the File menu". Also "3." and "3)" in front. */
export function cleanStepTitle(text: string): string {
  const t = tidyLine(text)
  const stripped = t.replace(/^(?:step\s*)?\d{1,3}\s*[:.)\-–]\s*/i, '').replace(/^step\s*\d{1,3}\s*$/i, '')
  return (stripped || t).slice(0, 150)
}

/** A short first line can be the title; longer text is an instruction. */
export const MAX_TITLE_LENGTH = 90

// ---------- PowerPoint ----------

export interface SlidePicture {
  /** The relationship id of the picture, e.g. "rId2". */
  rid: string
  /** Size on the slide (cx × cy in EMU), to pick the biggest picture. 0 when unknown. */
  area: number
}

export interface ParsedSlide {
  title: string
  /** The slide's other text, one entry per paragraph. */
  body: string[]
  pictures: SlidePicture[]
}

/** Slide files in the order they are shown: from presentation.xml and its .rels. */
export function slideOrder(presentationXml: string, presentationRels: Map<string, Relationship>): string[] {
  const ids = findAll(parseXml(presentationXml), 'p:sldId')
  const out: string[] = []
  for (const id of ids) {
    const rel = presentationRels.get(id.attrs['r:id'] ?? '')
    if (rel) out.push(resolvePart('ppt/presentation.xml', rel.target))
  }
  return out
}

const HIDDEN_PLACEHOLDERS = new Set(['sldNum', 'dt', 'ftr', 'hdr', 'sldImg'])

function paragraphsOf(node: XmlNode): string[] {
  return findAll(node, 'a:p')
    .map((p) =>
      tidyLine(
        findAll(p, (n) => n.name === 'a:t' || n.name === 'a:br')
          .map((n) => (n.name === 'a:br' ? ' ' : textInside(n)))
          .join('')
      )
    )
    .filter(Boolean)
}

function textInside(node: XmlNode): string {
  return node.children.map((c) => (typeof c === 'string' ? c : textInside(c))).join('')
}

/** Reads one slide: its title, other text and pictures. */
export function parseSlide(xml: string): ParsedSlide {
  const root = parseXml(xml)
  let title = ''
  const body: string[] = []
  const shapes = findAll(root, (n) => n.name === 'p:sp' || n.name === 'p:graphicFrame')
  for (const shape of shapes) {
    const ph = findFirst(shape, 'p:ph')
    const type = ph?.attrs.type ?? ''
    if (HIDDEN_PLACEHOLDERS.has(type)) continue
    const paragraphs = paragraphsOf(shape)
    if (paragraphs.length === 0) continue
    if ((type === 'title' || type === 'ctrTitle') && !title) title = paragraphs.join(' ')
    else body.push(...paragraphs)
  }
  // Slides made without a title placeholder: a short first line is the title.
  if (!title && body.length > 0 && body[0].length <= MAX_TITLE_LENGTH) title = body.shift()!
  const pictures: SlidePicture[] = []
  for (const pic of findAll(root, 'p:pic')) {
    const rid = findFirst(pic, 'a:blip')?.attrs['r:embed']
    if (!rid) continue
    const ext = findFirst(pic, 'a:ext')
    const cx = Number(ext?.attrs.cx ?? 0)
    const cy = Number(ext?.attrs.cy ?? 0)
    pictures.push({ rid, area: Number.isFinite(cx * cy) ? cx * cy : 0 })
  }
  return { title, body, pictures }
}

/** The speaker notes of a slide (the notes page's body text). */
export function parseNotes(xml: string): string {
  const root = parseXml(xml)
  const lines: string[] = []
  for (const shape of findAll(root, 'p:sp')) {
    const type = findFirst(shape, 'p:ph')?.attrs.type ?? ''
    if (type !== 'body') continue
    lines.push(...paragraphsOf(shape))
  }
  return lines.join(' ')
}

/** The biggest picture on a slide (the screenshot), or null when it has none. */
export function mainPicture(slide: ParsedSlide): SlidePicture | null {
  let best: SlidePicture | null = null
  for (const p of slide.pictures) if (!best || p.area > best.area) best = p
  return best
}

// ---------- Word ----------

/** One thing in a Word document, in reading order: a paragraph of text or a picture. */
export type DocItem =
  | { kind: 'text'; text: string; heading: boolean; isTitle: boolean }
  | { kind: 'image'; rid: string }

/** EMU (Office's unit) per screen pixel at 96 dpi. */
export const EMU_PER_PIXEL = 9525
/** Pictures smaller than this (in pixels, both ways) are icons or logos, not screenshots. */
export const MIN_SCREENSHOT_PIXELS = 100
/** Pictures thinner than this (in pixels, either way) are lines or bullets. */
export const MIN_SIDE_PIXELS = 24

/** True when a picture of this size (in pixels; 0 = unknown) looks like a screenshot. */
export function looksLikeScreenshot(widthPx: number, heightPx: number): boolean {
  if (widthPx <= 0 || heightPx <= 0) return true
  if (widthPx < MIN_SIDE_PIXELS || heightPx < MIN_SIDE_PIXELS) return false
  return widthPx >= MIN_SCREENSHOT_PIXELS || heightPx >= MIN_SCREENSHOT_PIXELS
}

/** "width:120pt;height:80.5pt" → pixels (1 pt = 4/3 px). */
function vmlSize(style: string | undefined): { w: number; h: number } {
  const num = (key: string): number => {
    const m = new RegExp(`${key}\\s*:\\s*([\\d.]+)\\s*(pt|px|in)?`, 'i').exec(style ?? '')
    if (!m) return 0
    const v = Number(m[1])
    return m[2] === 'in' ? v * 96 : m[2] === 'px' ? v : v * (4 / 3)
  }
  return { w: num('width'), h: num('height') }
}

const HEADING_STYLE = /^(heading|title|subtitle|berschrift|titre|titulo|título)/i

/**
 * Reads the body of word/document.xml into paragraphs and pictures, in reading order
 * (tables included). Text inside pictures and text boxes is left out, and so are
 * Word's duplicate "fallback" pictures.
 */
export function parseDocxBody(xml: string): DocItem[] {
  const root = parseXml(xml)
  const body = findFirst(root, 'w:body') ?? root
  const items: DocItem[] = []
  const skipInsidePicture = (n: XmlNode): boolean => n.name === 'w:drawing' || n.name === 'w:pict' || n.name === 'mc:Fallback'

  const visit = (node: XmlNode): void => {
    for (const c of node.children) {
      if (!isNode(c)) continue
      if (c.name === 'w:p') paragraph(c)
      else if (c.name !== 'mc:Fallback') visit(c)
    }
  }
  const paragraph = (p: XmlNode): void => {
    const style = findFirst(p, 'w:pStyle')?.attrs['w:val'] ?? ''
    const text = tidyLine(
      findAll(p, (n) => n.name === 'w:t' || n.name === 'w:tab' || n.name === 'w:br' || n.name === 'w:cr', skipInsidePicture)
        .map((n) => (n.name === 'w:t' ? textInside(n) : ' '))
        .join('')
    )
    if (text) {
      const isTitle = /^title$/i.test(style)
      items.push({ kind: 'text', text, isTitle, heading: HEADING_STYLE.test(style) || /^step\s*\d+\b/i.test(text) })
    }
    // Pictures: modern ones (w:drawing) and old ones (v:imagedata), but not the fallback copies.
    for (const pic of findAll(p, (n) => n.name === 'w:drawing' || n.name === 'v:imagedata', (n) => n.name === 'mc:Fallback')) {
      if (pic.name === 'w:drawing') {
        const rid = findFirst(pic, 'a:blip')?.attrs['r:embed']
        if (!rid) continue
        const ext = findFirst(pic, 'wp:extent')
        const w = Number(ext?.attrs.cx ?? 0) / EMU_PER_PIXEL
        const h = Number(ext?.attrs.cy ?? 0) / EMU_PER_PIXEL
        if (looksLikeScreenshot(w, h)) items.push({ kind: 'image', rid })
      } else {
        const rid = pic.attrs['r:id']
        if (!rid) continue
        items.push({ kind: 'image', rid })
      }
    }
  }
  // Old pictures carry their size on the surrounding v:shape; check it there.
  for (const shape of findAll(body, 'v:shape')) {
    const img = findFirst(shape, 'v:imagedata')
    const size = vmlSize(shape.attrs.style)
    if (img && !looksLikeScreenshot(size.w, size.h)) img.attrs['r:id'] = ''
  }
  visit(body)
  return items
}

/** One step taken from a Word document, before its picture is read. */
export interface DocStep {
  rid: string
  /** Paragraphs that belong to this picture, in order. */
  texts: { text: string; heading: boolean }[]
}

/**
 * Groups a Word document's paragraphs and pictures into steps: one per picture.
 * - Text before a picture belongs to it.
 * - When a heading comes between two pictures, the text before that heading belongs
 *   to the picture above (it describes what that picture shows).
 * - Text before the first heading, ahead of the first picture, is the document's
 *   introduction and is left out. So is the Title, which becomes the demo title.
 * - Text after the last picture belongs to it.
 */
export function groupDocSteps(items: DocItem[]): { title: string; steps: DocStep[] } {
  let title = ''
  const steps: DocStep[] = []
  let pending: { text: string; heading: boolean }[] = []
  for (const item of items) {
    if (item.kind === 'text') {
      if (item.isTitle && !title && steps.length === 0) {
        title = item.text
        continue
      }
      pending.push({ text: item.text, heading: item.heading })
      continue
    }
    const lastHeading = pending.map((t) => t.heading).lastIndexOf(true)
    const firstHeading = pending.findIndex((t) => t.heading)
    if (steps.length > 0 && lastHeading > 0) {
      steps[steps.length - 1].texts.push(...pending.slice(0, lastHeading))
      pending = pending.slice(lastHeading)
    } else if (steps.length === 0 && firstHeading > 0) {
      pending = pending.slice(firstHeading)
    }
    steps.push({ rid: item.rid, texts: pending })
    pending = []
  }
  if (steps.length > 0 && pending.length > 0) steps[steps.length - 1].texts.push(...pending)
  return { title, steps }
}

/** Turns a step's paragraphs into a title and an instruction. */
export function docStepText(texts: { text: string; heading: boolean }[]): { title: string; description: string } {
  const rest = [...texts]
  let titleIndex = rest.findIndex((t) => t.heading)
  if (titleIndex < 0 && rest.length > 0 && rest[0].text.length <= MAX_TITLE_LENGTH) titleIndex = 0
  const title = titleIndex >= 0 ? cleanStepTitle(rest.splice(titleIndex, 1)[0].text) : ''
  return { title, description: rest.map((t) => t.text).join(' ') }
}

/** What the voice says for an imported step: the speaker notes, or else the instruction, or else the title. */
export function importedNarration(notes: string, description: string, title: string): string {
  return tidyLine(notes) || tidyLine(description) || tidyLine(title)
}

/** The demo title from a file name: "How to save.docx" → "How to save". */
export function titleFromFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  return tidyLine(base.replace(/\.(docx|pptx)$/i, '').replace(/[_]+/g, ' ')) || 'Imported guide'
}

/** Which kind of file the user picked, from its name. */
export function guideKind(fileName: string): 'docx' | 'pptx' | 'old-doc' | 'old-ppt' | 'other' {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase()
  if (ext === 'docx') return 'docx'
  if (ext === 'pptx') return 'pptx'
  if (ext === 'doc' || ext === 'rtf' || ext === 'odt') return 'old-doc'
  if (ext === 'ppt' || ext === 'odp' || ext === 'pps' || ext === 'ppsx') return 'old-ppt'
  return 'other'
}

/** "2026-12-18_1030_import", from local time. */
export function importFolderName(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}_import`
}

/** "screenshots/image_001.png" (always forward slashes, always relative). */
export function importedImagePath(index: number): string {
  return `screenshots/image_${String(index).padStart(3, '0')}.png`
}
