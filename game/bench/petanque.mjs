// What bench.mjs measures of petanque besides the usual: how long a turn and a game take, how near the balls of each
// level end up, and whether all the same without teams is fair by slot.
export function measure({ x, fresh, events, things, points, quantile, about, count }) {
  console.log('players teams  seconds a turn: median 95%  seconds a game: 5% median 95%  ends  lost throws  balls out %  wins by level 1 2 3 % (mixed games)  by slot % (games of level 2)')
  for (const [n, teams] of [[2, false], [3, false], [4, false], [4, true], [8, false], [8, true]]) {
    const turns = [], games = [], wins = [0, 0, 0], slots = Array(n).fill(0)
    let ends = 0, lost = 0, thrown = 0, inside = 0, none = 0
    for (let k = 0; k < count; k++) {
      // Every other game all are equal, for the fairness of the slots; the levels are told apart in the others.
      const equal = k % 2 === 1, h = fresh(k * 104729 + n, about, 0), level = (i) => (equal ? 2 : 1 + (i + (k >> 1)) % 3)
      for (let i = 0; i < n; i++) { x.gm_join(h, level(i)); if (teams) x.gm_team(h, i, 1 + i % 2) }
      x.gm_start(h)
      let step = 0, since = -1, over = false
      while (!over) {
        x.gm_step(h, 3)
        step += 3
        for (const e of events(h)) {
          if (e[0] === 31 || e[0] === 11) { if (since >= 0) turns.push((step - since) / 60); since = e[0] === 31 ? step : -1 }
          if (e[0] === 30) thrown++
          if (e[0] === 13) lost++
          if (e[0] === 11) {
            ends++
            // The loose balls left, without the target.
            const v = things.view.slice(0, 12 * x.gm_things(h, things.at, things.n))
            for (let i = 0; i < v.length; i += 12) if (v[i] === 2 && v[i + 8] >= 0) inside++
          }
          if (e[0] !== 6) continue
          over = true
          if (e[1] < 0) none++
          else if (equal) slots[e[1]]++
          else wins[level(e[1]) - 1]++
        }
      }
      games.push(step / 60)
      x.gm_close(h)
    }
    const share = (list) => list.map((w) => (200 * w / count).toFixed(0)).join(' ')
    console.log(`${String(n).padStart(7)} ${(teams ? 'two' : 'no').padEnd(5)}  ${[0.5, 0.95].map((q) => quantile(turns, q).toFixed(1)).join(' ')}`
      + `  ${[0.05, 0.5, 0.95].map((q) => quantile(games, q).toFixed(0)).join(' ')}  ${(ends / count).toFixed(1)}  ${lost}`
      + `  ${(100 * (1 - inside / thrown)).toFixed(0)}  ${share(wins)}  ${share(slots)}  no winner ${none}`)
  }
}
