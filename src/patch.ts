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
const HEAD = new RegExp(`function (${ID})\\(e\\)\\{(?=let t=${ID}\\.c\\(\\d+\\),\\{usedPercent:${ID},display:${ID},tone:${ID},className:${ID},trackClassName:${ID}\\}=e)`)
const BAR = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'bar.js'), 'utf8')
export const ASSETS = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Programs', 'Orca', 'resources', 'app.asar.unpacked', 'out', 'renderer', 'assets')
// Outside the plugin's folder, so an update or uninstall of the plugin cannot delete the originals.
export const BACKUP = join(homedir(), '.orca-status-bar-patcher')

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const unsupported = (what: string) => new Error(`This Orca version is not supported yet: ${what}. Nothing was changed.`)

function checkSyntax(name: string, text: string): void {
  const body = text
    .replace(MARK, '')
    .replace(/^(const __vite__mapDeps=.*\n)?(?:import(?:[^"'`(;]*from)?["'`][^"'`]*["'`];)+/, '$1')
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
  // Orca renames this file, so it is found by what is in it.
  const meters = Object.keys(files).filter((name) => files[name].includes('"data-usage-bar":!0') && HEAD.test(files[name]))
  if (meters.length !== 1) throw unsupported('the usage meter file was not found')
  const meterName = meters[0]
  const meter = files[meterName]
  const head = meter.match(HEAD)
  const jsx = meter.match(new RegExp(`(${ID})\\.jsx\\(.span.,\\{"data-usage-bar"`))
  // Orca's own colour for a used percentage: yellow from 80, red from 90.
  const oldColor = meter.match(new RegExp(`function (${ID})\\(e,t=.health.\\)\\{return t===.plain.\\?`))
  // From Orca 1.4.328: yellow from 80, red only at 100, and the colour comes with a width.
  const color = oldColor ?? meter.match(new RegExp(`function (${ID})\\(e,t,n=.health.,r=!1\\)\\{if\\(!Number\\.isFinite\\(e\\)\\)return null;`))
  // Orca up to 1.4.324 rounds in this file; later versions import the function.
  const round = meter.match(new RegExp(`function ${ID}\\(e\\)\\{let t=(${ID})\\(e\\);return t>=90\\?.urgent.`)) ?? meter.match(new RegExp(`[^\\w$.](${ID})\\(e\\.usedPercent\\)>=80&&`))
  const exported = head && meter.match(new RegExp(`[{,]${head[1].replace(/\$/g, '\\$&')} as (${ID})[,}]`))
  if (!head || !jsx || !color || !round || !exported) throw unsupported('the usage bar was rewritten')
  const names: Files = { JSX: jsx[1], COLOR: color[1], ROUND: round[1] }
  // Orca's short names change with every release. Where one equals a variable in bar.js, that variable gets a free letter.
  const used = Object.values(names)
  const free = [...'ABCDEFGH'].filter((letter) => !used.includes(letter))
  const source = oldColor ? BAR : BAR.replace('COLOR(r>0?102-25*l/r:u,e.tone)', 'COLOR(r>0?124.5-50*l/r:u,0,e.tone).className')
  const bar = source.replace(/(?<![.\w$])[cdklprsuwS](?![\w$])/g, (own) => (used.includes(own) ? free[used.indexOf(own)] : own))
  // bar.js turns pace into Orca's scale: 90% of the needed usage left gives yellow, 50% gives red.
  const body = bar.replace(/\r?\n/g, '').replace(/\b(JSX|COLOR|ROUND)\b/g, (name) => names[name])
  const end = endOf(meter, head.index! + head[0].length - 1)
  // Orca 1.4.328's own bar is too short to hold ours. Its colour helper, written shorter with the same results, makes the room.
  const shorten = (text: string) =>
    text.replace(
      new RegExp(`let (${ID})=(${ID}\\(e,t\\));if\\(n===.plain.\\)return\\{tone:.plain.,width:\\1,className:(${ID})\\.plain\\};if\\((${ID}\\(e\\))\\)return\\{tone:.spent.,width:r\\?100:\\1,className:\\3\\.spent\\};let (${ID})=(${ID}\\(e\\))>=80\\?.warning.:.healthy.;return\\{tone:\\5,width:\\1,className:\\3\\[\\5\\]\\}`),
      (_, width, value, classes, spent, tone, used) =>
        `let ${tone}=n===\`plain\`?n:${spent}?\`spent\`:${used}>=80?\`warning\`:\`healthy\`;return{tone:${tone},width:r&&${tone}===\`spent\`?100:${value},className:${classes}[${tone}]}`
    )
  const out: Files = { [meterName]: `${shorten(meter.slice(0, head.index))}${MARK}${head[0]}${body}}${shorten(meter.slice(end))}` }

  const importMeter = new RegExp(`import\\{([^}]*)\\}from["'\`]\\./${meterName.replace(/[.$]/g, '\\$&')}["'\`]`)
  let calls = 0
  let total = 0
  let statusBar = 0
  for (const [name, text] of Object.entries(files)) {
    const own = text.match(importMeter)?.[1].split(',').map((part) => part.trim().split(' as ')).find(([from]) => from === exported[1])
    if (!own) continue
    const bar = (own[1] ?? own[0]).replace(/\$/g, '\\$&')
    total += [...text.matchAll(new RegExp(`jsxs?\\(${bar},`, 'g'))].length
    let next = text.replace(new RegExp(`(jsx\\(${bar},\\{usedPercent:)((?:${ID}\\()?(${ID}(?:\\.window)?)\\.usedPercent\\)?)`, 'g'), (_, start, value, window) => {
      calls++
      return `${start}${value},w:${window}`
    })
    // From Orca 1.4.328, some bars name their values differently: a row with its window in `source`, or a value taken out of its window.
    next = next.replace(new RegExp(`(jsx\\(${bar},\\{usedPercent:)(${ID})\\.used,`, 'g'), (_, start, row) => {
      calls++
      return `${start}${row}.used,w:${row}.source,`
    })
    next = next.replace(new RegExp(`(jsx\\(${bar},\\{usedPercent:)(${ID}),`, 'g'), (all, start, value, at) => {
      const window = [...next.slice(0, at).matchAll(new RegExp(`\\{usedPercent:${value.replace(/\$/g, '\\$&')}\\}=(${ID}(?:\\.window)?)`, 'g'))].at(-1)?.[1]
      if (!window) return all
      calls++
      return `${start}${value},w:${window},`
    })
    if (next === text) continue
    // The patched bar has no transition to turn off; leaving this out makes room.
    next = next.replace(/ (?:motion-reduce:)?\[&>span\]:transition-none/g, '')
    // This minimum width is for the fill, but would also widen the line.
    next = next.replace(new RegExp(`,${ID}\\([^()]*\\)>0&&.\\[&>span\\]:min-w-1.`), '')
    // Orca reuses a drawn bar until its percentage changes; the line also moves when only the reset time does.
    next = next.replace(new RegExp(`(?:${ID}\\[\\d+\\]!==[\\w$.]+\\|\\|)*${ID}\\[\\d+\\]!==[\\w$.]+\\?(?=\\(${ID}=(?:[^,;(){}]*\\?)?${ID}\\.jsx\\(${bar},)`, 'g'), '1?')
    // The default look, left out to make room.
    next = next.replace(new RegExp(`(jsx\\(${bar},\\{[^}]*?)tone:.health.,`, 'g'), '$1')
    // Our bar treats a missing look as the default one, so this shorter form makes room too.
    next = next.replace(new RegExp(`(jsx\\(${bar},\\{[^}]*?tone:${ID})\\?(.plain.):.health.`, 'g'), '$1&&$2')
    // The status bar paints its fill grey; without this the colours would not show.
    next = next.replace(new RegExp(`(jsx\\(${bar},\\{[^}]*?className:.[^\`"']*?) \\*:bg-muted-foreground`, 'g'), (_, start) => {
      statusBar++
      return start
    })
    out[name] = next
  }
  // Orca adds bars now and then. Every one must be understood, and none of the known ones may be missing.
  const expected = Math.max(total, oldColor ? 5 : 8)
  if (calls !== expected || statusBar !== 1) throw unsupported(`found ${calls} of ${expected} usage bars and ${statusBar} of 1 status bar meter`)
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
