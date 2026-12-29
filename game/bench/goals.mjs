// What bench.mjs measures of goals besides the usual: rounds between two equal bots, for every level. Fairness by slot,
// rounds without a winner, their length, and how many of the balls that arrive are saved.
//   --rounds 100 per level and option; --seed 0 for other rounds; --unequal 0 leaves out bots of different levels

export function measure({ x, fresh, events, quantile, option_list, about, count }) {
  const from = option_list('seed', [0])[0]
  console.log('\nequal bots: level option  seconds: 5% median 95%  within 60 to 90 s  wins of slot 0 and 1, of the ends +z and -z  no winner  saves a goal  goals/min')
  for (const option of option_list('option', [0, 1])) for (const level of option_list('level', [1, 2, 3])) {
    const seconds = [], wins = [0, 0], ends = [0, 0]
    let none = 0, saves = 0, goals = 0
    for (let k = from; k < from + count; k++) {
      const h = fresh(k * 7919 + level, about, option)
      x.gm_join(h, level)
      x.gm_join(h, level)
      x.gm_start(h)
      let steps = 0, winner, last = 0
      while (winner === undefined) {
        x.gm_step(h, 6)
        steps += 6
        if (steps > 60 * 400) throw new Error('a round without an end')
        for (const e of events(h)) {
          if (e[0] === 10) { goals++; last = e[6] }
          if (e[0] === 11) saves++
          if (e[0] === 6) winner = e[1]
        }
      }
      if (winner >= 0) { wins[winner]++; ends[last > 0 ? 1 : 0]++ } else none++
      seconds.push(steps / 60 - 3)
      x.gm_close(h)
    }
    const all = seconds.reduce((a, b) => a + b, 0)
    console.log(`${String(level).padStart(5)} ${option}  ${[0.05, 0.5, 0.95].map((q) => quantile(seconds, q).toFixed(0)).join(' ')}`
      + `  ${(100 * seconds.filter((s) => s >= 60 && s <= 90).length / count).toFixed(0)}%`
      + `  ${wins.join(' ')}, ${ends.join(' ')}  ${none}  ${(saves / goals).toFixed(1)}  ${(60 * goals / all).toFixed(1)}`)
  }
  // Do the levels tell? The better bot sits in each slot in turn.
  if (!option_list('unequal', [1])[0]) return
  console.log('unequal bots: the better one wins')
  for (const [good, bad] of [[2, 1], [3, 2], [3, 1]]) {
    let won = 0
    for (let k = from; k < from + count; k++) {
      const h = fresh(k * 104729 + good * 8 + bad, about, 0), at = k % 2
      for (let i = 0; i < 2; i++) x.gm_join(h, i === at ? good : bad)
      x.gm_start(h)
      let winner
      while (winner === undefined) {
        x.gm_step(h, 6)
        for (const e of events(h)) if (e[0] === 6) winner = e[1]
      }
      if (winner === at) won++
      x.gm_close(h)
    }
    console.log(`level ${good} against ${bad}: ${(100 * won / count).toFixed(0)}% of ${count}`)
  }
}
