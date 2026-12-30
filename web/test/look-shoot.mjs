// Pictures of the looks: node web/test/look-shoot.mjs <folder> <name=hash> ... with the settings of look.html in the hash;
// screen=740x360 for another size of the page, crop=x,y,w,h for a piece of it, four times as fine.
import { Browser, serve, until } from './tools.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const [out, ...jobs] = process.argv.slice(2), port = +process.env.PORT || 20038;
await mkdir(out, { recursive: true });
const site = await serve(fileURLToPath(new URL('../', import.meta.url)), port), b = await Browser.open([]);
try {
  for (const job of jobs) {
    const i = job.indexOf('='), name = job.slice(0, i), hash = job.slice(i + 1), wide = hash.includes('wide'), [w, h] = (/screen=(\d+x\d+)/.exec(hash) || [0, wide ? '700x420' : '360x520'])[1].split('x').map(Number);
    const p = await b.page(`http://localhost:${port}/a/look.html#still=3&dpr=${/crop=/.test(hash) ? 4 : 2}&level=2&${hash}`, { width: w, height: h, dpr: 2 });
    try { await until('picture', () => p.eval('window.done === true'), 60000); } catch (e) { console.log(name, 'not ready'); }
    const crop = /crop=([\d,]+)/.exec(hash), [x, y, width, height] = crop ? crop[1].split(',').map(Number) : [];
    await writeFile(`${out}/${name}.jpg`, Buffer.from((await p.call('Page.captureScreenshot', { format: 'jpeg', quality: 88, ...(crop && { clip: { x, y, width, height, scale: 2 } }) })).data, 'base64'));
    console.log(name, JSON.stringify(await p.eval('window.stats')), await p.eval('window.look.gl.getError()'), p.errors.join('\n').slice(0, 1500));
    await b.tidy();
  }
} finally { await b.close(); site.close(); }
