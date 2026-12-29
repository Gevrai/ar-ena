// What bench.mjs measures of hot bomb besides the usual: do the better bots win, and how often the bomb changes hands.
export function measure({ x, fresh, events, about, count }) {
  console.log('bots  wins by level %: easy medium hard  passes per blast  most blasts of a round')
  for (const n of [3, 6, 12]) {
    const wins = [0, 0, 0]
    let passes = 0, blasts = 0, most = 0
    for (let k = 0; k < count; k++) {
      const h = fresh(k * 104729 + n, about, 0)
      for (let i = 0; i < n; i++) x.gm_join(h, 1 + (i + k) % 3)
      x.gm_start(h)
      let over = false, here = 0
      while (!over) {
        x.gm_step(h, 6)
        for (const e of events(h)) {
          if (e[0] === 10) passes++
          if (e[0] === 11) here++
          if (e[0] === 6) { over = true; if (e[1] >= 0) wins[(e[1] + k) % 3]++ }
        }
      }
      blasts += here
      most = Math.max(most, here)
      x.gm_close(h)
    }
    console.log(`${String(n).padStart(4)}  ${wins.map((w) => (100 * w / count).toFixed(0)).join(' ')}  ${(passes / blasts).toFixed(1)}  ${most}`)
  }
}
