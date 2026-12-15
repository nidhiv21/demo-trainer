/** Splits a Windows PATH value into folders, dropping blanks, quotes and repeats. */
export function pathEnvDirs(pathEnv: string): string[] {
  const seen = new Set<string>()
  const dirs: string[] = []
  for (const part of pathEnv.split(';')) {
    const dir = part.trim().replace(/^"(.*)"$/, '$1').trim()
    if (!dir) continue
    const key = dir.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    dirs.push(dir)
  }
  return dirs
}
