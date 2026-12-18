// Builds guide.docx and slides.pptx from project.json and the screenshots.
// No Electron here (the images are prepared by exports.ts), so this can be unit tested.
import { AlignmentType, Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from 'docx'
import PptxGenJS from 'pptxgenjs'
import { boxOnPlacedImage, exportDocumentTitle, exportStepHeading, fitImageInArea, fitPixels, stepCountText } from '@shared/exportLayout'
import { boxShown, type ProjectFile } from '@shared/project'

/** One step's screenshot, ready for the exports. */
export interface StepImage {
  /** The screenshot as a PNG, without any highlight (PowerPoint adds its own rectangle). */
  plainPng: Buffer
  /** The same screenshot with the red highlight box drawn on (for Word). */
  highlightedPng: Buffer
  width: number
  height: number
}

/** Missing screenshots are simply absent from the map. */
export type StepImages = Map<string, StepImage>

// A4 page with Word's normal 1-inch margins leaves about 6.27 inches = 601 pixels of width.
const WORD_IMAGE_MAX = { width: 600, height: 440 }

export async function buildGuideDocx(project: ProjectFile, images: StepImages): Promise<Buffer> {
  const title = exportDocumentTitle(project.title)
  const children: Paragraph[] = [
    new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
    new Paragraph({ children: [new TextRun({ text: stepCountText(project.steps.length), color: '6B7280' })], spacing: { after: 240 } })
  ]

  project.steps.forEach((step, i) => {
    children.push(new Paragraph({ text: exportStepHeading(step, i), heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 360 } }))
    const instruction = step.description.trim()
    if (instruction) {
      children.push(new Paragraph({ children: [new TextRun({ text: instruction, size: 24 })], keepNext: true, spacing: { after: 120 } }))
    }
    const image = images.get(step.id)
    if (image) {
      const shown = fitPixels(image, WORD_IMAGE_MAX.width, WORD_IMAGE_MAX.height)
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 240 },
          children: [
            new ImageRun({
              type: 'png',
              data: image.highlightedPng,
              transformation: shown,
              altText: { name: `Step ${i + 1}`, title: `Screenshot for step ${i + 1}`, description: instruction || `Screenshot for step ${i + 1}` }
            })
          ]
        })
      )
    } else {
      children.push(new Paragraph({ children: [new TextRun({ text: '(Screenshot missing)', italics: true, color: '9CA3AF' })] }))
    }
  })

  const doc = new Document({
    title,
    creator: 'Demo Trainer',
    styles: { default: { document: { run: { font: 'Calibri' } } } },
    sections: [{ children }]
  })
  return Packer.toBuffer(doc)
}

// Slide layout, in inches, on a 13.33 × 7.5 inch (16:9) slide.
const SLIDE = { w: 13.333, h: 7.5 }
const TITLE_AREA = { x: 0.5, y: 0.25, w: SLIDE.w - 1, h: 0.75 }
const IMAGE_AREA = { x: 0.5, y: 1.1, w: SLIDE.w - 1, h: 5.2 }
const TEXT_AREA = { x: 0.5, y: 6.4, w: SLIDE.w - 1, h: 0.9 }

export async function buildSlidesPptx(project: ProjectFile, images: StepImages): Promise<Buffer> {
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_WIDE'
  const title = exportDocumentTitle(project.title)
  pptx.title = title
  pptx.author = 'Demo Trainer'

  const cover = pptx.addSlide()
  cover.addText(title, { x: 0.8, y: 2.4, w: SLIDE.w - 1.6, h: 1.6, fontSize: 40, bold: true, align: 'center', valign: 'middle', color: '1F2937' })
  cover.addText(stepCountText(project.steps.length), { x: 0.8, y: 4.1, w: SLIDE.w - 1.6, h: 0.6, fontSize: 20, align: 'center', color: '6B7280' })

  project.steps.forEach((step, i) => {
    const slide = pptx.addSlide()
    slide.addText(exportStepHeading(step, i), { ...TITLE_AREA, fontSize: 26, bold: true, color: '1F2937', valign: 'middle', fit: 'shrink' })

    const image = images.get(step.id)
    if (image) {
      const placed = fitImageInArea(image, IMAGE_AREA)
      slide.addImage({
        data: `image/png;base64,${image.plainPng.toString('base64')}`,
        ...placed,
        altText: `Screenshot for step ${i + 1}`
      })
      // A separate rectangle, so it can be moved or resized in PowerPoint.
      const box = boxOnPlacedImage(step.highlight_box, image, placed)
      if (boxShown(step) && box.w > 0 && box.h > 0) {
        slide.addShape(pptx.ShapeType.rect, {
          ...box,
          fill: { type: 'none' },
          line: { color: 'EF4444', width: 3 },
          objectName: 'Highlight'
        })
      }
    } else {
      slide.addText('(Screenshot missing)', { ...IMAGE_AREA, fontSize: 18, italic: true, align: 'center', color: '9CA3AF' })
    }

    const instruction = step.description.trim()
    if (instruction) slide.addText(instruction, { ...TEXT_AREA, fontSize: 18, color: '374151', valign: 'top', fit: 'shrink' })
    const narration = step.narration_text.trim()
    if (narration) slide.addNotes(narration)
  })

  const out = await pptx.write({ outputType: 'nodebuffer' })
  return out as Buffer
}
