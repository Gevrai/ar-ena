// Fails when a WebAssembly file imports anything, lacks one of our exports, or holds an instruction that Safari 15
// (iPhone 6s) doesn't know: SIMD, threads, tail calls and newer ones.
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const file = process.argv[2]
const bytes = readFileSync(file)
const module = new WebAssembly.Module(bytes)
const fail = (why) => { console.error(`${file}: ${why}`); process.exit(1) }

if (WebAssembly.Module.imports(module).length) fail('has imports')
const names = WebAssembly.Module.exports(module).map((e) => e.name)
for (const name of ['gm_open', 'gm_close', 'gm_join', 'gm_leave', 'gm_start', 'gm_lobby', 'gm_input', 'gm_step', 'gm_view',
  'gm_events', 'gm_shape', 'gm_size', 'gm_scale', 'gm_fit', 'gm_arena', 'gm_mode', 'gm_extras', 'gm_things', 'gm_scores', 'gm_told', 'gm_modes', 'gm_about', 'gm_phone', 'gm_phones', 'gm_hold', 'gm_hand', 'gm_team', 'gm_teams', 'gm_save', 'gm_load', 'gm_tune', 'blood_alloc', 'blood_free', 'memory']) {
  if (!names.includes(name)) fail(`lacks the export ${name}`)
}

let at = 8
const leb = () => { // Value modulo 2^32 is enough: only sizes and counts are used.
  let value = 0
  for (let shift = 0; ; shift += 7) {
    const b = bytes[at++]
    if (shift < 32) value |= (b & 127) << shift
    if (b < 128) return value >>> 0
  }
}

function instructions(end) {
  let count = 0
  while (at < end) {
    const start = at
    const op = bytes[at++]
    count++
    if (op === 0xfc) {
      const sub = leb()
      if (sub <= 7) continue // float to int without traps
      if (sub === 8 || sub === 10) { leb(); leb() } // memory.init, memory.copy
      else if (sub === 9 || sub === 11) leb() // data.drop, memory.fill
      else fail(`instruction fc ${sub} at ${start}`)
    } else if (op >= 0x02 && op <= 0x04) leb() // block, loop, if
    else if (op === 0x0c || op === 0x0d || op === 0x10 || (op >= 0x20 && op <= 0x24)) leb()
    else if (op === 0x0e) for (let n = leb() + 1; n > 0; n--) leb() // br_table
    else if (op === 0x11) { leb(); leb() } // call_indirect
    else if (op >= 0x28 && op <= 0x3e) { leb(); leb() } // load, store
    else if (op === 0x3f || op === 0x40 || op === 0x41 || op === 0x42) leb()
    else if (op === 0x43) at += 4
    else if (op === 0x44) at += 8
    else if (op <= 0x01 || op === 0x05 || op === 0x0b || op === 0x0f || op === 0x1a || op === 0x1b) continue
    else if (op >= 0x45 && op <= 0xc4) continue
    else fail(`instruction ${op.toString(16)} at ${start}${op === 0xfd ? ' (SIMD)' : ''}`)
  }
  if (at !== end) fail('code could not be read')
  return count
}

let total = 0
while (at < bytes.length) {
  const id = bytes[at++]
  const size = leb()
  const end = at + size
  if (id === 10) {
    for (let n = leb(); n > 0; n--) {
      const body = leb()
      const stop = at + body
      for (let groups = leb(); groups > 0; groups--) { leb(); if (leb() === 0x7b) fail('a v128 local') }
      total += instructions(stop)
    }
  }
  at = end
}
console.log(`${file}: ${bytes.length} bytes, ${gzipSync(bytes, { level: 9 }).length} gzipped, ${total} instructions, `
  + `no imports, no SIMD; ${names.join(' ')}`)
