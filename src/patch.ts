import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'

export type Status = { state: 'patched' | 'original' | 'unsupported'; detail: string }
type Files = Record<string, string>
type Backup = { files: { name: string; patched: string }[] }

const MARK = '/*sbp*/'
const ID = '[\\w$]+'
const BAR = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'bar.js'), 'utf8')
export const ASSETS = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Programs', 'Orca', 'resources', 'app.asar.unpacked', 'out', 'renderer', 'assets')
// Outside the plugin's folder, so an update or uninstall of the plugin cannot delete the originals.
export const BACKUP = join(homedir(), '.orca-status-bar-patcher')

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const unsupported = (what: string) => new Error(`This Orca version is not supported yet: ${what}. Nothing was changed.`)

function checkSyntax(name: string, text: string): void {
  const body = text
    .replace(MARK, '')
    .replace(/^(?:import(?:[^"'`(;]*from)?["'`][^"'`]*["'`];)+/, '')
    .replace(/export\{[^}]*\};?/g, '')
    .replace(/import\.meta/g, '({})')
  try {
    new Script(`(async()=>{${body}\n})`)
  } catch (error) {
    throw unsupported(`${name} would not load (${(error as Error).message})`)
  }
}

/** Orca's package records each file's size and cuts off anything longer, so a patched file must keep its size. */
function sameSize(name: string, original: string, text: string): string {
  const spare = Buffer.byteLength(original) - Buffer.byteLength(text)
  if (spare < 0) throw unsupported(`${name} has no room for the change`)
  return text + ' '.repeat(spare)
}

/** The end of the function whose body opens at `open`. */
function endOf(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    if (text[i] === '}' && --depth === 0) return i + 1
  }
  throw unsupported('the usage bar was rewritten')
}

/** The changed files, from the original ones. Pure: writes nothing. */
export function patchFiles(files: Files): Files {
  const meters = Object.keys(files).filter((name) => /^usage-meter-.*\.js$/.test(name))
  if (meters.length !== 1) throw unsupported('the usage meter file was not found')
  const meterName = meters[0]
  const meter = files[meterName]
  const head = meter.match(new RegExp(`function (${ID})\\(e\\)\\{(?=let t=${ID}\\.c\\(\\d+\\),\\{usedPercent:${ID},display:${ID},tone:${ID},className:${ID},trackClassName:${ID}\\}=e)`))
  const jsx = meter.match(new RegExp(`(${ID})\\.jsx\\(.span.,\\{"data-usage-bar"`))
  // Orca's own colour for a used percentage: yellow from 80, red from 90.
  const color = meter.match(new RegExp(`function (${ID})\\(e,t=.health.\\)\\{return t===.plain.\\?`))
  // Orca up to 1.4.324 rounds in this file; later versions import the function.
  const round = meter.match(new RegExp(`function ${ID}\\(e\\)\\{let t=(${ID})\\(e\\);return t>=90\\?.urgent.`)) ?? meter.match(new RegExp(`[^\\w$.](${ID})\\(e\\.usedPercent\\)>=80&&`))
  const exported = head && meter.match(new RegExp(`[{,]${head[1].replace(/\$/g, '\\$&')} as (${ID})[,}]`))
  if (!head || !jsx || !color || !round || !exported) throw unsupported('the usage bar was rewritten')
  const names: Files = { JSX: jsx[1], COLOR: color[1], ROUND: round[1] }
  // Orca's short names change with every release. Where one equals a variable in bar.js, that variable gets a free letter.
  const used = Object.values(names)
  const free = [...'ABCDEFGH'].filter((letter) => !used.includes(letter))
  const bar = BAR.replace(/(?<![.\w$])[cdklprsuwS](?![\w$])/g, (own) => (used.includes(own) ? free[used.indexOf(own)] : own))
  // bar.js turns pace into Orca's scale: 90% of the needed usage left gives 80 (yellow), 50% gives 90 (red).
  const body = bar.replace(/\r?\n/g, '').replace(/\b(JSX|COLOR|ROUND)\b/g, (name) => names[name])
  const end = endOf(meter, head.index! + head[0].length - 1)
  const out: Files = { [meterName]: `${meter.slice(0, head.index)}${MARK}${head[0]}${body}}${meter.slice(end)}` }

  const importMeter = new RegExp(`import\\{([^}]*)\\}from["'\`]\\./${meterName.replace(/[.$]/g, '\\$&')}["'\`]`)
  let calls = 0
  let statusBar = 0
  for (const [name, text] of Object.entries(files)) {
    const own = text.match(importMeter)?.[1].split(',').map((part) => part.trim().split(' as ')).find(([from]) => from === exported[1])
    if (!own) continue
    const bar = (own[1] ?? own[0]).replace(/\$/g, '\\$&')
    let next = text.replace(new RegExp(`(jsx\\(${bar},\\{usedPercent:)((?:${ID}\\()?(${ID}(?:\\.window)?)\\.usedPercent\\)?)`, 'g'), (_, start, value, window) => {
      calls++
      return `${start}${value},w:${window}`
    })
    if (next === text) continue
    // Orca reuses a drawn bar until its percentage changes; the line also moves when only the reset time does.
    next = next.replace(new RegExp(`(?:${ID}\\[\\d+\\]!==[\\w$.]+\\|\\|)*${ID}\\[\\d+\\]!==[\\w$.]+\\.usedPercent\\?(?=\\(${ID}=${ID}\\.jsx\\(${bar},)`, 'g'), '1?')
    // The default look, left out to make room.
    next = next.replace(new RegExp(`(jsx\\(${bar},\\{[^}]*?)tone:.health.,`, 'g'), '$1')
    // The status bar paints its fill grey; without this the colours would not show.
    next = next.replace(new RegExp(`(jsx\\(${bar},\\{[^}]*?className:.[^\`"']*?) \\*:bg-muted-foreground`, 'g'), (_, start) => {
      statusBar++
      return start
    })
    out[name] = next
  }
  if (calls !== 5 || statusBar !== 1) throw unsupported(`found ${calls} of 5 usage bars and ${statusBar} of 1 status bar meter`)
  for (const [name, text] of Object.entries(out)) {
    checkSyntax(name, text)
    out[name] = sameSize(name, files[name], text)
  }
  return out
}

function readAssets(dir: string): Files {
  if (process.platform !== 'win32') throw new Error('Only Orca on Windows is supported.')
  if (!existsSync(dir)) throw new Error(`Orca was not found at ${dir}`)
  return Object.fromEntries(readdirSync(dir).filter((name) => name.endsWith('.js')).map((name) => [name, readFileSync(join(dir, name), 'utf8')]))
}

function writeSafely(path: string, text: string): void {
  writeFileSync(`${path}.sbp-tmp`, text)
  renameSync(`${path}.sbp-tmp`, path)
}

export function status(dir = ASSETS): Status {
  try {
    const files = readAssets(dir)
    if (Object.values(files).some((text) => text.includes(MARK))) return { state: 'patched', detail: 'Orca’s usage bars are patched.' }
    patchFiles(files)
    return { state: 'original', detail: 'Orca is unpatched, and this version can be patched.' }
  } catch (error) {
    return { state: 'unsupported', detail: (error as Error).message }
  }
}

export function apply(dir = ASSETS, backup = BACKUP): void {
  const files = readAssets(dir)
  if (Object.values(files).some((text) => text.includes(MARK))) throw new Error('Already patched.')
  const patched = patchFiles(files)
  // Orca is original here, so a backup left from before an Orca update is out of date.
  rmSync(backup, { recursive: true, force: true })
  mkdirSync(backup, { recursive: true })
  for (const name of Object.keys(patched)) writeFileSync(join(backup, name), files[name])
  const list: Backup = { files: Object.entries(patched).map(([name, text]) => ({ name, patched: hash(text) })) }
  writeFileSync(join(backup, 'backup.json'), JSON.stringify(list, null, 2))
  try {
    for (const [name, text] of Object.entries(patched)) writeSafely(join(dir, name), text)
  } catch (error) {
    remove(dir, backup)
    throw error
  }
}

export function remove(dir = ASSETS, backup = BACKUP): void {
  const listPath = join(backup, 'backup.json')
  if (!existsSync(listPath)) throw new Error('No backup found, so there is nothing to restore. Reinstalling Orca also removes the patch.')
  const list = JSON.parse(readFileSync(listPath, 'utf8')) as Backup
  for (const { name, patched } of list.files) {
    const path = join(dir, name)
    // Only undo files this plugin wrote: after an Orca update they are gone or already new.
    if (existsSync(path) && hash(readFileSync(path, 'utf8')) === patched) writeSafely(path, readFileSync(join(backup, name), 'utf8'))
  }
  rmSync(backup, { recursive: true, force: true })
}
