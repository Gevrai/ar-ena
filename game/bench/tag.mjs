// What bench.mjs measures of tag besides the usual: how often "it" changes, do ties go on long, do the better bots
// win, and does sitting in a corner pay.
export function measure({ x, fresh, events, points, about, count }) {
  console.log('bots  wins by level %: easy medium hard  s between tags of one "it"  never it %  overtime %  runner-up points % of winner')
  for (const n of [2, 4, 8, 16]) {
    const wins = [0, 0, 0]
    let tags = 0, seconds = 0, never = 0, late = 0, second = 0
    const its = Math.min(3, Math.ceil(n / 5))
    for (let k = 0; k < count; k++) {
      const h = fresh(k * 104729 + n, about, 0)
      for (let i = 0; i < n; i++) x.gm_join(h, 1 + (i + k) % 3)
      x.gm_start(h)
      const was = new Set()
      let over = false, steps = 0
      while (!over) {
        x.gm_step(h, 6)
        steps += 6
        for (const e of events(h)) {
          if (e[0] === 10 || e[0] === 11) was.add(e[1])
          if (e[0] === 10) tags++
          if (e[0] === 6) { over = true; if (e[1] >= 0) wins[(e[1] + k) % 3]++ }
        }
      }
      x.gm_scores(h, points.at, points.n)
      const s = [...points.view.slice(0, n)].sort((a, b) => b - a)
      second += s[1] / (s[0] || 1)
      const t = steps / 60 - 3
      seconds += t
      never += n - was.size
      if (t > Math.round(45 + 15 * Math.min(Math.max(n - 4, 0), 8) / 8) + 0.2) late++
      x.gm_close(h)
    }
    console.log(`${String(n).padStart(4)}  ${wins.map((w) => (100 * w / count).toFixed(0)).join(' ')}  ${(seconds * its / tags).toFixed(1)}`
      + `  ${(100 * never / (n * count)).toFixed(0)}  ${(100 * late / count).toFixed(0)}  ${(100 * second / count).toFixed(0)}`)
  }
}

// A scripted player who sits in a corner and only moves to hand "it" on: if this wins more than its share, corners pay.
export function player(v, delay) {
  const r = v[5], mine = v.subarray(16, 32), on = 0.8 * delay
  const at = (s) => [s[4] + s[7] * on, s[6] + s[9] * on]
  const [px, pz] = at(mine)
  let it = false
  for (let t = 0; t < v.things.length; t += 12) if (v.things[t] === 4 && v.things[t + 8] === 0) it = true
  let tx = Math.sign(px || 1) * (v[4] - 2.5 * r), tz = Math.sign(pz || 1) * (v[8] - 2.5 * r)
  if (it) {
    let best = Infinity
    for (let s = 32; s < 272; s += 16) {
      if (v[s + 3] !== 1 && v[s + 3] !== 4) continue
      const [bx, bz] = at(v.subarray(s, s + 16)), d = Math.hypot(bx - px, bz - pz)
      if (d < best) { best = d; tx = bx; tz = bz }
    }
  }
  const dx = (tx - px) * (it ? 8 : 4) - (it ? 0 : mine[7] * 1.5), dz = (tz - pz) * (it ? 8 : 4) - (it ? 0 : mine[9] * 1.5)
  const l = Math.max(Math.hypot(dx, dz), 1)
  return [dx / l, dz / l, 0]
}
