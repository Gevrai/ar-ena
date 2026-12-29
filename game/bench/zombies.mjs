// What bench.mjs measures of zombies besides the usual: does the first zombie get everybody, is beginning worth about as
// much as running, how long is a whole game, and do the better bots win?
export function measure({ x, fresh, events, points, about, count }) {
  console.log('bots  game min  rounds all caught %  caught %  seconds until all  points: beginner runner  wins by level %: easy medium hard  no winner  caught by falling %')
  for (const n of [3, 4, 8, 16]) {
    const wins = [0, 0, 0], times = []
    let steps = 0, rounds = 0, all = 0, caught = 0, fallen = 0, began = 0, ran = 0, none = 0
    for (let k = 0; k < count; k++) {
      const h = fresh(k * 104729 + n, about, 0)
      for (let i = 0; i < n; i++) x.gm_join(h, 1 + (i + k) % 3)
      x.gm_start(h)
      let over = false, start = 0, first = -1, here = 0, score = Array(n).fill(0)
      while (!over) {
        x.gm_step(h, 6)
        steps += 6
        for (const e of events(h)) {
          if (e[0] === 7) { start = steps; here = 0 }
          if (e[0] === 12) first = e[1]
          if (e[0] === 10) { here++; caught++; if (e[2] < 0 || e[2] === e[1]) fallen++ }
          if (e[0] !== 6 && e[0] !== 32) continue
          rounds++
          if (here === n - 1) { all++; times.push((steps - start) / 60) }
          x.gm_scores(h, points.at, points.n)
          for (let i = 0; i < n; i++) {
            const got = points.view[i] - score[i]
            if (i === first) began += got; else ran += got
            score[i] = points.view[i]
          }
          if (e[0] === 6) { over = true; if (e[1] >= 0) wins[(e[1] + k) % 3]++; else none++ }
        }
      }
      x.gm_close(h)
    }
    const pc = (a, b) => (100 * a / b).toFixed(0)
    times.sort((a, b) => a - b)
    console.log(`${String(n).padStart(4)}  ${(steps / 3600 / count).toFixed(1)}  ${pc(all, rounds)}  ${pc(caught, rounds * (n - 1))}  ${(times[times.length >> 1] ?? NaN).toFixed(1)}`
      + `  ${(began / rounds).toFixed(1)} ${(ran / rounds / (n - 1)).toFixed(1)}  ${wins.map((w) => pc(w, count)).join(' ')}  ${none}  ${pc(fallen, caught)}`)
  }
}
