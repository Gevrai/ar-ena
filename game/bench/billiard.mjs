// What bench.mjs measures of billiard besides the usual: points for each shot by level, who wins by the place in the order of the
// first turns, how long a round and a shot take, how often the white one goes in, and the time that a bot's look around costs.
export function measure({ x, fresh, events, points, quantile, about, count }) {
  console.log('players  seconds: 5% median 95%  shots  seconds a shot  rolling: median 95%  points left  no winner %  late  white in %  wins by starting place % (level 2)  wins by level 1 2 3 % (mixed)')
  const shots = [0, 1, 2].map(() => []), first = []
  let slowest = 0
  for (const n of [2, 3, 4, 6]) {
    const games = [], rolls = [], place = Array(n).fill(0), wins = [0, 0, 0], had = [0, 0, 0]
    let struck = 0, rest = 0, none = 0, equalNone = 0, late = 0, white = 0
    for (let k = 0; k < count; k++) {
      const equal = k % 2 === 1, h = fresh(k * 104729 + n, about, 0), level = (i) => (equal ? 2 : 1 + (i + (k >> 1)) % 3)
      for (let i = 0; i < n; i++) { x.gm_join(h, level(i)); if (!equal) had[level(i) - 1]++ }
      x.gm_start(h)
      let step = 0, over = false, order = [], won = 0, last = -1, since = 0, opening = true
      const done = () => { if (last >= 0) { shots[level(last) - 1].push(won); rolls.push((step - since) / 60); if (opening) first.push(won); opening = false } last = -1; won = 0 }
      while (!over && step < 60 * 1800) {
        const t = performance.now()
        x.gm_step(h, 1)
        slowest = Math.max(slowest, performance.now() - t)
        step++
        for (const e of events(h)) {
          if (e[0] === 31) { done(); if (!order.includes(e[1])) order.push(e[1]) }
          if (e[0] === 30) { last = e[1]; since = step; struck++ }
          if (e[0] === 10) won += e[2]
          if (e[0] === 11) white++
          if (e[0] === 13) late++
          if (e[0] !== 6) continue
          done()
          over = true
          if (e[1] < 0) { none++; if (equal) equalNone++ } else if (equal) place[order.indexOf(e[1])]++
          else wins[level(e[1]) - 1]++
        }
      }
      if (!over) throw new Error('no end')
      x.gm_scores(h, points.at, 17)
      rest += 12 - points.view.slice(0, 16).reduce((a, b) => a + b, 0)
      games.push(step / 60 - 3)
      x.gm_close(h)
    }
    const total = games.reduce((a, b) => a + b, 0), decided = count / 2 - equalNone
    console.log(`${String(n).padStart(7)}  ${[0.05, 0.5, 0.95].map((q) => quantile(games, q).toFixed(0)).join(' ')}  ${(struck / count).toFixed(1)}  ${(total / struck).toFixed(1)}  ${[0.5, 0.95].map((q) => quantile(rolls, q).toFixed(1)).join(' ')}`
      + `  ${(rest / count).toFixed(1)}  ${(100 * none / count).toFixed(0)}  ${late}  ${(100 * white / struck).toFixed(0)}  ${place.map((w) => (100 * w / decided).toFixed(0)).join(' ')}  ${wins.map((w, l) => (100 * w / had[l]).toFixed(0)).join(' ')} (of the rounds of each)`)
  }
  const mean = (s) => (s.reduce((a, b) => a + b, 0) / s.length).toFixed(2)
  console.log('level  points a shot: mean, share without any %')
  shots.forEach((s, l) => console.log(`${l + 1}      ${mean(s)}   ${(100 * s.filter((a) => !a).length / s.length).toFixed(0)}`))
  console.log(`the first shot of a round: ${mean(first)} points; the slowest single step ${slowest.toFixed(2)} ms`)
}
