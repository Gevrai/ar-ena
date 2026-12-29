// What bench.mjs measures of Ringer besides the usual: marbles won for each shot by level, who wins by the place in the
// order of the first turns, how long a round takes, and how it ends. Then a person's shot: from where, how hard, what comes of it.
export function measure({ x, fresh, events, things, points, quantile, about, count }) {
  console.log('players  seconds: 5% median 95%  shots  seconds a shot  marbles left  no winner %  late  wins by starting place % (level 2)  wins by level 1 2 3 % (mixed)')
  const shots = [0, 1, 2].map(() => []), stay = [0, 0, 0]
  for (const n of [2, 3, 4, 6]) {
    const games = [], place = Array(n).fill(0), wins = [0, 0, 0], had = [0, 0, 0]
    let thrown = 0, rest = 0, none = 0, equalNone = 0, late = 0
    for (let k = 0; k < count; k++) {
      const equal = k % 2 === 1, h = fresh(k * 104729 + n, about, 0), level = (i) => (equal ? 2 : 1 + (i + (k >> 1)) % 3)
      for (let i = 0; i < n; i++) { x.gm_join(h, level(i)); if (!equal) had[level(i) - 1]++ }
      x.gm_start(h)
      let step = 0, over = false, order = [], won = 0, last = -1
      const done = () => { if (last >= 0) shots[level(last) - 1].push(won); last = -1; won = 0 }
      while (!over && step < 60 * 900) {
        x.gm_step(h, 3)
        step += 3
        for (const e of events(h)) {
          if (e[0] === 31) { done(); if (!order.includes(e[1])) order.push(e[1]) }
          if (e[0] === 30) { last = e[1]; thrown++ }
          if (e[0] === 10) won++
          if (e[0] === 11) stay[level(e[1]) - 1]++
          if (e[0] === 12) late++
          if (e[0] !== 6) continue
          done()
          over = true
          if (e[1] < 0) { none++; if (equal) equalNone++ } else if (equal) place[order.indexOf(e[1])]++
          else wins[level(e[1]) - 1]++
        }
      }
      if (!over) throw new Error('no end')
      x.gm_scores(h, points.at, 17)
      rest += 13 - points.view.slice(0, 16).reduce((a, b) => a + b, 0)
      games.push(step / 60 - 3)
      x.gm_close(h)
    }
    const total = games.reduce((a, b) => a + b, 0), decided = count / 2 - equalNone
    console.log(`${String(n).padStart(7)}  ${[0.05, 0.5, 0.95].map((q) => quantile(games, q).toFixed(0)).join(' ')}  ${(thrown / count).toFixed(1)}  ${(total / thrown).toFixed(1)}`
      + `  ${(rest / count).toFixed(1)}  ${(100 * none / count).toFixed(0)}  ${late}  ${place.map((w) => (100 * w / decided).toFixed(0)).join(' ')}  ${wins.map((w, l) => (100 * w / had[l]).toFixed(0)).join(' ')} (of the rounds of each)`)
  }
  console.log('level  marbles a shot: mean, share of 0 1 2 3 4+ %   shoots again %')
  shots.forEach((s, l) => console.log(`${l + 1}      ${(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2)}   ${[0, 1, 2, 3].map((v) => (100 * s.filter((a) => a === v).length / s.length).toFixed(0)).join(' ')} ${(100 * s.filter((a) => a > 3).length / s.length).toFixed(0)}   ${(100 * stay[l] / s.length).toFixed(0)}`))

  // A person at 35 cm beside the arena's edge, the phone so many cm high, looking at the middle or at the edge in front;
  // the first shot at the full cross.
  const spot = x.blood_alloc(40, 16) >>> 0
  console.log('person: height cm, looks at, power: comes down at (1: the near edge, 0: the middle), marbles won of the first shot from 12 sides, own marble stays %')
  for (const high of [25, 40, 60]) for (const look of [0, 0.6]) for (const power of [0.1, 0.3, 0.5, 0.7, 1]) {
    let won = 0, stays = 0, down = []
    for (let a = 0; a < 12; a++) {
      const h = fresh(a + 1, about, 0)
      x.gm_join(h, 0); x.gm_join(h, 0); x.gm_start(h); x.gm_step(h, 182)
      x.gm_arena(h, points.at, 5)
      const unit = points.view[0], wide = points.view[2], u = [Math.cos(a * 0.5236 + 0.1), Math.sin(a * 0.5236 + 0.1)], far = wide + 35 / unit
      const turn = events(h).filter((e) => e[0] === 31).pop()[1], y = high / unit
      const phone = () => x.gm_phone(h, turn, u[0] * far, y, u[1] * far, u[0] * (look * wide - far), -y, u[1] * (look * wide - far))
      const hold = Math.max(1, Math.round(power * 60))
      phone(); x.gm_input(h, turn, 0, 0, 4)
      for (let s = 0; s < hold; s++) { phone(); x.gm_step(h, 1) }
      x.gm_input(h, turn, 0, 0, 0)
      let landed = false, again = false, end = false
      for (let s = 0; s < 700 && !end; s++) {
        x.gm_step(h, 1)
        for (const e of events(h)) {
          if (e[0] === 9 && e[1] === turn && !landed) { landed = true; down.push((e[4] * u[0] + e[6] * u[1]) / wide) }
          if (e[0] === 10) won++
          if (e[0] === 11) again = true
          if (e[0] === 31) end = true
        }
      }
      if (again) stays++
      x.gm_close(h)
    }
    console.log(`  ${high} ${look} ${power}: ${down.length ? (down.reduce((a, b) => a + b, 0) / down.length).toFixed(2) : 'beside the arena'} (${down.length} of 12)  ${(won / 12).toFixed(2)}  shoots again ${(100 * stays / 12).toFixed(0)}`)
  }
  void spot; void things
}
