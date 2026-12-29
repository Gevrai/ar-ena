// What bench.mjs measures of hoops besides the usual: which charges score from which places, thrown in the build itself.
// The phone is so far from the arena's middle (in half widths; 25 to 80 cm on arenas of 30 to 60 cm are 0.83 to 5.3),
// looks down at the middle at so many degrees, which gives its height, and aims a little above the ring. The player
// stands at the ring's side, opposite or across, in the lobby, where the rings stand still.
//   --aim 0.25   how far above the ring

export function measure({ x, fresh, events, things, about, option_list }) {
  const aim = option_list('aim', [0.25])[0]
  const h = fresh(1, about, 0)
  x.gm_join(h, 0)
  const list = () => things.view.slice(0, 12 * x.gm_things(h, things.at, things.n))
  const all = () => { const v = list(); return Array.from({ length: v.length / 12 }, (_, i) => v.slice(i * 12, i * 12 + 12)) }
  // Kind, state, x, y, z, ...: the rings are the things of kind 3.
  const rings = all().filter((t) => t[0] === 3)
  if (rings.length !== 3) throw new Error('no rings')
  const busy = () => all().some((t) => t[0] === 2)
  const angles = [20, 30, 40, 50, 60]
  const slants = [0.85, 1.2, 1.6, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.33]
  console.log('charges of 60 that score (6 are 0.1 s), worst of three sides; - inside the closed ring')
  console.log('ring  degrees  distance ' + slants.map((s) => s.toFixed(1).padStart(4)).join(''))
  rings.forEach((ring, n) => {
    for (const angle of angles) {
      let line = `${String(ring[1]).padStart(4)}  ${String(angle).padStart(7)}           `
      for (const slant of slants) {
        const out = slant * Math.cos(angle * Math.PI / 180), high = slant * Math.sin(angle * Math.PI / 180)
        if (out < 1.4) { line += '   -'; continue }
        let worst = 99
        const [, , rx, ry, rz] = ring
        const at = Math.atan2(rz, rx)
        for (const side of [0, Math.PI / 2, Math.PI]) {
          const px = out * Math.cos(at + side), pz = out * Math.sin(at + side)
          let scored = 0
          for (let charge = 1; charge <= 60; charge++) {
            while (busy()) x.gm_step(h, 10)
            events(h)
            if (!x.gm_phone(h, 0, px, high, pz, rx - px, ry + aim - high, rz - pz)) throw new Error('no phone')
            x.gm_input(h, 0, 0, 0, 4)
            x.gm_step(h, charge)
            x.gm_input(h, 0, 0, 0, 0)
            let hit = false
            for (let k = 0; k < 30 && !hit; k++) {
              x.gm_step(h, 6)
              hit = events(h).some((e) => e[0] === 10 && e[2] === n)
              if (!busy()) break
            }
            if (hit) scored++
          }
          worst = Math.min(worst, scored)
        }
        line += String(worst).padStart(4)
      }
      console.log(line)
    }
  })
  x.gm_close(h)
}
