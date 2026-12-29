// What bench.mjs measures of king of the hill besides the usual.

// A scripted player like sumo's: runs at it, jumps shortly before its side, keeps to its middle, and goes at whoever else
// is on it, with a dash when near and the other is on the outer side.
export function player(v, delay, held, miss) {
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

// Who holds the hill how long, and how often that changes, also on long arenas (--longs 1,1.6,2.5).
export function measure({ x, fresh, events, things, points, quantile, option_list, about, count }) {
  console.log('bots long moves  seconds: 5% median 95%  by limit  held contested empty %  changes/round  leader changes  falls/min  wins by slot %')
  for (const option of option_list('option', [0, 1])) for (const n of option_list('players', [2, 4, 8])) for (const l of option_list('longs', [1, 2.5])) {
    const seconds = [], wins = Array(n).fill(0), share = [0, 0, 0], sum = { taken: 0, falls: 0, leads: 0, limit: 0, moves: 0 }
    let all = 0
    for (let k = 0; k < count; k++) {
      const h = fresh(k * 7919 + n, about, option)
      x.gm_shape(h, l, about.corner)
      const level = option_list('level', [0])[0] || 1 + k % 3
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
