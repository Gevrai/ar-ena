// What a picture costs at each level, so that no theme gets heavy unseen: `node web/test/look-cost.mjs [theme ...]`.
// Time says little on a machine with other work, so a fixed drawing is timed in turns with the picture, and their relation
// counts. Counted as well: draw calls, and what must not happen in a picture at all once a theme stands (shaders, textures).
import { fileURLToPath } from 'node:url';
import { Browser, serve, until } from './tools.mjs';

const MOST = [2.4, 4.6, 6.4], CALLS = [32, 40, 44]; // by level: times the fixed drawing, 1.5 times what the dearest theme takes now
const only = process.argv.slice(2), port = +process.env.PORT || 20038, W = 412, H = 700;
const site = await serve(fileURLToPath(new URL('../', import.meta.url)), port), b = await Browser.open([]);
let failed = 0;
const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${more}`); };
const spy = `(() => { const P = WebGL2RenderingContext.prototype; window.made = 0;
  for (const f of ['linkProgram', 'texImage2D', 'texStorage2D', 'generateMipmap', 'readPixels']) { const old = P[f]; P[f] = function (...a) { window.made++; return old.apply(this, a); }; } })()`;
try {
  const p = await b.page(`http://localhost:${port}/a/look.html#still=1&dpr=1&level=0&theme=wood`, { width: W, height: H, inject: [spy] });
  await until('the first theme', () => p.eval('window.done === true'), 60000);
  await p.eval(`(() => {
    // The fixed drawing: four times the whole canvas with some sums and a square root, in a target like the page's own.
    const gl = look.gl, make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, '#version 300 es\\nprecision highp float;' + src); gl.compileShader(s); return s; }, q = gl.createProgram(), none = gl.createVertexArray();
    gl.attachShader(q, make(gl.VERTEX_SHADER, 'void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }'));
    gl.attachShader(q, make(gl.FRAGMENT_SHADER, 'out vec4 o; void main() { vec2 p = gl_FragCoord.xy * .01; vec3 c = vec3(p, 1.); for (int i = 0; i < 8; i++) c = sqrt(abs(c.yzx * 1.3 - c * c.zxy * .2)) + .1; o = vec4(c, 1.); }'));
    gl.linkProgram(q);
    const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)), mid = l => l.sort((a, b) => a - b)[l.length >> 1];
    const timed = f => { wait(); const t = performance.now(); f(); wait(); return performance.now() - t; };
    const fixed = () => { gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.useProgram(q); gl.bindVertexArray(none); for (let i = 0; i < 4; i++) gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null); };
    window.cost = () => { const all = []; for (let i = 0; i < 15; i++) { const a = timed(fixed), c = timed(window.picture), d = timed(fixed); all.push(2 * c / (a + d)); } window.made = 0; window.picture(); return [mid(all), look.calls, window.made]; };
  })()`);
  const themes = (await p.eval("[...document.getElementById('f').elements.theme.options].map(o => o.value)")).filter(t => !only.length || only.includes(t));
  for (const level of [0, 1, 2]) {
    const all = [];
    for (const t of themes) for (const things of ['', 'goals']) {
      await p.eval(`(() => { const f = document.getElementById('f').elements; f.theme.value = '${t}'; f.level.value = '${level}'; f.things.value = '${things}'; window.again(); })()`);
      await until(t, () => p.eval('window.done === true'), 40000);
      all.push([t + (things && ' ' + things), ...await p.eval('window.cost()')]);
    }
    const top = i => all.reduce((a, c) => (c[i] > a[i] ? c : a)), time = top(1), calls = top(2), made = top(3);
    console.log('     ' + all.map(a => `${a[0]} ${a[1].toFixed(2)}`).join(', '));
    check(`level ${level}: at most ${MOST[level]} times the fixed drawing`, time[1] <= MOST[level], `(${time[0]} ${time[1].toFixed(2)})`);
    check(`level ${level}: at most ${CALLS[level]} draw calls`, calls[2] <= CALLS[level], `(${calls[0]} ${calls[2]})`);
    check(`level ${level}: no shader or texture is made in a picture`, made[3] === 0, `(${made[0]} ${made[3]})`);
  }
  check('nothing in the browser\'s log', !p.errors.length, p.errors.join('\n').slice(0, 800));
} finally { await b.close(); site.close(); }
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
