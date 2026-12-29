// Makes the site to publish out of web/: `node .github/site.mjs <folder>`. Without tests and dashboard, and with a version:
// its name goes into the pages, and the fingerprint of every file into sw.js, which keeps them together on the phones.
// Without a folder it only tells the number that the page shows when web/ is served as it is.
import { createHash } from 'node:crypto';
import { cp, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { numberOf } from '../web/js/version.js';

const sha = data => createHash('sha256').update(data).digest('hex');
const LEFT_OUT = ['test', 'dash.html', 'dash.js']; // the dashboard needs the test server

export const build = async (from, to, when = new Date()) => {
  await rm(to, { recursive: true, force: true });
  await cp(from, to, { recursive: true, filter: f => !LEFT_OUT.includes(relative(from, f).split(sep)[0]) });
  const names = (await readdir(to, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).map(e => relative(to, join(e.parentPath, e.name)).split(sep).join('/')).filter(n => n !== 'sw.js').sort();
  const all = createHash('sha256');
  for (const n of [...names, 'sw.js']) all.update(n + sha(await readFile(join(to, n))));
  const version = `${when.toISOString().slice(0, 16).replace('T', ' ')} UTC, ${all.digest('hex').slice(0, 7)}`, files = {};
  const change = async (name, was, now) => { const t = await readFile(join(to, name), 'utf8'); if (!t.includes(was)) throw new Error(`${name} has no ${was}`); await writeFile(join(to, name), t.replace(was, () => now)); };
  for (const n of names) {
    if (n.endsWith('.html')) await change(n, '<meta name="version" content="">', `<meta name="version" content="${version}">`);
    files[n] = sha(await readFile(join(to, n)));
  }
  await change('sw.js', "const VERSION = '';", `const VERSION = '${version}';`);
  await change('sw.js', 'const FILES = {};', `const FILES = ${JSON.stringify(files)};`);
  return { version, files };
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const web = fileURLToPath(new URL('../web', import.meta.url));
  if (!process.argv[2]) console.log(await numberOf('index.html', path => readFile(join(web, path))));
  else { const { version, files } = await build(web, process.argv[2]); console.log(`version ${version}; ${Object.keys(files).length} files`); }
}
