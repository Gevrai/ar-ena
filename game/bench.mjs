// Measures web/wasm/game.wasm: time per step, rounds between bots, a fuzz of all exports.
//   node game/bench.mjs [--rounds 500] [--fuzz SECONDS] [--tune number=value,...]
//   node game/bench.mjs --svg FILE [--seed 7] [--players 4] [--from 0] [--seconds 5]     paths from above
//   node game/bench.mjs --hills 200 [--option 0,1] [--players 2,4,8] [--long 1,1.6,2.5] [--level 3]     king of the hill
//   node game/bench.mjs --same          only compares with the native build
//   --mode 1 --option 1 --long 1.6 --corner 0.5 play everything else in that mode and arena
//   node game/bench.mjs --duels 1000 [--levels 1,2,3] [--seed 0]     only a scripted player against bots of each level
// Run game/build.sh first.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'

const here = new URL('.', import.meta.url)
const args = process.argv.slice(2)
const option = (name, or) => { const i = args.indexOf(`--${name}`); return i < 0 ? or : args[i + 1] }

const x = new WebAssembly.Instance(
  new WebAssembly.Module(readFileSync(new URL('../web/wasm/game.wasm', here))), {}).exports
x.__wasm_call_ctors?.()
const take = (Type, n) => {
  const at = x.blood_alloc(n * Type.BYTES_PER_ELEMENT, 16) >>> 0
  return { at, n, get view() { return new Type(x.memory.buffer, at, n) } }
}
const out = take(Float32Array, 272)
const seen = take(Float32Array, 128 * 8)
const saved = take(Uint8Array, 1024)
const things = take(Float32Array, 48)
const points = take(Float32Array, 17)
// The mode and the arena for everything below: --mode 1 --option 1 --long 1.6 --corner 0.5
const mode = Number(option('mode', 0)), choice = Number(option('option', 0))
const long = Number(option('long', 1)), corner = Number(option('corner', 1))
const tunes = option('tune', '').split(',').filter(Boolean).map((s) => s.split('=').map(Number))

const quantile = (list, q) => {
  const s = [...list].sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN
}
const view = (h) => { if (x.gm_view(h, out.at, out.n) !== 272) throw new Error('no view'); return out.view }
const events = (h) => {
  const n = x.gm_events(h, seen.at, seen.n)
  const v = seen.view
  return Array.from({ length: n }, (_, i) => v.slice(i * 8, i * 8 + 8))
}
function fresh(seed) {
  const h = x.gm_open(seed)
  for (const [what, value] of tunes) if (!x.gm_tune(h, what, value)) throw new Error(`tune ${what}`)
  if (!x.gm_mode(h, mode, choice) || !x.gm_shape(h, long, corner)) throw new Error('mode or shape')
  return h
}
function open(seed, bots, level = 3, start = true) {
  const h = fresh(seed)
  for (let i = 0; i < bots; i++) x.gm_join(h, level)
  if (start && bots > 1 && !x.gm_start(h)) throw new Error('no start')
  return h
}

// One round of bots; `each` sees every step.
function round(seed, bots, each, level = 3) {
  const h = open(seed, bots, level)
  const r = { seconds: 0, winner: -1, falls: 0, pushed: 0, hits: 0, dashes: 0, shrunk: false, over: false }
  for (let step = 0; step < 60 * 400 && !r.over; step++) {
    x.gm_step(h, 1)
    each?.(h, step)
    if (step % 4 && !each) continue
    for (const e of events(h)) {
      if (e[0] === 1) r.hits++
      if (e[0] === 2) r.dashes++
      if (e[0] === 3) { r.falls++; if (e[2] >= 0) r.pushed++ }
      if (e[0] === 6) { r.over = true; r.winner = e[1] }
    }
    r.seconds = step / 60 - 3
  }
  r.shrunk = view(h)[4] < 1
  x.gm_close(h)
  return r
}

function timing() {
  for (const [n, lobby] of [[2], [8], [16], [16, true]]) {
    // Long shrinking and many lives keep everybody rolling.
    const ms = []
    let steps = 0
    for (let seed = 1; steps < 60000; seed++) {
      const h = open(seed, n, 3, !lobby)
      x.gm_tune(h, 14, 600)
      x.gm_step(h, 200)
      for (let k = 0; k < 20; k++) {
        const t = performance.now()
        x.gm_step(h, 60)
        ms.push((performance.now() - t) / 60)
        steps += 60
      }
      x.gm_close(h)
    }
    const h = open(1, n, 3, !lobby)
    x.gm_step(h, 300)
    const size = x.gm_save(h, saved.at, saved.n)
    x.gm_close(h)
    const us = (q) => (quantile(ms, q) * 1000).toFixed(1)
    console.log(`${n} balls${lobby ? ' in the lobby' : ''}: ${us(0.5)} µs a step, 95% ${us(0.95)} µs; saved state ${size} bytes`)
  }
}

function rounds(count) {
  console.log('bots level  rounds  seconds: 5% median 95%  shrunk  draws  falls by a hit  hits/s  dashes/s/ball  wins by slot %')
  for (const [n, level] of [[2, 3], [4, 1], [4, 2], [4, 3], [8, 3], [16, 3]]) {
    const list = Array.from({ length: count }, (_, i) => round(i * 7919 + n, n, null, level))
    const sum = (f) => list.reduce((s, r) => s + f(r), 0)
    const wins = Array(n).fill(0)
    for (const r of list) if (r.winner >= 0) wins[r.winner]++
    if (list.some((r) => !r.over)) throw new Error('a round without an end')
    const s = list.map((r) => r.seconds)
    const total = sum((r) => r.seconds)
    const pc = (v) => `${(100 * v).toFixed(0)}%`
    console.log(`${String(n).padStart(4)} ${level}  ${count}  ${[0.05, 0.5, 0.95].map((q) => quantile(s, q).toFixed(0)).join(' ')}`
      + `  ${pc(sum((r) => r.shrunk ? 1 : 0) / count)}  ${sum((r) => r.winner < 0 ? 1 : 0)}`
      + `  ${pc(sum((r) => r.pushed) / sum((r) => r.falls))}  ${(sum((r) => r.hits) / total).toFixed(1)}`
      + `  ${(sum((r) => r.dashes) / total / n).toFixed(2)}  ${wins.map((w) => (100 * w / count).toFixed(0)).join(' ')}`)
  }
}

// A scripted player against bots of one level. It sees everything `delay` seconds late and carries what it saw on by
// the speed it saw, as people do. 10 times a second it decides: back when it would come near the edge; else to the
// inner side of the nearest ball and from there against it; a dash when lined up outwards and near. Its thumb is up to
// 15 degrees off. It never jumps. Slot 0 is the player.
function person(v, delay, held, miss) {
  const arena = v[4], r = v[5], mine = v.subarray(16, 32), on = 0.8 * delay
  const at = (s, t) => [s[4] + s[7] * t, s[6] + s[9] * t]
  const [x, z] = at(mine, on), [ax, az] = at(mine, on + 0.2), far = Math.hypot(ax, az)
  const c = Math.cos(miss), n = Math.sin(miss)
  const go = (dx, dz, dash = 0) => {
    const l = Math.hypot(dx, dz) || 1
    return [(dx * c - dz * n) / l, (dx * n + dz * c) / l, dash]
  }
  if (far > arena - r) return go(-ax, -az)
  let best = Infinity, tx = 0, tz = 0
  for (let s = 32; s < 272; s += 16) {
    if (v[s + 3] !== 1) continue
    const [bx, bz] = at(v.subarray(s, s + 16), on), d = Math.hypot(bx - x, bz - z)
    if (d < best) { best = d; tx = bx; tz = bz }
  }
  if (best === Infinity) return far > 0.15 ? go(-ax, -az) : [0, 0, 0]
  const out = Math.hypot(tx, tz), dx = tx - x, dz = tz - z
  const ux = out > 0.1 ? tx / out : dx / best, uz = out > 0.1 ? tz / out : dz / best
  const good = (dx * ux + dz * uz) / (best || 1)
  if (good > 0.6 && best < 0.5 && mine[14] >= 1 && !held) return go(dx, dz, 1)
  return good > 0.2 ? go(dx, dz) : go(dx - ux * r * 3, dz - uz * r * 3)
}

// The same person on the hill: runs at it, jumps shortly before its side, keeps to its middle, and goes at whoever else
// is on it, with a dash when near and the other is on the outer side.
function climber(v, delay, held, miss) {
  const r = v[5], mine = v.subarray(16, 32), on = 0.8 * delay, t = v.things
  const at = (s, d) => [s[4] + s[7] * d, s[6] + s[9] * d]
  const [x, z] = at(mine, on), c = Math.cos(miss), n = Math.sin(miss)
  const go = (dx, dz, press = 0) => {
    const l = Math.max(1, Math.hypot(dx, dz))
    return [(dx * c - dz * n) / l, (dx * n + dz * c) / l, press && !held ? press : 0]
  }
  const next = t.length > 12 && t[1] === 4 ? 12 : 0, hx = t[next + 2], hz = t[next + 4], half = t[5], top = t[6] * 2
  const [ax, az] = at(mine, on + 0.2)
  if (Math.hypot(ax, az) > v[4] - r && Math.abs(az) > v[8] - r || Math.abs(ax) > v[4] - r) return go((hx - ax) * 9, (hz - az) * 9)
  const far = Math.hypot(hx - x, hz - z), up = mine[5] > top + r * 0.9 && far < half
  if (!up) {
    const inward = (mine[7] * (hx - x) + mine[9] * (hz - z)) / (far || 1)
    return go((hx - x) * 9, (hz - z) * 9, !next && far - half - r < inward * 0.15 + 0.02 && far > half ? 2 : 0)
  }
  let best = Infinity, tx = 0, tz = 0
  for (let s = 32; s < 272; s += 16) {
    if (v[s + 3] !== 1 || v[s + 5] < top + r * 0.9) continue
    const [bx, bz] = at(v.subarray(s, s + 16), on), d = Math.hypot(bx - x, bz - z)
    if (Math.hypot(bx - hx, bz - hz) < half && d < best) { best = d; tx = bx; tz = bz }
  }
  if (best === Infinity || Math.hypot(ax - hx, az - hz) > half * 0.8) return go((hx - ax) * 6, (hz - az) * 6)
  const outer = (tx - x) * (tx - hx) + (tz - z) * (tz - hz) > 0
  return go((tx - x) * 9, (tz - z) * 9, outer && mine[14] >= 1 ? 1 : 0)
}

function duel(level, bots, delay, count) {
  const late = Math.round(delay * 20), from = Number(option('seed', 0)), length = []
  let wins = 0
  for (let k = 0; k < count; k++) {
    const h = fresh((k + from) * 7919 + bots)
    x.gm_join(h, 0)
    for (let i = 0; i < bots; i++) x.gm_join(h, level)
    x.gm_start(h)
    x.gm_step(h, 180)
    const past = []
    let v, held = 0, steps = 0, chance = k + from + 1
    do {
      v = view(h).slice()
      if (mode === 1) { v.things = things.view.slice(0, 12 * x.gm_things(h, things.at, things.n)) }
      past.push(v)
      const old = past.length > late && past.shift()
      if (old && steps % 6 === 0) {
        chance = (Math.imul(chance, 1664525) + 1013904223) >>> 0
        const miss = (chance / 2 ** 31 - 1) * Math.PI / 12
        const [dx, dz, dash] = (mode === 1 ? climber : person)(old, delay, held, miss)
        x.gm_input(h, 0, dx, dz, dash)
        held = dash
      }
      x.gm_step(h, 3)
      steps += 3
    } while (v[1] === 2)
    if (v[3] === 0) wins++
    length.push(steps / 60)
    x.gm_close(h)
  }
  console.log(`${['', 'easy', 'medium', 'hard'][level].padEnd(6)} ${bots} ${bots > 1 ? 'bots' : 'bot '}, reaction ${delay} s: `
    + `player wins ${(100 * wins / count).toFixed(0)}% of ${count}, seconds ${[0.05, 0.5, 0.95].map((q) => quantile(length, q).toFixed(0)).join(' ')}`)
}

// How king of the hill goes with bots of mixed levels in rotation, for 2, 4 and 8 players and long arenas.
function hills(count) {
  console.log('bots long moves  seconds: 5% median 95%  by limit  held contested empty %  changes/round  leader changes  falls/min  wins by slot %')
  for (const option of option_list('option', [0, 1])) for (const n of option_list('players', [2, 4, 8])) for (const l of option_list('long', [1, 1.6, 2.5])) {
    const seconds = [], wins = Array(n).fill(0), share = [0, 0, 0], sum = { taken: 0, falls: 0, leads: 0, limit: 0, moves: 0 }
    let all = 0
    for (let k = 0; k < count; k++) {
      const h = x.gm_open(k * 7919 + n)
      for (const [what, value] of tunes) x.gm_tune(h, what, value)
      x.gm_mode(h, 1, option)
      x.gm_shape(h, l, corner)
      const level = Number(args[args.indexOf('--level') + 1]) || 1 + k % 3
      for (let i = 0; i < n; i++) x.gm_join(h, level)
      x.gm_start(h)
      x.gm_step(h, 180)
      let steps = 0, leader = -1, over = false
      while (!over) {
        x.gm_step(h, 6)
        steps += 6
        x.gm_things(h, things.at, things.n)
        const state = things.view[1]
        share[state === 1 ? 0 : state === 2 ? 1 : 2]++
        x.gm_scores(h, points.at, points.n)
        const p = points.view.slice(0, n), top = p.indexOf(Math.max(...p))
        if (p[top] > 0 && p.filter((v) => v === p[top]).length === 1 && top !== leader) { if (leader >= 0) sum.leads++; leader = top }
        for (const e of events(h)) {
          if (e[0] === 3) sum.falls++
          if (e[0] === 10) sum.taken++
          if (e[0] === 14) sum.moves++
          if (e[0] === 6) { over = true; if (e[1] >= 0) { wins[e[1]]++; if (points.view[e[1]] >= points.view[16]) sum.limit++ } }
        }
      }
      seconds.push(steps / 60)
      all += steps / 60
      x.gm_close(h)
    }
    const whole = share[0] + share[1] + share[2]
    console.log(`${String(n).padStart(4)} ${l} ${option ? (sum.moves / count).toFixed(1) : 'still'}  ${[0.05, 0.5, 0.95].map((q) => quantile(seconds, q).toFixed(0)).join(' ')}  ${(100 * sum.limit / count).toFixed(0)}%`
      + `  ${share.map((s) => (100 * s / whole).toFixed(0)).join(' ')}  ${(sum.taken / count).toFixed(1)}  ${(sum.leads / count).toFixed(1)}`
      + `  ${(60 * sum.falls / all).toFixed(1)}  ${wins.map((w) => (100 * w / count).toFixed(0)).join(' ')}`)
  }
}
function option_list(name, or) { return args.includes(`--${name}`) ? option(name).split(',').map(Number) : or }

function duels(count, levels) {
  for (const level of levels) {
    duel(level, 1, 0.25, count)
    duel(level, 3, 0.25, count)
    duel(level, 1, 0.1, count)
  }
}

// Calls everything in random order with values from good to absurd. A trap throws by itself.
function fuzz(seconds) {
  let c = 12345
  const rnd = (n) => { c ^= c << 13; c ^= c >>> 17; c ^= c << 5; return (c >>> 0) % n }
  const wild = [NaN, Infinity, -Infinity, 0, -0, 1e38, -1e38, 1e-40, 1, -1, 0.5, 4294967295, -5]
  const number = () => (rnd(4) ? rnd(2001) / 1000 - 1 : wild[rnd(wild.length)])
  const handles = []
  let calls = 0, loaded = 0, refused = 0
  const end = performance.now() + seconds * 1000
  while (performance.now() < end) {
    if (handles.length < 6) handles.push(x.gm_open(rnd(2 ** 32)))
    const h = rnd(50) ? handles[rnd(handles.length)] : BigInt(rnd(100000)) * 7919n
    calls++
    const what = rnd(100)
    if (what < 8) x.gm_join(h, rnd(9) ? rnd(4) : rnd(2 ** 32))
    else if (what < 11) x.gm_leave(h, rnd(3) ? rnd(16) : rnd(2 ** 32))
    else if (what < 14) x.gm_start(h)
    else if (what < 15) x.gm_lobby(h)
    else if (what < 45) x.gm_input(h, rnd(20), number(), number(), rnd(4))
    else if (what < 75) x.gm_step(h, rnd(60) ? rnd(200) : rnd(2 ** 32))
    else if (what < 80) x.gm_events(h, seen.at, rnd(2) ? seen.n : rnd(20))
    else if (what < 83) x.gm_tune(h, rnd(3) ? rnd(25) : rnd(4) ? 100 + rnd(9) : rnd(2 ** 32), rnd(2) ? number() * 5 : rnd(3) ? number() : rnd(130))
    else if (what < 85) x.gm_mode(h, rnd(3), rnd(3))
    else if (what < 87) x.gm_shape(h, rnd(4) ? 1 + rnd(2001) / 1000 : number() * 3, rnd(4) ? 0.1 + rnd(901) / 1000 : number())
    else if (what < 98) {
      // A state with a few bytes changed goes into another game.
      const n = x.gm_save(h, saved.at, saved.n)
      const v = saved.view
      for (let k = rnd(4); k > 0; k--) v[rnd(Math.max(n, 1))] = rnd(256)
      const other = handles[rnd(handles.length)]
      if (x.gm_load(other, saved.at, rnd(8) ? n : rnd(1024))) loaded++
      else refused++
    } else if (what < 99 && rnd(4) === 0) x.gm_close(handles.splice(rnd(handles.length), 1)[0])
    if (x.gm_view(h, out.at, out.n)) {
      const v = out.view
      const count = x.gm_things(h, things.at, things.n), solid = things.view
      if (x.gm_scores(h, points.at, points.n) !== 17) throw new Error('no scores')
      for (let i = 0; i < count * 12; i++) if (!Number.isFinite(solid[i])) throw new Error(`thing value ${i} is ${solid[i]}`)
      for (let i = 0; i < 17; i++) if (!(points.view[i] >= 0)) throw new Error(`score ${i} is ${points.view[i]}`)
      const [hx, hz, r] = [v[4], v[8], v[9]]
      const beyond = (px, pz) => { const a = Math.abs(px) - hx + r, b = Math.abs(pz) - hz + r; return a > 0 && b > 0 ? Math.hypot(a, b) - r : Math.max(a, b) - r }
      for (let i = 0; i < 272; i++) if (!Number.isFinite(v[i])) throw new Error(`value ${i} is ${v[i]}`)
      for (let s = 16; s < 272; s += 16) {
        // Nobody on or in play may be inside the platform.
        if (v[s] && v[s + 3] === 1 && beyond(v[s + 4], v[s + 6]) < -0.01 && v[s + 5] < 0) {
          throw new Error(`slot ${s / 16 - 1} is below the platform`)
        }
        if (v[1] === 0 && (v[s + 3] === 2 || beyond(v[s + 4], v[s + 6]) > 0.001)) {
          throw new Error(`slot ${s / 16 - 1} got out of the lobby`)
        }
      }
    }
  }
  console.log(`fuzz: ${calls} calls in ${seconds} s, ${loaded} changed states taken, ${refused} refused, `
    + `no trap, every number finite, memory ${(x.memory.buffer.byteLength / 1048576).toFixed(1)} MB`)
}

// The same play as in core/sumo_tests.blood, whose numbers come from the native build.
function same() {
  const text = readFileSync(new URL('core/sumo_tests.blood', here), 'utf8')
  const want = [...text.matchAll(/Same \{ seed: (\d+), people: (\d+), bots: (\d+), sum: (\d+), round: (\d+) \}/g)].map((m) => m.slice(1).map(Number))
  if (!want.length) throw new Error('no numbers in sumo_tests.blood')
  for (const [seed, people, bots, sum, round] of want) {
    const h = x.gm_open(seed)
    for (let i = 0; i < people + bots; i++) x.gm_join(h, i < people ? 0 : 1 + i % 3)
    x.gm_start(h)
    let c = seed, hash = 2166136261, first = hash, open = true
    for (let k = 0; k < 4000; k++) {
      c = (Math.imul(c, 1664525) + 1013904223) >>> 0
      if (people) x.gm_input(h, k % people, ((c >>> 8) % 255 - 127) / 127, ((c >>> 16) % 255 - 127) / 127, c >>> 30)
      if (k % 900 === 899) x.gm_start(h)
      x.gm_step(h, 1)
      const n = x.gm_save(h, saved.at, saved.n)
      const v = saved.view
      for (let i = 0; i < n; i++) {
        if (i >= 21 && i < 26) continue
        hash = Math.imul(hash ^ (i ? v[i] : 4), 16777619) >>> 0
        if (open && i) first = Math.imul(first ^ v[i], 16777619) >>> 0
      }
      if (v[1] === 3) open = false
    }
    x.gm_close(h)
    console.log(`native and wasm, seed ${seed}, ${people} people and ${bots} bots: ${hash === sum && first === round ? 'same' : `DIFFERENT, wasm ${hash}, round ${first}`}`)
    if (hash !== sum || first !== round) process.exitCode = 1
  }
}

// The LongPlay lines of all test files, the same way.
function longPlays() {
  for (const file of readdirSync(new URL('core/', here)).filter((f) => f.endsWith('_tests.blood'))) {
    const text = readFileSync(new URL(`core/${file}`, here), 'utf8')
    for (const m of text.matchAll(/LongPlay \{ mode: (\S+), option: (\S+), long: (\S+), corner: (\S+), people: (\d+), bots: (\d+), sum: (\d+) \}/g)) {
      const [id, choice, l, r, people, bots, sum] = m.slice(1).map(Number)
      const h = x.gm_open(bots)
      if (!x.gm_mode(h, id, choice) || !x.gm_shape(h, l, r)) throw new Error('mode or shape')
      for (let i = 0; i < people + bots; i++) x.gm_join(h, i < people ? 0 : 1 + i % 3)
      let c = bots, hash = 2166136261
      for (let k = 0; k < 4000; k++) {
        c = (Math.imul(c, 1664525) + 1013904223) >>> 0
        if (people) x.gm_input(h, k % people, ((c >>> 8) % 255 - 127) / 127, ((c >>> 16) % 255 - 127) / 127, c >>> 30)
        if (k % 900 === 100) x.gm_start(h)
        x.gm_step(h, 1)
        const n = x.gm_save(h, saved.at, saved.n), v = saved.view
        for (let i = 0; i < n; i++) hash = Math.imul(hash ^ v[i], 16777619) >>> 0
      }
      x.gm_close(h)
      console.log(`native and wasm, mode ${id}.${choice} on ${l} ${r}, ${people} people and ${bots} bots: ${hash === sum ? 'same' : `DIFFERENT, wasm ${hash}`}`)
      if (hash !== sum) process.exitCode = 1
    }
  }
}

// Six pictures of a few seconds each; balls are drawn at the end of their time.
function svg(file, seed, players, from, each) {
  const colors = ['#0ff', '#f0f', '#fd0', '#4f6', '#f64', '#68f', '#fff', '#f8a']
  const panels = Array.from({ length: 6 }, () => ({ paths: [], marks: [], balls: [], arena: 1 }))
  const last = Array(players).fill(null)
  let radius = 0
  const r = round(seed, players, (h, step) => {
    const at = step / 60 - 3 - from
    const panel = panels[Math.floor(at / each)]
    if (at < 0 || !panel) return
    const v = view(h)
    radius = v[5]
    panel.arena = v[4]
    panel.balls = []
    for (let i = 0; i < players; i++) {
      const s = v.slice(16 + i * 16, 32 + i * 16)
      if (!(s[3] === 1 || s[3] === 4 || (s[3] === 2 && s[5] > -0.6))) { last[i] = null; continue }
      const x = s[4] * 100, y = s[6] * 100, color = colors[i % 8]
      if (last[i]?.panel !== panel) {
        last[i] = { panel, points: [], dash: 1 }
        panel.paths.push({ color, points: last[i].points })
      }
      last[i].points.push(`${x.toFixed(1)},${y.toFixed(1)}`)
      if (step % 12 === 0) panel.marks.push(`<circle cx="${x}" cy="${y}" r="1.3" fill="${color}"/>`)
      if (s[14] < last[i].dash) panel.marks.push(`<circle cx="${x}" cy="${y}" r="4" fill="none" stroke="${color}"/>`)
      last[i].dash = s[14]
      panel.balls.push(`<circle cx="${x}" cy="${y}" r="${radius * 100}" fill="${color}" fill-opacity="0.25" stroke="${color}"/>`)
    }
  })
  const drawn = panels.map((p, k) => `<g transform="translate(${140 + 280 * (k % 3)} ${150 + 290 * Math.floor(k / 3)})">
<circle r="100" fill="none" stroke="#446"/><circle r="${p.arena * 100}" fill="#1a1a30" stroke="#88f"/>
${p.paths.map((l) => `<polyline points="${l.points.join(' ')}" fill="none" stroke="${l.color}" stroke-width="1.2"/>`).join('')}
${p.marks.join('')}${p.balls.join('')}
<text x="-130" y="-125" fill="#ccc" font-size="12">${from + k * each} to ${from + (k + 1) * each} s</text></g>`)
  writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 620" width="1260" height="930" font-family="sans-serif">
<rect width="840" height="620" fill="#0a0a14"/>${drawn.join('\n')}
<text x="10" y="605" fill="#ccc" font-size="12">Seed ${seed}: ${r.seconds.toFixed(0)} s, ${r.falls} falls, ${r.hits} hits. A dot every 0.2 s, a ring where a dash starts.</text></svg>`)
  console.log(JSON.stringify(r))
}

if (option('svg')) svg(option('svg'), Number(option('seed', 7)), Number(option('players', 4)),
  Number(option('from', 0)), Number(option('seconds', 5)))
else if (option('hills')) hills(Number(option('hills')))
else if (option('duels')) duels(Number(option('duels')), option('levels', '1,2,3').split(',').map(Number))
else if (args.includes('--same')) { same(); longPlays() }
else if (args.includes('--only-fuzz')) fuzz(Number(option('fuzz', 15)))
else {
  if (!tunes.length) { same(); longPlays() }
  timing()
  rounds(Number(option('rounds', 500)))
  duels(100, [1, 2, 3])
  fuzz(Number(option('fuzz', 15)))
}
