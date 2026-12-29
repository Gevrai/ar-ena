// Measures web/wasm/track.wasm on drawn pictures: time, detection rate, pose errors.
//   node track/bench.mjs [--quick] [--size 640x480] [--tag 0.05]
//   node track/bench.mjs --replay file.arr1 [--fx 600] [--tag 0.05]     a recording from a phone (docs/plan.md)
// Run track/build.sh first.
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'

const here = new URL('.', import.meta.url)
const args = process.argv.slice(2)
const option = (name, or) => { const i = args.indexOf(`--${name}`); return i < 0 ? or : args[i + 1] }

function load(url) {
  const e = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(url)), {}).exports
  e.__wasm_call_ctors?.()
  const take = (Type, n) => {
    const at = e.blood_alloc(n * Type.BYTES_PER_ELEMENT, 16) >>> 0
    return { at, n, get view() { return new Type(e.memory.buffer, at, n) } }
  }
  return { e, take }
}

const track = load(new URL('../web/wasm/track.wasm', here))
const out = track.take(Float32Array, 32)
const shown = track.take(Float32Array, 16)

const quantile = (list, q) => {
  if (!list.length) return NaN
  const s = [...list].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]
}
const cell = (x, digits, width) => (Number.isFinite(x) ? x.toFixed(digits) : '-').padStart(width)

// Matrices are table to camera, column-major. Errors: camera position in the table's frame, and the turn.
const eye = (m) => [0, 1, 2].map((i) => -(m[i * 4] * m[12] + m[i * 4 + 1] * m[13] + m[i * 4 + 2] * m[14]))
function errors(a, b) {
  const p = eye(a), q = eye(b)
  let trace = 0
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) trace += a[c * 4 + r] * b[c * 4 + r]
  return {
    mm: Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 1000,
    // How far the tracker itself is drawn from its place: what the eye sees.
    shift: Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]) * 1000,
    deg: Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) * 180 / Math.PI,
  }
}

function replay(file) {
  const bytes = readFileSync(file)
  if (bytes.toString('latin1', 0, 4) !== 'ARR1') throw new Error('not an ARR1 file')
  let at = 8 + bytes.readUInt32LE(4)
  const header = JSON.parse(bytes.toString('utf8', 8, at))
  const fx = Number(option('fx', header.fx ?? 0)), fy = option('fx') ? fx : header.fy ?? fx
  const tag = Number(option('tag', header.tag_m ?? header.tag ?? 0.05))
  console.log(JSON.stringify(header))
  const h = track.e.trk_open()
  let gray, frames = 0, found = 0, motions = 0, last = -1, lost = 0
  const ms = [], reproj = [], contrast = [], focal = [], jumps = [], tables = []
  let before, sighting
  while (at + 13 <= bytes.length) {
    const kind = bytes[at], t = bytes.readDoubleLE(at + 1), length = bytes.readUInt32LE(at + 9)
    at += 13
    if (at + length > bytes.length) break
    if (kind === 1) {
      const w = bytes.readUInt16LE(at), hh = bytes.readUInt16LE(at + 2), n = w * hh
      if (!gray || gray.n < n) gray = track.take(Uint8Array, n)
      gray.view.set(bytes.subarray(at + 4, at + 4 + n))
      const t0 = performance.now()
      const ok = track.e.trk_frame(h, gray.at, n, w, hh, fx, fy, header.cx ?? w / 2, header.cy ?? hh / 2, tag, t, out.at, 32)
      ms.push(performance.now() - t0)
      frames++
      const o = out.view
      sighting = ok ? { t, view: Float32Array.from(o.subarray(16, 32)) } : null
      if (ok) {
        found++
        reproj.push(o[9]); contrast.push(o[12]); if (o[14]) focal.push(o[14])
        last = t
      } else if (last >= 0) lost = Math.max(lost, t - last)
      if (track.e.trk_pose(h, t, shown.at, 16)) {
        const now = Float32Array.from(shown.view)
        if (before) jumps.push(errors(now, before).mm)
        before = now
      }
    } else if (kind === 2) {
      const v = []
      for (let i = 0; i < 6; i++) v.push(bytes.readFloatLE(at + i * 4))
      track.e.trk_imu(h, t, ...v)
      motions++
    } else if (kind === 3 && length === 64 && sighting?.t === t) {
      // The camera's pose in XR space, for the picture just before: gives the table's place there.
      const m = Array.from({ length: 16 }, (_, i) => bytes.readFloatLE(at + i * 4)), v = sighting.view
      tables.push(Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, j) => s + m[j * 4 + i % 4] * v[(i >> 2) * 4 + j], 0)))
    }
    at += length
  }
  console.log(`${frames} pictures, ${motions} motions, found ${(100 * found / frames).toFixed(1)}%, longest loss ${lost.toFixed(0)} ms`)
  console.log(`ms per picture: median ${cell(quantile(ms, 0.5), 2, 0)}, 95% ${cell(quantile(ms, 0.95), 2, 0)}`)
  console.log(`reprojection px: median ${cell(quantile(reproj, 0.5), 2, 0)}; contrast ${cell(quantile(contrast, 0.5), 0, 0)}; `
    + `estimated focal length ${cell(quantile(focal, 0.5), 0, 0)}`)
  console.log(`movement of the shown camera between pictures, mm: median ${cell(quantile(jumps, 0.5), 1, 0)}, `
    + `95% ${cell(quantile(jumps, 0.95), 1, 0)}, most ${cell(quantile(jumps, 1), 1, 0)}`)
  if (!tables.length) return
  const middle = [12, 13, 14].map((i) => quantile(tables.map((m) => m[i]), 0.5))
  const far = tables.map((m) => Math.hypot(...middle.map((v, i) => m[12 + i] - v)) * 1000)
  const nearest = tables[far.indexOf(Math.min(...far))], turns = tables.map((m) => errors(m, nearest).deg)
  const tilt = tables.map((m) => Math.acos(Math.min(1, m[5])) * 180 / Math.PI)
  console.log(`table in XR space, ${tables.length} sightings, mm from the middle: median ${cell(quantile(far, 0.5), 1, 0)}, `
    + `95% ${cell(quantile(far, 0.95), 1, 0)}, most ${cell(quantile(far, 1), 1, 0)}; turned, degrees: median ${cell(quantile(turns, 0.5), 1, 0)}, `
    + `95% ${cell(quantile(turns, 0.95), 1, 0)}; from level: ${cell(quantile(tilt, 0.5), 1, 0)}`)
}

const LIGHTS = {
  day: { white: 200, black: 40, frame: 20, table: 110, blur: 0.8, noise: 2 },
  'dim print': { white: 90, black: 25, frame: 45, table: 45, blur: 1, noise: 6, uneven: 0.4 },
  'dark screen': { white: 330, black: 12, frame: 3, table: 6, blur: 1.1, noise: 5, glow: 0.12, radius: 8 },
  'dark bloom': { white: 600, black: 15, frame: 4, table: 5, blur: 1.4, noise: 6, glow: 0.22, radius: 10 },
  'dark moving': { white: 300, black: 12, frame: 3, table: 6, blur: 1, noise: 5, glow: 0.1, radius: 8, move: 4 },
}

function drawn() {
  const sim = load(new URL('build/sim.wasm', here))
  const [w, hh] = option('size', '640x480').split('x').map(Number)
  const fx = 0.82 * Math.max(w, hh)
  const tag = Number(option('tag', 0.05))
  const rounds = args.includes('--quick') ? 2 : 5
  const renderer = sim.e.sim_open()
  const params = sim.take(Float64Array, 27), truth = sim.take(Float32Array, 16), picture = sim.take(Uint8Array, w * hh)
  const gray = track.take(Uint8Array, w * hh)
  let seed = 1
  const random = (lo, hi) => { seed = (seed * 48271) % 2147483647; return lo + (hi - lo) * seed / 2147483647 }
  function render(l, camera, id, clutter = 0) {
    const angle = random(0, 6.28), move = (l.move ?? 0) * w / 640
    const bits = id < 0 ? 0 : track.e.trk_tag_bits(id)
    params.view.set([w, hh, fx, tag, bits, 1, 1, l.white, l.black, l.frame, l.table, l.uneven ?? 0, l.blur, l.glow ?? 0,
      l.radius ?? 6, move * Math.cos(angle), move * Math.sin(angle), l.noise, clutter, Math.floor(random(1, 1e6)),
      camera.distance, camera.tilt, camera.azimuth, camera.roll, camera.x, camera.y ?? 0, camera.z])
    if (!sim.e.sim_render(renderer, params.at, 27, truth.at, 16, picture.at, w * hh)) throw new Error('render')
    gray.view.set(picture.view)
  }
  const frame = (h, t) => {
    const t0 = performance.now()
    const ok = track.e.trk_frame(h, gray.at, w * hh, w, hh, fx, fx, w / 2, hh / 2, tag, t, out.at, 32)
    return { ok, ms: performance.now() - t0 }
  }

  const distances = [0.3, 0.5, 0.7, 0.9, 1.2], tilts = [20, 35, 50, 60, 70]
  const single = []
  // Each picture alone: a new tracker that knows nothing.
  for (const [light, l] of Object.entries(LIGHTS)) for (const distance of distances) for (const tilt of tilts) {
    for (let i = 0; i < rounds; i++) {
      const id = Math.floor(random(0, 2))
      const s = distance * 0.12
      render(l, { distance, tilt, azimuth: random(0, 360), roll: random(-25, 25), x: random(-s, s), z: random(-s, s) }, id, 4)
      const h = track.e.trk_open()
      let { ok, ms } = frame(h, 0)
      // While nothing is found, the tracker looks in different ways and places in turn: up to 6 pictures when large.
      for (let k = 1; !ok && k < (w * hh > 500000 ? 6 : 2); k++) { const again = frame(h, k * 33); ok = again.ok; ms = Math.max(ms, again.ms) }
      const o = out.view
      const right = ok && o[0] === id
      single.push({ light, distance, tilt, ms, ok, right, ...(ok ? errors(o.subarray(16, 32), truth.view) : {}), reproj: o[9] })
      track.e.trk_close(h)
    }
  }
  const row = (name, list) => {
    const good = list.filter((r) => r.right)
    const flipped = good.filter((r) => r.deg > 15).length
    console.log(`${name.padEnd(14)} ${cell(100 * good.length / list.length, 0, 5)}% ${cell(list.length - good.length ? list.filter((r) => r.ok && !r.right).length : 0, 0, 5)}`
      + ` ${cell(quantile(good.map((r) => r.shift), 0.5), 1, 8)} ${cell(quantile(good.map((r) => r.shift), 0.95), 1, 7)}`
      + ` ${cell(quantile(good.map((r) => r.deg), 0.5), 1, 8)} ${cell(quantile(good.map((r) => r.deg), 0.95), 1, 7)} ${cell(flipped, 0, 6)}`
      + ` ${cell(quantile(list.map((r) => r.ms), 0.5), 2, 7)} ${cell(quantile(list.map((r) => r.ms), 0.95), 2, 6)}`)
  }
  const head = `${' '.repeat(14)}  found wrong  shift mm     95%   turn deg    95% mirror      ms    95%`
  console.log(`Single pictures ${w}x${hh}, tracker ${tag * 100} cm, no sensors (${single.length} pictures)\n${head}`)
  for (const name of Object.keys(LIGHTS)) row(name, single.filter((r) => r.light === name))
  for (const d of distances) row(`${d} m`, single.filter((r) => r.distance === d))
  for (const a of tilts) row(`${a} degrees`, single.filter((r) => r.tilt === a))
  row('all', single)
  console.log('\nFound, % by distance (down) and tilt (across), all lights')
  console.log(' '.repeat(8) + tilts.map((a) => `${a}`.padStart(6)).join(''))
  for (const d of distances) {
    console.log(`${d} m`.padEnd(8) + tilts.map((a) => {
      const l = single.filter((r) => r.distance === d && r.tilt === a)
      return cell(100 * l.filter((r) => r.right).length / l.length, 0, 6)
    }).join(''))
  }

  // Nothing to find: noise and clutter.
  let wrong = 0
  const empty = [], n = rounds * 25
  for (let i = 0; i < n; i++) {
    render(Object.values(LIGHTS)[i % 5], { distance: 0.6, tilt: 40, azimuth: 0, roll: 0, x: 0, z: 0 }, -1, 40)
    const h = track.e.trk_open()
    const { ok, ms } = frame(h, 0)
    wrong += ok
    empty.push(ms)
    track.e.trk_close(h)
  }
  console.log(`\nNo tracker, 40 shapes: ${wrong} of ${n} wrongly found; ms median ${cell(quantile(empty, 0.5), 2, 0)}, 95% ${cell(quantile(empty, 0.95), 2, 0)}`)

  // A player moving the phone by hand, 30 pictures and 60 motions a second, with noise in the sensors.
  console.log(`\nMoving sequences, 30 pictures a second\n${' '.repeat(26)}  found  shown: shift mm    95%   turn deg    95%  still mm   deg      ms    95%`)
  const seconds = rounds > 2 ? 4 : 2
  for (const [light, l] of Object.entries(LIGHTS)) for (const sensors of [true, false]) {
    const h = track.e.trk_open()
    const path = (t) => {
      const s = t / 1000
      return { distance: 0.6 + 0.12 * Math.sin(s * 0.9), tilt: 48 + 8 * Math.sin(s * 1.3), azimuth: 20 * Math.sin(s * 0.7),
        roll: 6 * Math.sin(s * 1.1), x: 0.05 * Math.sin(s * 1.7), z: 0.04 * Math.cos(s * 1.9) }
    }
    const matrix = (t) => { sim.e.sim_view(params.at, 27, truth.at, 16); return Float32Array.from(truth.view) }
    const look = (t) => {
      const c = path(t)
      params.view.set([c.distance, c.tilt, c.azimuth, c.roll, c.x, 0, c.z], 20)
      return matrix(t)
    }
    const ms = [], shifts = [], turns = [], stillMm = [], stillDeg = []
    let found = 0, frames = 0, previous
    for (let i = 0; i < seconds * 60; i++) {
      const t = 1000 + i * 1000 / 60
      if (sensors) {
        // Turning rate from two views, in camera axes, and up.
        const a = look(t - 1), b = look(t + 1)
        const rel = (r, c) => a[r] * b[c] + a[4 + r] * b[4 + c] + a[8 + r] * b[8 + c] // camera at t+1 to camera at t-1
        const rate = [rel(2, 1) - rel(1, 2), rel(0, 2) - rel(2, 0), rel(1, 0) - rel(0, 1)].map((x) => x / 2 / 0.002 + random(-0.02, 0.02))
        // Gravity and the hand's own acceleration, from three places of the camera.
        const m = look(t), [p, q, r] = [look(t - 20), m, look(t + 20)].map(eye)
        const push = [0, 1, 2].map((k) => (p[k] + r[k] - 2 * q[k]) / 0.0004 + (k === 1 ? 9.81 : 0))
        track.e.trk_imu(h, t, ...rate, ...[0, 1, 2].map((k) => m[k] * push[0] + m[4 + k] * push[1] + m[8 + k] * push[2] + random(-0.4, 0.4)))
      }
      if (i % 2) continue
      render({ ...l, move: Math.max(l.move ?? 0, 1.5) }, path(t), 1, 6)
      const r = frame(h, t)
      ms.push(r.ms); frames++; found += r.ok
      if (track.e.trk_pose(h, t, shown.at, 16)) {
        const now = Float32Array.from(shown.view), real = Float32Array.from(truth.view), e = errors(now, real)
        shifts.push(e.shift); turns.push(e.deg)
        // Change of the error from one picture to the next: trembling.
        if (previous) { stillMm.push(Math.abs(e.shift - previous.shift)); stillDeg.push(Math.abs(e.deg - previous.deg)) }
        previous = e
      }
    }
    track.e.trk_close(h)
    console.log(`${light.padEnd(12)} ${(sensors ? 'sensors' : 'no sensors').padEnd(12)} ${cell(100 * found / frames, 0, 5)}%`
      + ` ${cell(quantile(shifts, 0.5), 1, 15)} ${cell(quantile(shifts, 0.95), 1, 6)} ${cell(quantile(turns, 0.5), 1, 10)} ${cell(quantile(turns, 0.95), 1, 6)}`
      + ` ${cell(quantile(stillMm, 0.5), 2, 9)} ${cell(quantile(stillDeg, 0.5), 2, 5)} ${cell(quantile(ms, 0.5), 2, 7)} ${cell(quantile(ms, 0.95), 2, 6)}`)
  }
}

const file = option('replay')
if (file) replay(file)
else drawn()
