// Gets the two big files the portable version carries, before electron-builder runs:
//   resources/ffmpeg/ffmpeg.exe       copied from the FFmpeg installed on this PC (a "full" build)
//   resources/whisper/ggml-base.en-q5_1.bin  the speech model (put there by hand once; see PLAN.md section 4)
// Nothing is downloaded. Both folders are in .gitignore (too big for git).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const MODEL = { name: 'ggml-base.en-q5_1.bin', size: 59721011, sha256: '4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f' }
MODEL.file = join(root, 'resources', 'whisper', MODEL.name)

function stop(message) {
  console.error(`\n✖ ${message}\n`)
  process.exit(1)
}

// ---------- FFmpeg ----------
function findSystemFfmpeg() {
  const dirs = (process.env.PATH ?? process.env.Path ?? '').split(';').map((d) => d.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean)
  for (const dir of dirs) {
    const exe = join(dir, 'ffmpeg.exe')
    if (existsSync(exe)) return exe
  }
  return null
}

const source = process.env.DEMO_TRAINER_FFMPEG ?? findSystemFfmpeg()
if (!source || !existsSync(source)) {
  stop('FFmpeg was not found on this PC, so it cannot be put in the portable zip. Install the "full" FFmpeg build (winget install Gyan.FFmpeg), open a new terminal and run npm run dist again.')
}
const filters = execFileSync(source, ['-hide_banner', '-filters'], { encoding: 'utf8', windowsHide: true })
if (!/^\s*\S+\s+whisper\s/m.test(filters)) {
  stop(`The FFmpeg at ${source} has no "whisper" filter, so speech-to-text would not work in the portable version. Install the "full" build (winget install Gyan.FFmpeg).`)
}
// A static build is one file with no DLLs next to it; a "shared" build would not work on its own.
const version = execFileSync(source, ['-hide_banner', '-version'], { encoding: 'utf8', windowsHide: true }).split('\n')[0].trim()
if (/--enable-shared/.test(execFileSync(source, ['-hide_banner', '-buildconf'], { encoding: 'utf8', windowsHide: true }))) {
  stop(`The FFmpeg at ${source} is a "shared" build that needs extra DLL files. Install the static "full" build (winget install Gyan.FFmpeg).`)
}

const ffmpegDir = join(root, 'resources', 'ffmpeg')
mkdirSync(ffmpegDir, { recursive: true })
const target = join(ffmpegDir, 'ffmpeg.exe')
const same = existsSync(target) && statSync(target).size === statSync(source).size && statSync(target).mtimeMs >= statSync(source).mtimeMs
if (!same) copyFileSync(source, target)
// FFmpeg is GPL v3: its licence and the link to its source code travel with it.
const installDir = dirname(dirname(source))
for (const [from, to] of [
  ['LICENSE', 'LICENSE.txt'],
  ['README.txt', 'README.txt']
]) {
  if (existsSync(join(installDir, from))) copyFileSync(join(installDir, from), join(ffmpegDir, to))
}
if (!existsSync(join(ffmpegDir, 'LICENSE.txt'))) {
  stop(`FFmpeg's LICENSE file was not found next to ${source}. It must be included in the zip. Reinstall FFmpeg (winget install Gyan.FFmpeg) and try again.`)
}
console.log(`✔ FFmpeg: ${version} (${same ? 'already copied' : 'copied'} from ${source})`)

// ---------- Speech model ----------
if (!existsSync(MODEL.file)) {
  stop(`The speech model resources\\whisper\\${MODEL.name} is missing. Get it once by hand: see "The speech model file" in PLAN.md section 4.`)
}
if (statSync(MODEL.file).size !== MODEL.size) stop(`resources\\whisper\\${MODEL.name} has the wrong size (it may be a broken download). Download it again: see PLAN.md section 4.`)
const hash = createHash('sha256')
for await (const chunk of createReadStream(MODEL.file)) hash.update(chunk)
if (hash.digest('hex') !== MODEL.sha256) stop(`resources\\whisper\\${MODEL.name} is not the expected file (its SHA-256 does not match). Download it again: see PLAN.md section 4.`)
writeFileSync(
  join(root, 'resources', 'whisper', 'SOURCE.txt'),
  [
    `${MODEL.name}: the English "base" speech model for whisper.cpp, quantized (q5_1) to make it smaller.`,
    'From: https://huggingface.co/ggerganov/whisper.cpp (official whisper.cpp models)',
    'Licence: MIT (OpenAI Whisper model weights and whisper.cpp are MIT licensed).',
    `SHA-256: ${MODEL.sha256}`,
    ''
  ].join('\r\n')
)
console.log(`✔ Speech model: ${MODEL.name} (checked)`)
