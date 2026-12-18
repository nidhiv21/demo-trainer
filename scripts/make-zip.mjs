// After electron-builder: turns release/win-unpacked into release/DemoTrainer,
// adds the colleague README, checks nothing private got in, and zips it as
// release/DemoTrainer-portable.zip (with Windows' own tar.exe, which makes zips).
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const release = join(root, 'release')
const unpacked = join(release, 'win-unpacked')
const folder = join(release, 'DemoTrainer')
const zip = join(release, 'DemoTrainer-portable.zip')

function stop(message) {
  console.error(`\n✖ ${message}\n`)
  process.exit(1)
}

if (!existsSync(unpacked)) stop('release\\win-unpacked was not made. Check the electron-builder messages above.')
for (const old of [folder, zip]) {
  try {
    rmSync(old, { recursive: true, force: true })
  } catch {
    stop(`${old} could not be replaced. Close Demo Trainer (and any File Explorer window showing that folder), then run npm run dist again.`)
  }
}
renameSync(unpacked, folder)
// Parts of Electron this app never uses:
// - default_app.asar: Electron's own demo app;
// - dxcompiler.dll and dxil.dll: shader compilers for WebGPU (the app draws no 3D or WebGPU graphics).
// Kept on purpose: the SwiftShader/Vulkan files (software drawing on PCs with weak graphics drivers,
// virtual machines and remote desktops) and the licence files.
for (const unused of ['resources/default_app.asar', 'dxcompiler.dll', 'dxil.dll']) {
  rmSync(join(folder, ...unused.split('/')), { force: true })
}

// The README in Windows line endings, so every Notepad shows it nicely.
const readme = readFileSync(join(root, 'portable', 'README-for-colleagues.txt'), 'utf8').replace(/\r?\n/g, '\r\n')
writeFileSync(join(folder, 'README-for-colleagues.txt'), readme, 'utf8')

// ---------- Checks ----------
const must = [
  'DemoTrainer.exe',
  'README-for-colleagues.txt',
  'resources/app.asar',
  'resources/ffmpeg/ffmpeg.exe',
  'resources/ffmpeg/LICENSE.txt',
  'resources/whisper/ggml-base.en-q5_1.bin',
  'resources/whisper/SOURCE.txt',
  'resources/app.asar.unpacked/node_modules/uiohook-napi/prebuilds/win32-x64'
]
for (const p of must) if (!existsSync(join(folder, ...p.split('/')))) stop(`The portable folder is missing ${p}.`)

function allFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allFiles(join(dir, e.name)) : [join(dir, e.name)]))
}
const files = allFiles(folder)
// Never in the zip: settings (where the encrypted key lives), logs, projects, secrets.
const forbiddenName = /(^|[\\/])(settings\.json|\.env.*|project\.json|events\.json|transcript\.json|my_voice\.wav|recording\.mp4|.*\.log)$/i
const bad = files.filter((f) => forbiddenName.test(f))
if (bad.length) stop(`These files must not be in the zip:\n${bad.map((f) => `  ${relative(folder, f)}`).join('\n')}`)

// Anything that looks like a Gemini key ("AIza..." or "AQ....") in the app's own files.
const keyPattern = /(AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z_-]{30,})/
const textLike = new Set(['.asar', '.js', '.json', '.txt', '.md', '.html', '.css', '.yml', '.yaml', '.map'])
for (const f of files) {
  if (!textLike.has(extname(f).toLowerCase()) && !f.includes(`${join('resources', 'app.asar.unpacked')}`)) continue
  if (statSync(f).size > 50 * 1024 * 1024) continue
  const m = keyPattern.exec(readFileSync(f).toString('latin1'))
  if (m) stop(`Something that looks like an API key was found in ${relative(folder, f)}. Nothing was zipped. Remove it and run npm run dist again.`)
}
console.log(`✔ Checked ${files.length} files: nothing private, no API keys.`)

// ---------- Zip ----------
const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
if (!existsSync(tar)) stop("Windows' tar.exe was not found, so the zip could not be made. The ready folder is release\\DemoTrainer.")
execFileSync(tar, ['-a', '-c', '-f', zip, '-C', release, 'DemoTrainer'], { stdio: 'inherit', windowsHide: true })
const mb = (n) => `${Math.round(n / 1024 / 1024)} MB`
const folderSize = files.reduce((sum, f) => sum + statSync(f).size, 0)
console.log(`✔ Made release\\DemoTrainer-portable.zip (${mb(statSync(zip).size)}; ${mb(folderSize)} when unzipped)`)
