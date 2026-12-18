import { describe, expect, it } from 'vitest'
import {
  cleanStepTitle,
  docStepText,
  findAll,
  groupDocSteps,
  guideKind,
  importedNarration,
  importFolderName,
  looksLikeScreenshot,
  mainPicture,
  parseDocxBody,
  parseNotes,
  parseRels,
  parseSlide,
  parseXml,
  relsPathFor,
  resolvePart,
  slideOrder,
  titleFromFileName,
  type DocItem
} from './importGuide'

describe('parseXml', () => {
  it('reads elements, attributes, text and entities', () => {
    const root = parseXml('<?xml version="1.0"?><a x="1" y=\'2\'><b>Save &amp; close &#8211; &lt;now&gt;</b><c/></a>')
    const a = root.children[0] as { name: string; attrs: Record<string, string> }
    expect(a.name).toBe('a')
    expect(a.attrs).toEqual({ x: '1', y: '2' })
    const b = findAll(root, 'b')[0]
    expect(b.children).toEqual(['Save & close – <now>'])
    expect(findAll(root, 'c')).toHaveLength(1)
  })

  it('handles nested elements with the same name', () => {
    const root = parseXml('<p>1<p>2</p>3</p>')
    expect(findAll(root, 'p')).toHaveLength(2)
  })
})

describe('relationships and paths', () => {
  it('reads .rels files and skips links to the internet', () => {
    const rels = parseRels(
      '<Relationships><Relationship Id="rId1" Type="http://x/image" Target="../media/image1.png"/><Relationship Id="rId2" Type="http://x/hyperlink" Target="https://example.com" TargetMode="External"/></Relationships>'
    )
    expect(rels.get('rId1')).toEqual({ target: '../media/image1.png', type: 'http://x/image' })
    expect(rels.has('rId2')).toBe(false)
  })

  it('resolves targets against the part that uses them', () => {
    expect(resolvePart('ppt/slides/slide1.xml', '../media/image1.png')).toBe('ppt/media/image1.png')
    expect(resolvePart('word/document.xml', 'media/image%201.png')).toBe('word/media/image 1.png')
    expect(resolvePart('ppt/presentation.xml', '/ppt/slides/slide2.xml')).toBe('ppt/slides/slide2.xml')
    expect(relsPathFor('ppt/slides/slide1.xml')).toBe('ppt/slides/_rels/slide1.xml.rels')
  })
})

const SLIDE = `<p:sld><p:cSld><p:spTree>
  <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Step 2: Open the </a:t></a:r><a:r><a:t>File menu</a:t></a:r></a:p></p:txBody></p:sp>
  <p:sp><p:nvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Click File</a:t></a:r></a:p><a:p><a:r><a:t>at the top left.</a:t></a:r></a:p></p:txBody></p:sp>
  <p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:fld><a:t>2</a:t></a:fld></a:p></p:txBody></p:sp>
  <p:pic><p:blipFill><a:blip r:embed="rId3"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></a:xfrm></p:spPr></p:pic>
  <p:pic><p:blipFill><a:blip r:embed="rId4"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9000" cy="5000"/></a:xfrm></p:spPr></p:pic>
</p:spTree></p:cSld></p:sld>`

describe('PowerPoint', () => {
  it('reads the slide order', () => {
    const rels = parseRels('<Relationships><Relationship Id="rId7" Type="x/slide" Target="slides/slide2.xml"/><Relationship Id="rId8" Type="x/slide" Target="slides/slide1.xml"/></Relationships>')
    const order = slideOrder('<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId8"/><p:sldId id="257" r:id="rId7"/></p:sldIdLst></p:presentation>', rels)
    expect(order).toEqual(['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml'])
  })

  it('reads the title, the other text (not the slide number) and the biggest picture', () => {
    const slide = parseSlide(SLIDE)
    expect(slide.title).toBe('Step 2: Open the File menu')
    expect(slide.body).toEqual(['Click File', 'at the top left.'])
    expect(mainPicture(slide)?.rid).toBe('rId4')
  })

  it('uses a short first line as the title when there is no title placeholder', () => {
    const slide = parseSlide('<p:sld><p:sp><p:txBody><a:p><a:r><a:t>Save it</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:txBody><a:p><a:r><a:t>Click Save.</a:t></a:r></a:p></p:txBody></p:sp></p:sld>')
    expect(slide.title).toBe('Save it')
    expect(slide.body).toEqual(['Click Save.'])
    expect(mainPicture(slide)).toBeNull()
  })

  it('reads the speaker notes but not the slide picture or number', () => {
    const notes = parseNotes(
      '<p:notes><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Now click File.</a:t></a:r></a:p><a:p><a:r><a:t>It opens a menu.</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>4</a:t></a:r></a:p></p:txBody></p:sp></p:notes>'
    )
    expect(notes).toBe('Now click File. It opens a menu.')
  })
})

const px = (n: number): number => n * 9525
const drawing = (rid: string, w: number, h: number): string =>
  `<w:r><w:drawing><wp:inline><wp:extent cx="${px(w)}" cy="${px(h)}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
const para = (text: string, style?: string): string =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`

describe('Word', () => {
  it('reads paragraphs and screenshots in order, skipping icons and fallback copies', () => {
    const xml = `<w:document><w:body>
      ${para('How to save', 'Title')}
      ${para('Step 1: Open the menu', 'Heading1')}
      <w:p><w:r><w:t>Click </w:t></w:r><w:r><w:tab/><w:t>File.</w:t></w:r>${drawing('rIcon', 16, 16)}</w:p>
      <w:p><mc:AlternateContent><mc:Choice>${drawing('rId5', 800, 500)}</mc:Choice><mc:Fallback><w:pict><v:shape><v:imagedata r:id="rId5"/></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:p>
      <w:tbl><w:tr><w:tc>${para('In a table')}</w:tc></w:tr></w:tbl>
    </w:body></w:document>`
    expect(parseDocxBody(xml)).toEqual([
      { kind: 'text', text: 'How to save', heading: true, isTitle: true },
      { kind: 'text', text: 'Step 1: Open the menu', heading: true, isTitle: false },
      { kind: 'text', text: 'Click File.', heading: false, isTitle: false },
      { kind: 'image', rid: 'rId5' },
      { kind: 'text', text: 'In a table', heading: false, isTitle: false }
    ])
  })

  it('ignores old-style pictures that are too small', () => {
    const xml = `<w:body><w:p><w:r><w:pict><v:shape style="width:12pt;height:12pt"><v:imagedata r:id="rSmall"/></v:shape></w:pict></w:r></w:p><w:p><w:r><w:pict><v:shape style="width:400pt;height:300pt"><v:imagedata r:id="rBig"/></v:shape></w:pict></w:r></w:p></w:body>`
    expect(parseDocxBody(xml)).toEqual([{ kind: 'image', rid: 'rBig' }])
  })

  const text = (t: string, heading = false, isTitle = false): DocItem => ({ kind: 'text', text: t, heading, isTitle })
  const image = (rid: string): DocItem => ({ kind: 'image', rid })

  it('groups text before each picture with it, and drops the introduction', () => {
    const grouped = groupDocSteps([
      text('My guide', true, true),
      text('This guide shows you how.'),
      text('Open the menu', true),
      text('Click File.'),
      image('r1'),
      text('The menu opens.'),
      text('Save', true),
      text('Click Save.'),
      image('r2'),
      text('You are done.')
    ])
    expect(grouped.title).toBe('My guide')
    expect(grouped.steps).toEqual([
      {
        rid: 'r1',
        texts: [
          { text: 'Open the menu', heading: true },
          { text: 'Click File.', heading: false },
          { text: 'The menu opens.', heading: false }
        ]
      },
      {
        rid: 'r2',
        texts: [
          { text: 'Save', heading: true },
          { text: 'Click Save.', heading: false },
          { text: 'You are done.', heading: false }
        ]
      }
    ])
  })

  it('without headings, all text before a picture belongs to it', () => {
    const grouped = groupDocSteps([text('Click File.'), image('r1'), text('Click Save.'), text('Then OK.'), image('r2'), image('r3')])
    expect(grouped.steps.map((s) => s.texts.map((t) => t.text))).toEqual([['Click File.'], ['Click Save.', 'Then OK.'], []])
  })

  it('makes a title and an instruction from a step’s paragraphs', () => {
    expect(docStepText([{ text: 'Step 1: Open the menu', heading: true }, { text: 'Click File.', heading: false }])).toEqual({
      title: 'Open the menu',
      description: 'Click File.'
    })
    expect(docStepText([{ text: 'Click Save', heading: false }, { text: 'It is at the top.', heading: false }])).toEqual({
      title: 'Click Save',
      description: 'It is at the top.'
    })
    const long = 'Click the big blue Save button at the bottom right of the window to keep all of the changes you have made so far.'
    expect(docStepText([{ text: long, heading: false }])).toEqual({ title: '', description: long })
    expect(docStepText([])).toEqual({ title: '', description: '' })
  })
})

describe('small helpers', () => {
  it('cleans step numbers off titles', () => {
    expect(cleanStepTitle('Step 3: Open the File menu')).toBe('Open the File menu')
    expect(cleanStepTitle('3. Open it')).toBe('Open it')
    expect(cleanStepTitle('12) Save')).toBe('Save')
    expect(cleanStepTitle('Step 4')).toBe('Step 4')
    expect(cleanStepTitle('Windows 11 settings')).toBe('Windows 11 settings')
  })

  it('tells screenshots from icons', () => {
    expect(looksLikeScreenshot(800, 600)).toBe(true)
    expect(looksLikeScreenshot(160, 40)).toBe(true)
    expect(looksLikeScreenshot(32, 32)).toBe(false)
    expect(looksLikeScreenshot(600, 10)).toBe(false)
    expect(looksLikeScreenshot(0, 0)).toBe(true)
  })

  it('knows which files can be imported', () => {
    expect(guideKind('C:\\Users\\Jane Doe\\guide.DOCX')).toBe('docx')
    expect(guideKind('deck.pptx')).toBe('pptx')
    expect(guideKind('old.doc')).toBe('old-doc')
    expect(guideKind('old.ppt')).toBe('old-ppt')
    expect(guideKind('notes.txt')).toBe('other')
  })

  it('picks the voice text', () => {
    expect(importedNarration(' Say this ', 'Do that', 'T')).toBe('Say this')
    expect(importedNarration('', 'Do that', 'T')).toBe('Do that')
    expect(importedNarration('', '', 'Title')).toBe('Title')
  })

  it('names things', () => {
    expect(titleFromFileName('C:/x/How_to save.docx')).toBe('How to save')
    expect(importFolderName(new Date(2026, 11, 18, 9, 5))).toBe('2026-12-18_0905_import')
  })
})
