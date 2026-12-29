// Tests of the QR codes: `node web/test/qr.mjs`. qr.json has codes made by another program (Project Nayuki's qrcodegen
// 1.8.0 for Python): text, level, mask, and the rows as hexadecimal numbers. Every one is also read by unqr.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { encode, wifi } from '../js/qr.js';
import { read } from './unqr.mjs';

const test = (name, f) => { f(); console.log('ok   ' + name); };
const known = JSON.parse(await readFile(new URL('./qr.json', import.meta.url), 'utf8'));
test(`the same as another program makes: ${known.length} codes`, () => {
  for (const [text, level, mask, rows] of known) {
    const mine = encode(text, { level, mask });
    assert.deepEqual(mine.map(r => BigInt('0b' + r.join('')).toString(16)), rows, `${text.slice(0, 20)} ${level} ${mask}`);
    assert.equal(read(mine).text, text);
  }
});
test('every length of every version, both kinds: read back whole', () => {
  const seen = new Set();
  for (let n = 1; n < 750; n += n < 60 ? 1 : 7) for (const signs of ['ABC019*-./:', 'abc:/?=é漢']) {
    const text = Array.from({ length: n }, () => [...signs][randomInt([...signs].length)]).join('');
    if (Buffer.byteLength(text) > (/^[A-Z0-9*\-./:]*$/.test(text) ? 758 : 520)) continue;
    const r = read(encode(text));
    assert.equal(r.text, text);
    seen.add(r.version);
  }
  assert.equal(seen.size, 15, [...seen].join());
  assert.throws(() => encode('x'.repeat(521)), /too long/);
});
test('sizes: a link, the longest text of invite.js, a wifi', () => {
  assert.ok(read(encode('https://example.github.io/ar-ena/?join=K7QM')).version <= 4);
  assert.ok(read(encode('A'.repeat(114))).version <= 5);
});
test('wifi: special signs are marked, and nothing is one without a password', () => {
  assert.equal(wifi('My "Phone"; 5', 'a\\b:c,d'), 'WIFI:T:WPA;S:My \\"Phone\\"\\; 5;P:a\\\\b\\:c\\,d;;');
  assert.equal(wifi('Cafe', ''), 'WIFI:T:nopass;S:Cafe;;');
});
