// What bench.mjs measures of sumo besides the usual.

// A scripted player against bots of one level. It sees everything `delay` seconds late and carries what it saw on by
// the speed it saw, as people do. 10 times a second it decides: back when it would come near the edge; else to the
// inner side of the nearest ball and from there against it; a dash when lined up outwards and near. Its thumb is up to
// 15 degrees off. It never jumps. Slot 0 is the player.
export function player(v, delay, held, miss) {
  const arena = v[4], r = v[5], mine = v.subarray(16, 32), on = 0.8 * delay
  const at = (s, t) => [s[4] + s[7] * t, s[6] + s[9] * t]
  const [x, z] = at(mine, on), [ax, az] = at(mine, on + 0.2), far = Math.hypot(ax, az)
  const c = Math.cos(miss), n = Math.sin(miss)
  const go = (dx, dz, dash = 0) => {
    const l = Math.hypot(dx, dz) || 1
    return [(dx * c - dz * n) / l, (dx * n + dz * c) / l, dash]
  }
  if (far > arena - r) return go(-ax, -az)
  let best = Infinity, tx = 0, tz = 0
  for (let s = 32; s < 272; s += 16) {
    if (v[s + 3] !== 1) continue
    const [bx, bz] = at(v.subarray(s, s + 16), on), d = Math.hypot(bx - x, bz - z)
    if (d < best) { best = d; tx = bx; tz = bz }
  }
  if (best === Infinity) return far > 0.15 ? go(-ax, -az) : [0, 0, 0]
  const out = Math.hypot(tx, tz), dx = tx - x, dz = tz - z
  const ux = out > 0.1 ? tx / out : dx / best, uz = out > 0.1 ? tz / out : dz / best
  const good = (dx * ux + dz * uz) / (best || 1)
  if (good > 0.6 && best < 0.5 && mine[14] >= 1 && !held) return go(dx, dz, 1)
  return good > 0.2 ? go(dx, dz) : go(dx - ux * r * 3, dz - uz * r * 3)
}
