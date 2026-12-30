// Minigames are separate: outside its own files a mode has exactly one line, the one in the list. Fails otherwise.
//   node game/check-modes.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs'

const here = new URL('.', import.meta.url), read = (f) => readFileSync(new URL(f, here), 'utf8')
const keys = [...read('core/modes.blood').matchAll(/^ {8}\d+ => \.Some\((\w+)\(\)\)$/gm)].map((m) => m[1])
const files = ['sim', 'core', 'wasm'].flatMap((d) => readdirSync(new URL(d, here)).filter((f) => f.endsWith('.blood')).map((f) => `${d}/${f}`))
files.push('bench.mjs', 'try.mjs', 'check-wasm.mjs', 'check-modes.mjs')
let wrong = 0
const complain = (text) => { console.error(text); wrong++ }
if (!keys.length) complain('no list of modes found in core/modes.blood')
for (const key of keys) {
  const trial = key.startsWith('trial_')
  const own = trial ? ['core/trials.blood', 'core/trials_tests.blood'] : [`core/${key}.blood`, `core/${key}_tests.blood`, ...files.filter((f) => f.startsWith(`core/${key}_`))] // and more of its own beside them
  for (const f of own) if (!existsSync(new URL(f, here))) complain(`${key} has no ${f}`)
  // The key as a word or as the beginning of one, but for kinds of things: those are shared words in capitals.
  const word = new RegExp(`\\b${key}(_|\\b)|\\b${key.toUpperCase()}_`)
  for (const f of files) {
    if (own.includes(f) || !existsSync(new URL(f, here))) continue
    read(f).split('\n').forEach((line, i) => {
      if (line.trim().startsWith('//') || line.includes(`=> .Some(${key}())`) || !word.test(line)) return
      complain(`${f}:${i + 1} names ${key}: ${line.trim()}`)
    })
  }
}
if (wrong) process.exit(1)
console.log(`${keys.length} modes, each with one line outside its files: ${keys.join(' ')}`)
