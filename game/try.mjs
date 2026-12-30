// Proves the shared tools and the guide in a copy of the core, in build/try: with the tiny minigames of trials/ and the
// example of README.md, or without a mode.
//   node game/try.mjs                 tests, WebAssembly build, native against wasm, fuzz, a few rounds of every mode
//   node game/try.mjs --without hill  the same core without this mode: its files and its line, nothing else, go
//   node game/try.mjs --no-tests      only the rest
//   node game/try.mjs --tests         only the tests; more words after it go to `blood test`
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url)), copy = `${here}build/try/`
const args = process.argv.slice(2), at = args.indexOf('--without'), without = at < 0 ? '' : args[at + 1]
const run = (command, ...words) => {
  const r = spawnSync(command, words, { cwd: copy, stdio: 'inherit', env: words[1] === 'wasm' ? { ...process.env, BLOOD_CPU: '-mno-simd128' } : process.env })
  if (r.status !== 0) { console.error(`${command} ${words.join(' ')} failed`); process.exit(1) }
}

rmSync(copy, { recursive: true, force: true })
mkdirSync(copy, { recursive: true })
for (const name of ['sim', 'core', 'wasm', 'bench', 'workspace.blood', 'blood-lint.json', 'bench.mjs', 'check-modes.mjs', 'check-wasm.mjs']) {
  cpSync(here + name, copy + name, { recursive: true })
}
const list = `${copy}core/modes.blood`
let text = readFileSync(list, 'utf8')
if (without) {
  const files = [`bench/${without}.mjs`, ...readdirSync(`${copy}core`).filter((f) => f === `${without}.blood` || f.startsWith(`${without}_`)).map((f) => `core/${f}`)].filter((f) => existsSync(copy + f))
  const lines = text.split('\n').filter((l) => !l.includes(`=> .Some(${without}())`))
  if (!files.length || lines.length !== text.split('\n').length - 1) throw new Error(`no mode ${without}`)
  for (const f of files) rmSync(copy + f)
  text = lines.join('\n')
} else {
  // The example of the guide: every block of the README that names its file in its first line.
  for (const m of readFileSync(`${here}README.md`, 'utf8').matchAll(/```blood\n\/\/ (core\/\w+\.blood)\n([^]*?)```/g)) writeFileSync(copy + m[1], m[2])
  for (const f of readdirSync(`${here}trials`)) cpSync(`${here}trials/${f}`, `${copy}core/${f}`)
  const lines = ['26 => .Some(coins())', '28 => .Some(trial_tag())', '29 => .Some(trial_hoop())', '30 => .Some(trial_boules())', '31 => .Some(trial_dome())']
  text = text.replace('        _ => .None', `        ${lines.join('\n        ')}\n        _ => .None`)
}
writeFileSync(list, text)

const only = args.indexOf('--tests')
if (!args.includes('--no-tests')) {
  const words = only < 0 ? [] : args.slice(only + 1)
  // The other tests are the same as without the copy.
  run('blood', 'test', ...(words.length || without ? words : ['trials', 'coins', 'shape'].map((f) => `core/${f}_tests.blood`)))
}
if (only >= 0) process.exit(0)
if (!without) run('blood', 'lint')
run('node', 'check-modes.mjs')
run('blood', 'build', 'wasm', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', 'build/game.wasm')
run('node', 'check-wasm.mjs', 'build/game.wasm')
run('node', 'bench.mjs', '--wasm', 'build/game.wasm', '--same')
run('node', 'bench.mjs', '--wasm', 'build/game.wasm', '--only-fuzz', '--fuzz', '15')
if (!without) for (const mode of [26, 28, 29, 30, 31]) run('node', 'bench.mjs', '--wasm', 'build/game.wasm', '--mode', String(mode), '--rounds', '4', '--players', '2,8', '--fuzz', '2')
