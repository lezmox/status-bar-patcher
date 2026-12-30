import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, test } from 'orca/testing'
import { apply, patchFiles, remove, status } from './patch'

const METER =
  'function us(e){let t=I.c(17),{usedPercent:n,display:r,tone:i,className:a,trackClassName:o}=e;' + 'x();'.repeat(300) + 'return $.jsx(`span`,{"data-usage-bar":!0})}' +
  'function ri(e){let t=m(e);return t>=90?`urgent`:`healthy`}var ai=`p`,ii={healthy:`g`,warning:`y`,urgent:`r`};function si(e,t=`health`){return t===`plain`?ai:ii[ri(e)]}export{us as t};'
const imp = 'import{t as w}from"./usage-meter-A.js";'
const FILES: Record<string, string> = {
  'usage-meter-A.js': METER,
  'details-A.js': `${imp}function a(n,t,O){return t[1]!==n.usedPercent?(O=$.jsx(w,{usedPercent:n.usedPercent,display:s,tone:D}),t[1]=n.usedPercent):O=t[2],O}`,
  'roster-A.js': `${imp}function a(n,t,i,l){return t[2]!==i||t[3]!==n.window.usedPercent?(l=$.jsx(w,{usedPercent:n.window.usedPercent}),t[3]=1):l=t[4],l}function b(c,t,r,h){return t[38]!==r||t[39]!==c.window.usedPercent?(h=$.jsx(w,{usedPercent:c.window.usedPercent}),t[39]=1):h=t[40],h}var d=v=>$.jsx(w,{usedPercent:v.window.usedPercent,tone:\`health\`,className:\`h\`});`,
  'bar-A.js': `${imp}var a=M=>Q.jsx(w,{usedPercent:b(M.window.usedPercent),display:a,className:\`h-[6px] *:bg-muted-foreground\`});`,
  'other-A.js': 'var x=1;'
}
// Orca from 1.4.326: rounding and the limits are imported, and only used elsewhere in the file.
const NEW = { ...FILES, 'usage-meter-A.js': METER.replace(/function ri\(e\)\{.*?\}var/, 'function la(e){return m(e.usedPercent)>=80&&e.resetsAt!=null}var').replace('ii[ri(e)]', 'ii[L(e)]') }
// Orca from 1.4.327: its short names equal the ones in bar.js.
const CLASH = { ...NEW, 'usage-meter-A.js': NEW['usage-meter-A.js'].replace('return m(e.used', 'return u(e.used').replace('function si(', 'function S(').replaceAll('$.jsx', 'r.jsx') }
let made: string[] = []
const folder = () => (made.push(mkdtempSync(join(tmpdir(), 'sbp-'))), made.at(-1)!)
afterEach(() => { made.forEach((dir) => rmSync(dir, { recursive: true, force: true })); made = [] })
const install = () => { const dir = folder(); for (const [name, text] of Object.entries(FILES)) writeFileSync(join(dir, name), text); return dir }
const contents = (dir: string) => Object.fromEntries(readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), 'utf8')]))

test('patching and removing gives back the exact original files', () => {
  const dir = install(), backup = join(folder(), 'b')
  apply(dir, backup)
  assert.equal(status(dir).state, 'patched')
  assert.match(contents(dir)['details-A.js'], /w:n,/)
  assert.match(contents(dir)['details-A.js'], /return 1\?\(O=/)
  assert.doesNotMatch(contents(dir)['bar-A.js'], /bg-muted-foreground/)
  for (const [name, text] of Object.entries(contents(dir))) assert.equal(Buffer.byteLength(text), Buffer.byteLength(FILES[name]), `${name} must keep its size`)
  assert.throws(() => apply(dir, backup), /Already/)
  remove(dir, backup)
  assert.deepEqual(contents(dir), FILES)
})
test('a changed Orca is refused and left alone', () => {
  const dir = install()
  writeFileSync(join(dir, 'bar-A.js'), 'var gone=1;')
  const before = contents(dir)
  assert.equal(status(dir).state, 'unsupported')
  assert.throws(() => apply(dir, join(folder(), 'b')), /not supported/)
  assert.deepEqual(contents(dir), before)
})
test('removing after an Orca update keeps the new files', () => {
  const dir = install(), backup = join(folder(), 'b')
  apply(dir, backup)
  writeFileSync(join(dir, 'bar-A.js'), 'var updated=1;')
  remove(dir, backup)
  assert.equal(contents(dir)['bar-A.js'], 'var updated=1;')
})
test('the bar shows the line, the colour, stripes when too fast and solid yellow when under pace', () => {
for (const [files, next] of [[FILES, 'function ri('], [NEW, 'function la('], [CLASH, 'function la(']] as const) {
  const code = patchFiles(files)['usage-meter-A.js']
  Object.assign(globalThis, { devicePixelRatio: 1.25 })
  const el = (type: string, props: any) => ({ type, props })
  const J = { jsx: el, jsxs: el }
  const us = new Function(...(files === CLASH ? ['r', 'S', 'u'] : ['$', 'si', 'm']), `${code.slice(code.indexOf('function us('), code.indexOf(next))};return us`)(J, (used: number) => (used >= 90 ? 'r' : used >= 80 ? 'y' : 'g'), Math.round)
  const draw = (usedPercent: number, share: number | null, more = {}) =>
    us({ usedPercent, display: 'remaining', w: { resetsAt: share === null ? null : Date.now() + share * 6e6, windowMinutes: 10000 }, ...more }).props.children.filter(Boolean).map((c: any) => c.props)
  // Yellow starts at the line: 54 of the 64 left is 84.4% of the fill. From 100% on, none shows.
  const yellowFrom = (...args: Parameters<typeof draw>) => Number(/#0000 ([\d.]+)%/.exec(draw(...args)[0].style.backgroundImage)?.[1])
  assert.equal(draw(36, 54).length, 2)
  assert.ok(Math.abs(yellowFrom(36, 54) - 84.4) < 0.1)
  assert.ok(yellowFrom(52, 56) >= 100)
  assert.equal(draw(36, null)[0].style.backgroundImage, false)
  assert.equal(draw(36, 54, { display: 'used' })[0].style.backgroundImage, false)
  assert.equal(draw(52, 56).length, 3)
  assert.equal(draw(0, null).length, 1)
  // Colour follows pace, not the amount left: [used, time left].
  const colors = ([[50, 53], [90, 5], [12, 100], [55, 53], [60, 64], [73, 53], [88, 34], [100, 1]] as const).map(([used, time]) => draw(used, time)[0].className.at(-1))
  assert.deepEqual(colors, ['g', 'g', 'y', 'y', 'y', 'y', 'r', 'r'])
  // No reset time, so no pace: Orca's own limits.
  assert.deepEqual([79, 80, 90].map((n) => draw(n, null)[0].className.at(-1)), ['g', 'y', 'r'])
  assert.match(draw(52, 56, { display: 'used' })[2].style.left, /^min\((44|43\.9)/)
  // Without a time window (Orca's Resource Manager) the colour limits stay Orca's own.
  assert.deepEqual([79, 80, 90].map((n) => draw(n, null, { w: undefined })[0].className.at(-1)), ['g', 'y', 'r'])
}
})
