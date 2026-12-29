// Which code this is, told by the files themselves, so that it needs no build step: a number of six digits out of the page,
// its scripts, styles and WebAssembly parts. Also run by .github/site.mjs, which tells the number of a folder.
const PLACES = [/<script[^>]* src="([\w./-]+)"/g, /<link rel="stylesheet" href="([\w./-]+)"/g, /(?:from|import) ?\(?'(\.[\w./-]+\.js)'/g, /new URL\('([\w./-]+\.wasm)'/g];

// get(path): its bytes. The paths are relative to the page's folder.
export const numberOf = async (page, get) => {
  const seen = new Map([[page, null]]), base = 'http://x/';
  for (const path of seen.keys()) { // grows while it runs
    const data = seen.set(path, new Uint8Array(await get(path))).get(path);
    if (/\.wasm$/.test(path)) continue;
    const text = new TextDecoder().decode(data);
    for (const place of PLACES) for (const [, to] of text.matchAll(place)) { const p = new URL(to, base + path).href.slice(base.length); if (!seen.has(p)) seen.set(p, null); }
  }
  const sums = await Promise.all([...seen].sort(([a], [b]) => (a < b ? -1 : 1)).map(async ([path, data]) => path + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data))).join()));
  const sum = new DataView(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sums.join())));
  return String(100000 + sum.getUint32(0) % 900000);
};
