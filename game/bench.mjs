// Measures the WebAssembly build of the core. It knows no minigame: names and limits come from `gm_modes` and `gm_about`,
// and what only one of them needs stands in bench/<key>.mjs. Run game/build.sh first.
//   node game/bench.mjs                 native against wasm, then every minigame in short, and a fuzz
//   node game/bench.mjs --mode KEY      one minigame (key or number): rounds between bots, length, wins by slot, time, fuzz
//     [--rounds 100] [--players 2,8] [--option 0,1] [--level 3 (else mixed)] [--long 1.6 --corner 0.5 (else its own)]
//     [--x 60 --y 40 --scale 1 (an arena of a size instead, in cm)]
//     [--tune number=value,...] [--fuzz SECONDS]
//   node game/bench.mjs --mode KEY --duels 1000 [--levels 1,2,3] [--seed 0]     a scripted player against bots
//   node game/bench.mjs --mode KEY --svg FILE [--seed 7] [--players 4] [--from 0] [--seconds 5]     paths from above
//   node game/bench.mjs --same          only compares with the native build
//   node game/bench.mjs --only-fuzz [--fuzz 15]
//   --wasm FILE takes another build
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

const here = new URL('.', import.meta.url)
const args = process.argv.slice(2)
const option = (name, or) => { const i = args.indexOf(`--${name}`); return i < 0 ? or : args[i + 1] }

const x = new WebAssembly.Instance(
  new WebAssembly.Module(readFileSync(option('wasm') ? resolve(option('wasm')) : new URL('../web/wasm/game.wasm', here))), {}).exports
x.__wasm_call_ctors?.()
const take = (Type, n) => {
  const at = x.blood_alloc(n * Type.BYTES_PER_ELEMENT, 16) >>> 0
  return { at, n, get view() { return new Type(x.memory.buffer, at, n) } }
}
const out = take(Float32Array, 272)
const seen = take(Float32Array, 128 * 8)
const saved = take(Uint8Array, 2048)
const things = take(Float32Array, 48 * 12)
const phones = take(Float32Array, 96)
const teams = take(Uint32Array, 16)
const points_ = take(Float32Array, 17)

// What there is.
const abouts = new Map(), numbers = take(Uint32Array, 32)
for (const id of numbers.view.slice(0, x.gm_modes(numbers.at, 32))) {
  const n = x.gm_about(id, saved.at, saved.n)
  if (!n) throw new Error(`minigame ${id} tells nothing`)
  const about = JSON.parse(Buffer.from(saved.view.slice(0, n)).toString())
  if (about.mode !== id) throw new Error(`minigame ${id} calls itself ${about.mode}`)
  abouts.set(id, about)
}
const chosen = option('mode')
const about = chosen === undefined ? [...abouts.values()][0] : [...abouts.values()].find((a) => a.key === chosen || String(a.mode) === chosen)
if (!about) throw new Error(`no minigame ${chosen}; there are ${[...abouts.values()].map((a) => a.key).join(' ')}`)
const choice = Number(option('option', 0))
const long = Number(option('long', about.long)), corner = Number(option('corner', about.corner))
const size = option('x') && [option('x'), option('y'), option('scale', 1)].map(Number)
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
function fresh(seed, a = about, o = choice) {
  const h = x.gm_open(seed)
  for (const [what, value] of tunes) if (!x.gm_tune(h, what, value)) throw new Error(`tune ${what}`)
  if (!x.gm_mode(h, a.mode, o) || !(size ? x.gm_size(h, ...size, a === about ? corner : a.corner) : a === about ? x.gm_shape(h, long, corner) : x.gm_shape(h, a.long, a.corner))) throw new Error('mode or shape')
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
  x.gm_arena(h, points_.at, 5)
  r.shrunk = view(h)[4] < points_.view[2]
  x.gm_close(h)
  return r
}

function duel(player, level, bots, delay, count) {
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
      v.things = things.view.slice(0, 12 * x.gm_things(h, things.at, things.n))
      past.push(v)
      const old = past.length > late && past.shift()
      if (old && steps % 6 === 0) {
        chance = (Math.imul(chance, 1664525) + 1013904223) >>> 0
        const miss = (chance / 2 ** 31 - 1) * Math.PI / 12
        const [dx, dz, dash] = player(old, delay, held, miss)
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

function option_list(name, or) { return args.includes(`--${name}`) ? option(name).split(',').map(Number) : or }

// Two teams where the minigame has them.
function fill(h, a, n, level) {
  for (let i = 0; i < n; i++) { x.gm_join(h, level || 1 + i % 3); if (a.teams) x.gm_team(h, i, 1 + i % 2) }
}

// What every minigame has to show: rounds between bots for 2 to 16 of them.
function rounds(a, count) {
  console.log(`\n${a.name} (${a.key}, ${a.mode}): ${count} rounds or series each, levels ${option('level') ?? 'mixed'}`)
  console.log('bots option  seconds: 5% median 95%  no winner  points of the winner  falls/min  events/min by kind  wins by slot %')
  const level = Number(option('level', 0))
  const sizes = option_list('players', [2, 4, 8, 16]).filter((n) => n >= a.least && n <= a.most)
  if (!sizes.length) sizes.push(a.least)
  for (const o of option_list('option', Array.from({ length: a.options.length + 1 }, (_, i) => i))) for (const n of sizes) {
    const seconds = [], wins = Array(n).fill(0), kinds = new Map(), points = []
    let all = 0, none = 0
    for (let k = 0; k < count; k++) {
      const h = fresh(k * 7919 + n, a, o)
      // Levels go round, so that no slot always has the best bot.
      for (let i = 0; i < n; i++) { x.gm_join(h, level || 1 + (i + k) % 3); if (a.teams) x.gm_team(h, i, 1 + i % 2) }
      if (!x.gm_start(h)) throw new Error(`no start with ${n}`)
      let steps = 0, over = false
      while (!over) {
        x.gm_step(h, 6)
        steps += 6
        if (steps > 60 * 400 * 16) throw new Error('a round without an end')
        for (const e of events(h)) {
          kinds.set(e[0], (kinds.get(e[0]) ?? 0) + 1)
          if (e[0] !== 6) continue
          over = true
          if (e[1] >= 0) wins[e[1]]++; else none++
          x.gm_scores(h, points_.at, points_.n)
          points.push(Math.max(...points_.view.slice(0, n)))
        }
      }
      // Without the countdowns.
      seconds.push(steps / 60 - 3 * Math.max(1, view(h)[13]))
      all += steps / 3600
      x.gm_close(h)
    }
    const often = [...kinds].filter(([k]) => ![3, 4, 5, 6, 7, 9].includes(k)).sort((p, q) => p[0] - q[0]).map(([k, c]) => `${k}:${(c / all).toFixed(1)}`)
    console.log(`${String(n).padStart(4)} ${o}  ${[0.05, 0.5, 0.95].map((q) => quantile(seconds, q).toFixed(0)).join(' ')}  ${none}`
      + `  ${quantile(points, 0.5).toFixed(0)}  ${((kinds.get(3) ?? 0) / all).toFixed(1)}  ${often.join(' ')}`
      + `  ${wins.map((w) => (100 * w / count).toFixed(0)).join(' ')}`)
  }
}

// Time of a step in the middle of a round, and the size of a save.
function timing(a) {
  for (const n of [2, 8, 16].filter((n) => n >= a.least && n <= a.most)) for (const lobby of n === 16 ? [false, true] : [false]) {
    const us = []
    let most = 0
    for (let seed = 1; us.length < 300; seed++) {
      const h = fresh(seed, a)
      fill(h, a, n, 3)
      if (!lobby) x.gm_start(h)
      x.gm_step(h, 200)
      for (let k = 0; k < 20; k++) {
        const t = performance.now()
        x.gm_step(h, 60)
        us.push((performance.now() - t) / 60 * 1000)
        most = Math.max(most, x.gm_save(h, saved.at, saved.n))
      }
      x.gm_close(h)
    }
    console.log(`${n} balls${lobby ? ' in the lobby' : ''}: ${quantile(us, 0.5).toFixed(1)} µs a step, 95% ${quantile(us, 0.95).toFixed(1)} µs; largest save ${most} bytes`)
  }
}

// With the player of bench/<key>.mjs.
function duels(own, count, levels) {
  if (!own.player) { console.log(`no scripted player in bench/${about.key}.mjs`); return }
  for (const level of levels) {
    duel(own.player, level, 1, 0.25, count)
    duel(own.player, level, 3, 0.25, count)
    duel(own.player, level, 1, 0.1, count)
  }
}

// Calls everything in random order with values from good to absurd. A trap throws by itself.
function fuzz(seconds) {
  let c = 12345
  const rnd = (n) => { c ^= c << 13; c ^= c >>> 17; c ^= c << 5; return (c >>> 0) % n }
  const wild = [NaN, Infinity, -Infinity, 0, -0, 1e38, -1e38, 1e-40, 1, -1, 0.5, 4294967295, -5]
  const number = () => (rnd(4) ? rnd(2001) / 1000 - 1 : wild[rnd(wild.length)])
  const handles = []
  const ids = [...abouts.keys()]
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
    else if (what < 45) x.gm_input(h, rnd(20), number(), number(), rnd(32))
    else if (what < 75) x.gm_step(h, rnd(60) ? rnd(200) : rnd(2 ** 32))
    else if (what < 80) x.gm_events(h, seen.at, rnd(2) ? seen.n : rnd(20))
    else if (what < 83) x.gm_tune(h, rnd(3) ? rnd(25) : rnd(4) ? 100 * ids[rnd(ids.length)] + rnd(9) : rnd(2 ** 32), rnd(2) ? number() * 5 : rnd(3) ? number() : rnd(130))
    else if (what < 85) x.gm_mode(h, rnd(3) ? ids[rnd(ids.length)] : rnd(40), rnd(3))
    else if (what < 86) x.gm_team(h, rnd(18), rnd(4))
    else if (what < 90) x.gm_phone(h, rnd(18), number() * 4, 1 + number(), number() * 4, number(), number(), number())
    else if (what < 92) x.gm_shape(h, rnd(4) ? 1 + rnd(2001) / 1000 : number() * 3, rnd(4) ? 0.1 + rnd(901) / 1000 : number())
    else if (what < 94) x.gm_size(h, ...[0, 1].map(() => rnd(9) ? 12 + rnd(139) : number() * 200), rnd(9) ? 0.5 + rnd(26) / 10 : number(), rnd(4) ? 0.1 + rnd(901) / 1000 : number())
    else if (what < 98) {
      // A state with a few bytes changed goes into another game.
      const n = x.gm_save(h, saved.at, saved.n)
      const v = saved.view
      for (let k = rnd(4); k > 0; k--) v[rnd(Math.max(n, 1))] = rnd(256)
      const other = handles[rnd(handles.length)]
      if (x.gm_load(other, saved.at, rnd(8) ? n : rnd(2048))) loaded++
      else refused++
    } else if (what < 99 && rnd(4) === 0) x.gm_close(handles.splice(rnd(handles.length), 1)[0])
    if (x.gm_view(h, out.at, out.n)) {
      const v = out.view
      const count = x.gm_things(h, things.at, things.n), solid = things.view
      if (x.gm_phones(h, phones.at, 96) !== 96 || x.gm_teams(h, teams.at, 16) !== 16) throw new Error('no phones or teams')
      if (!phones.view.every(Number.isFinite) || !teams.view.every((t) => t <= 2)) throw new Error('phones or teams')
      if (x.gm_scores(h, points_.at, points_.n) !== 17) throw new Error('no scores')
      for (let i = 0; i < count * 12; i++) if (!Number.isFinite(solid[i])) throw new Error(`thing value ${i} is ${solid[i]}`)
      for (let i = 0; i < 17; i++) if (!(points_.view[i] >= 0)) throw new Error(`score ${i} is ${points_.view[i]}`)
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

const testFiles = () => readdirSync(new URL('core/', here)).filter((f) => f.endsWith('_tests.blood')).map((f) => readFileSync(new URL(`core/${f}`, here), 'utf8'))

// The `Same` lines of the test files, whose numbers come from the native build.
function same() {
  const want = testFiles().flatMap((text) => [...text.matchAll(/Same \{ seed: (\d+), people: (\d+), bots: (\d+), sum: (\d+), round: (\d+) \}/g)].map((m) => m.slice(1).map(Number)))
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
        hash = Math.imul(hash ^ v[i], 16777619) >>> 0
        if (open && i) first = Math.imul(first ^ v[i], 16777619) >>> 0
      }
      if (v[1] === 3) open = false
    }
    x.gm_close(h)
    console.log(`native and wasm, seed ${seed}, ${people} people and ${bots} bots: ${hash === sum && first === round ? 'same' : `DIFFERENT, wasm ${hash}, round ${first}`}`)
    if (hash !== sum || first !== round) process.exitCode = 1
  }
}

// The LongPlay and SizePlay lines of all test files, the same way.
function longPlays() {
  for (const text of testFiles()) {
    for (const m of text.matchAll(/(?:check_extras\((\d), )?(?:LongPlay \{ mode: (\S+), option: (\S+), long|SizePlay \{ mode: (\S+), option: (\S+), x: (\S+), y: (\S+), scale): (\S+), corner: (\S+), people: (\d+), bots: (\d+), sum: (\d+) \}/g)) {
      const [id, choice, ...on] = m.slice(2, -3).filter(Boolean).map((v) => parseFloat(v)), [people, bots, sum] = m.slice(-3).map(Number)
      if (!abouts.has(id)) { console.log(`minigame ${id} isn't in this build`); process.exitCode = 1; continue }
      const h = x.gm_open(bots), throws = abouts.get(id).controls.includes('throw')
      if (!x.gm_mode(h, id, choice) || !(on.length > 2 ? x.gm_size(h, ...on) : x.gm_shape(h, ...on))) throw new Error('mode or shape')
      if (m[1]) x.gm_extras(h, +m[1])
      for (let i = 0; i < people + bots; i++) x.gm_join(h, i < people ? 0 : 1 + i % 3)
      let c = bots, hash = 2166136261
      for (let k = 0; k < 4000; k++) {
        c = (Math.imul(c, 1664525) + 1013904223) >>> 0
        const right = ((c >>> 8) % 255 - 127) / 127, down = ((c >>> 16) % 255 - 127) / 127
        if (people && throws) x.gm_phone(h, k % people, 3, 1.5, right, -1, -0.5, down)
        if (people) x.gm_input(h, k % people, right, down, c >>> 30 | (throws ? (k >> 5 & 1) * 4 : 0))
        if (k % 900 === 100) x.gm_start(h)
        x.gm_step(h, 1)
        const n = x.gm_save(h, saved.at, saved.n), v = saved.view
        for (let i = 0; i < n; i++) hash = Math.imul(hash ^ v[i], 16777619) >>> 0
      }
      x.gm_close(h)
      console.log(`native and wasm, mode ${id}.${choice} on ${on.join(' ')}, ${people} people and ${bots} bots: ${hash === sum ? 'same' : `DIFFERENT, wasm ${hash}`}`)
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

const ownFile = new URL(`bench/${about.key}.mjs`, here)
const own = existsSync(ownFile) ? await import(ownFile) : {}
const compare = () => { same(); longPlays() }

if (option('svg')) svg(option('svg'), Number(option('seed', 7)), Number(option('players', 4)),
  Number(option('from', 0)), Number(option('seconds', 5)))
else if (option('duels')) duels(own, Number(option('duels')), option('levels', '1,2,3').split(',').map(Number))
else if (args.includes('--same')) compare()
else if (args.includes('--only-fuzz')) fuzz(Number(option('fuzz', 15)))
else if (chosen !== undefined) {
  const count = Number(option('rounds', 100))
  rounds(about, count)
  timing(about)
  if (own.measure) own.measure({ x, fresh, events, things, points: points_, quantile, option_list, about, count })
  if (own.player) duels(own, count, [1, 2, 3])
  fuzz(Number(option('fuzz', 5)))
} else {
  if (!tunes.length) compare()
  for (const a of abouts.values()) { rounds(a, Number(option('rounds', 20))); timing(a) }
  fuzz(Number(option('fuzz', 15)))
}
