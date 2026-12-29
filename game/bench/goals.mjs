// What bench.mjs measures of goals besides the usual: rounds between two equal bots, for every level. Fairness by slot,
// rounds without a winner, their length, and how many of the balls that arrive are saved.
// Then a scripted person against each level: who only returns, who hits well, and who mashes the button. Where the balls
// are, whether what leaves an end gets over the middle, how fast, and how many of the hardest hits are stopped.
//   --rounds 100 per level and option; --seed 0 for other rounds; --unequal 0 leaves out bots of different levels;
//   --person 1 only the scripted person; --quiet 1 only the share of time without a fast ball

const SLOW = 1.5 // half widths a second: 18 cm a second on an arena 24 cm wide

export function measure({ x, fresh, events, quantile, option_list, about, count, things }) {
  const from = option_list('seed', [0])[0]
  quiets({ x, fresh, events, quantile, about, count, from, things })
  if (option_list('quiet', [0])[0]) return
  persons({ x, fresh, events, quantile, option_list, about, count, from, things })
  if (option_list('person', [0])[0]) return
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

// How long nothing happens, between two equal bots: a round is quiet while no ball is faster than SLOW, or there is none.
function quiets({ x, fresh, events, quantile, about, count, from, things }) {
  console.log('\nequal bots: level  quiet share of the time; with a ball on the floor  longest quiet stretch: median 95% most, s  without a goal: longest, median and most, s  saves between two goals: most  a minute: goals, saves, turned back by the boards beside a goal  seconds: 5% median 95%')
  for (const level of [1, 2, 3]) {
    let all = 0, quiet = 0, slow = 0, saves = 0, most = 0, goals = 0, saved = 0, boards = 0
    const longest = [], dry = [], rounds = []
    for (let k = from; k < from + count; k++) {
      const h = fresh(k * 7919 + level, about, 0)
      x.gm_join(h, level); x.gm_join(h, level); x.gm_start(h); x.gm_step(h, 180); events(h)
      const seen = new Map()
      let over = false, stretch = 0, worst = 0, steps = 0, none = 0, worstNone = 0
      while (!over) {
        x.gm_step(h, 1)
        const n = x.gm_things(h, things.at, things.n), v = things.view
        let fast = 0, balls = 0, long = 1.5, half = 0.5, turned = 0
        for (let s = 0; s < 12 * n; s += 12) if (v[s] === 9) { long = Math.abs(v[s + 4]); half = v[s + 5] }
        for (let s = 0; s < 12 * n; s += 12) {
          if (v[s] !== 2) continue
          const p = seen.get(v[s + 11])
          balls++
          if (p) fast = Math.max(fast, 60 * Math.hypot(v[s + 2] - p[0], v[s + 4] - p[1]))
          const vz = p ? v[s + 4] - p[1] : 0
          if (p && Math.abs(v[s + 4]) > long - 0.3 && Math.abs(v[s + 2]) > half + 0.01 && p[2] * v[s + 4] > 0 && vz * v[s + 4] < 0) turned++
          seen.set(v[s + 11], [v[s + 2], v[s + 4], vz])
        }
        all++; none++; stretch++; steps++; boards += turned
        if (fast < SLOW) { quiet++; if (balls) slow++ } else stretch = 0
        for (const e of events(h)) {
          if (e[0] === 11) { most = Math.max(most, ++saves); saved++ }
          if (e[0] === 10) { saves = none = 0; goals++ }
          if (e[0] === 6) over = true
        }
        worst = Math.max(worst, stretch); worstNone = Math.max(worstNone, none)
      }
      saves = 0
      longest.push(worst / 60); dry.push(worstNone / 60); rounds.push(steps / 60)
      x.gm_close(h)
    }
    console.log(`${level}  ${(100 * quiet / all).toFixed(1)}% ${(100 * slow / all).toFixed(1)}%  ${[0.5, 0.95, 1].map((q) => quantile(longest, q).toFixed(1)).join(' ')}  ${[0.5, 1].map((q) => quantile(dry, q).toFixed(1)).join(' ')}  ${most}  ${[goals, saved, boards].map((c) => (3600 * c / all).toFixed(0)).join(' ')}  ${[0.05, 0.5, 0.95].map((q) => quantile(rounds, q).toFixed(0)).join(' ')}`)
  }
}

// Sees 0.25 s late where the balls are, moves the thumb to where the first one arrives, wrong by up to WRONG, and presses at the touch, wrong by about 45 ms (one sigma).
const LATE = 15, WRONG = 0.34, SIGMA = 2.7
const STYLES = { returns: null, 'hits well': SIGMA, mashes: 'mash', 'comes out': SIGMA }

function persons({ x, fresh, events, quantile, option_list, about, count, from, things }) {
  console.log('\na person against a bot: level  wins  seconds: median  balls\' time in the own half  left the own end: over the middle, seconds to the other end (median 95%)  the same for the bot\'s end'
    + '  off boards: over the middle  hits/min of the person, of them best; of the bot  best hits saved by the bot; by the person')
  for (const [style, how] of Object.entries(STYLES)) for (const level of option_list('level', [1, 2, 3])) {
    let won = 0, best = [0, 0], saved = [0, 0], struck = [0, 0]
    const seconds = [], time = [0, 0], over = [[0, 0], [0, 0]], board = [0, 0], ways = [[], []]
    for (let k = from; k < from + count; k++) {
      const h = fresh(k * 7919 + level, about, 1), me = k % 2
      let c = k * 31 + 7
      const chance = () => { c = (Math.imul(c, 1664525) + 1013904223) >>> 0; return c / 2 ** 32 }
      const normal = () => Math.sqrt(-2 * Math.log(chance() + 1e-9)) * Math.cos(2 * Math.PI * chance())
      for (let i = 0; i < 2; i++) x.gm_join(h, i === me ? 0 : level)
      x.gm_start(h)
      const past = [], seen = new Map(), last = new Map(), plans = new Map()
      let steps = 0, winner, side = 0, long = 1.5, hard = null, down = 0
      while (winner === undefined) {
        x.gm_step(h, 1)
        steps++
        const n = x.gm_things(h, things.at, things.n), v = things.view.slice(0, 12 * n), balls = []
        let paddle = null, half = 0.5, radius = 0.1
        for (let s = 0; s < v.length; s += 12) {
          if (v[s] === 9 && v[s + 8] === me) { side = Math.sign(v[s + 4]); long = Math.abs(v[s + 4]); half = v[s + 5] }
          if (v[s] === 10 && v[s + 8] === me) paddle = { x: v[s + 2], c: Math.cos(v[s + 11]), n: Math.sin(v[s + 11]) }
          if (v[s] === 2) { radius = v[s + 5]; balls.push({ id: v[s + 11], x: v[s + 2], z: v[s + 4] * side }) } // z > 0: the own half
        }
        const list = events(h)
        for (const e of list) {
          const who = e[1] === me ? 0 : 1
          if (e[0] === 6) winner = e[1]
          if (e[0] === 33) { struck[who]++; if (e[3] > 0.99) { best[who]++; hard = who } }
          else if (e[0] === 11) { if (hard === 1 - who) saved[hard]++; hard = hard === 1 - who ? null : hard }
          else if (e[0] === 10) hard = null
        }
        for (const b of balls) {
          const p = seen.get(b.id)
          b.vx = p ? (b.x - p.x) * 60 : 0; b.vz = p ? (b.z - p.z) * 60 : 0
          seen.set(b.id, b)
          if (!p) continue
          time[b.z > 0 ? 0 : 1]++
          const end = b.z > 0 ? 0 : 1, out = end ? -1 : 1, turned = p.vz * out > 0.05 && b.vz * out < 0 && Math.abs(b.z) > long - 0.5
          const was = last.get(b.id)
          if (was && !was.done && end !== was.end) { was.done = true; if (was.save) over[was.end][0]++; else board[0]++ }
          if (was && was.save && was.done && !was.there && Math.abs(b.z) > long - 0.4) { was.there = true; ways[was.end].push((steps - was.at) / 60) }
          if (!turned) continue
          const save = list.some((e) => e[0] === 11 && Math.hypot(e[4] - b.x, e[6] * side - b.z) < 0.15)
          if (save) over[end][1]++; else board[1]++
          last.set(b.id, { end, save, at: steps })
        }
        past.push(balls)
        const old = past.length > LATE && past.shift()
        if (!old || !paddle) continue
        const wide = 1 - radius
        let first = null
        for (const b of old) {
          if (b.vz < 0.05 || b.z > long - 0.22) continue
          const left = (long - 0.22 - radius - 0.035 - b.z) / b.vz * 60 - LATE // steps from now to the touch
          if (left < -25 || first && left >= first.left) continue
          let there = b.x + b.vx * Math.min(1.5, (left + LATE) / 60)
          if (Math.abs(there) > wide) there = Math.sign(there) * 2 * wide - there
          first = { id: b.id, left, there, slow: b.vz < 1.5 }
        }
        let push = 0, press = 0, ahead = 0
        if (first) {
          let plan = plans.get(first.id)
          if (!plan || plan.pressed && steps - plan.pressed > 60) plans.set(first.id, plan = { wrong: (chance() * 2 - 1) * WRONG, off: normal() * SIGMA })
          push = Math.max(-1, Math.min(1, (first.there + plan.wrong - paddle.x) * paddle.c / 0.3))
          if (typeof how === 'number' && !plan.pressed && first.left <= plan.off) { press = 1; plan.pressed = steps }
          if (style === 'comes out' && first.slow && first.left > 25 && !plan.pressed) { ahead = 0.8; push *= 0.6 }
          if (how === 'mash' && steps % 9 === 0) press = 1
        }
        x.gm_input(h, me, paddle.c * push + paddle.n * ahead, paddle.n * push - paddle.c * ahead, press)
        if (steps > 60 * 400) throw new Error('a round without an end')
      }
      if (winner === me) won++
      seconds.push(steps / 60 - 3)
      x.gm_close(h)
    }
    const pct = ([a, b]) => (b ? `${(100 * a / b).toFixed(0)}%` : '-'), minutes = seconds.reduce((a, b) => a + b, 0) / 60
    const way = (i) => `${pct(over[i])} ${quantile(ways[i], 0.5).toFixed(2)} ${quantile(ways[i], 0.95).toFixed(2)}`
    console.log(`${style.padEnd(9)} ${level}  ${(100 * won / count).toFixed(0)}%  ${quantile(seconds, 0.5).toFixed(0)}  ${pct([time[0], time[0] + time[1]])}  ${way(0)}  ${way(1)}  ${pct(board)} of ${(board[1] / minutes).toFixed(0)}/min`
      + `  ${(struck[0] / minutes).toFixed(1)} ${pct([best[0], struck[0]])}; ${(struck[1] / minutes).toFixed(1)}  ${pct([saved[0], best[0]])}; ${pct([saved[1], best[1]])}`)
  }
}
