// What bench.mjs measures of the crown besides the usual: do the levels differ, and how long is it worn at a time?
export function measure({ x, fresh, events, points, about, count }) {
  console.log('levels     wins of each level %      seconds worn at a time')
  for (const levels of [[1, 3], [1, 2], [2, 3], [1, 2, 3, 1, 2, 3]]) {
    const wins = {}, n = levels.length
    let worn = 0, takes = 0
    for (let k = 0; k < count; k++) {
      // Everybody has had every slot once after n rounds.
      const h = fresh(k * 104729 + n, about, 0), at = (i) => levels[(i + k) % n]
      for (let i = 0; i < n; i++) x.gm_join(h, at(i))
      x.gm_start(h)
      let over = false
      while (!over) {
        x.gm_step(h, 6)
        for (const e of events(h)) {
          if (e[0] === 10) takes++
          if (e[0] !== 6) continue
          over = true
          if (e[1] >= 0) wins[at(e[1])] = (wins[at(e[1])] ?? 0) + 1
        }
      }
      x.gm_scores(h, points.at, points.n)
      for (let i = 0; i < n; i++) worn += points.view[i]
      x.gm_close(h)
    }
    console.log(`${levels.join(' ').padEnd(11)} ${[1, 2, 3].filter((l) => levels.includes(l)).map((l) => `${l}: ${(100 * (wins[l] ?? 0) / count).toFixed(0)}`).join('  ').padEnd(24)}  ${(worn / takes).toFixed(1)}`)
  }
}
