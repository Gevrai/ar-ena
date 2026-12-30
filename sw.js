// Keeps the page on the phone, so that it starts without a network, and all of its files of one version. No words of the
// game here. Two lines are filled in when the site is published (.github/site.mjs); without them, as on the test server
// where files change all the time, no page asks for this file, and an old one that is still there removes itself.
//
// A version is taken over only as a whole: every file must have the fingerprint it was published with. A page always gets
// the files of the version it began with, since the next one waits until no other page is open (js/keep.js).
const VERSION = '2026-12-30 18:12 UTC, 5527821';
const FILES = {"icons/icon-180.png":"149080758f910260d3313b552844ae63309f7cc3364aad536ea3a97070ea51ab","icons/icon-192.png":"05923f5cdae75e4069c7eebb0a976ea24d8fde07384ab61491a0def46c8d30cc","icons/icon-512.png":"53999549c4794ad5d298ab6101533b6af55de8f7b2c49c79783b3317585cf8f5","icons/icon-maskable-512.png":"0b0df9f1b2084ab06362c70c6a31d09977c9cbd155b25b2334910a96cf0706ad","index.html":"89ae8e6cb31bfdce0be3115ce2a195bd19f5979c3054e4ff5ded6751631064ef","js/broker.js":"f1b11f57d55095e655bb095e7a8b4737892d2cc4a9894def919097623d15bdfa","js/camera.js":"d5e4020c8f87ecd00f39b28df8edab2195a0aa55786fa9cde8bfe1e6a0f821b4","js/choice.js":"454f1a591111c67bf633f4cd55af0fad176ca66e6f2b2f41090f353d362f870c","js/compass.js":"aa9fde590953f9052a27054c7f759634ffc53f9123a928868478e2ae27e1b7e1","js/connection.js":"d2c5484279f349c16db670f81b8d937d5c08fcb0d0d0b809ea81ba00cd0e54db","js/controls.js":"69e9c33f52f2d17970ad0930e53f833d5b6d1ae261eac43622fd89d6af54b870","js/core.js":"62505ddf4aca55d537b9047c633247b41002334468193461c40ba2470a97ef19","js/dress.js":"d06d7a661bdcd90a9ad400c772c5749f0becfd509de51acecc7a1f04752f9ecc","js/edges.js":"b0f6b7cf11e5b3a4fd8e128b4ab83000b77acd9e055c923af9c37256ebbf135b","js/extras.js":"15a510810f4ec7f383379ef5ba63765d77681e4072691c60ab0e349d6fac90ac","js/flat.js":"cb60f6efb85ac80dad1989e843ab6af0c137f47daf8f1348b31e985ff41a5403","js/frame.js":"af4d6a9468d1b3afd1912f926c3ba1c252599e5c6fe9d6186428447a727b1c5d","js/game.js":"0c8ac291f0b64501960383450cb72d838acc9bcf3f2da1c7856c7b7ef2306a57","js/gpu.js":"f28608c2c7fe12a3162fa720b1cadfee0dc57dda0ce248cecf81ed75d48dcca9","js/guest.js":"19cc88ea919503a00323c7b0141671b59430cf6e6fa3522033ded4e07ade149b","js/host.js":"4993dac8c0e481b4716c86603d6ca7cfedc2ac947db8fddca82ce462a664b157","js/invite.js":"bead39982aa8af903fee746ab208abeae3fff515610accd6c36170f8b3c04834","js/keep.js":"642f6c38d28a4e8e9eedb934219a83feb424b7dae83e0f74e5a72b4420040a19","js/labels.js":"2b5f93d2e8963f307cbf5943a1c453af2e691995a27ef574eccc21f720f86b2c","js/link.js":"d6a8bea96d064bcd14fb4379dc11eb205e38242f8c19052006c5e6f7d6df0c56","js/lobby.js":"6292c96417c053005db4c1ef8d07d05195218d8f3cd896d0f39951489cc01d78","js/look-build.js":"96390c0efb36d92c178206f1646857f5170f22eab7d415627f74624ebf61067e","js/look-shaders.js":"c4fc0ac082275862a5c5029faa7c34bf098fa17b02031bd6619b9931b45eb520","js/look-try.js":"9ef8886e56a626999242641cc3dfff67ab34d2de9199a64fdca45e40612352ca","js/look.js":"d42c0daae7707b74eea45bd0c63e3e7782e7f49e05a6ddf7ae1e83a8ca91f8c4","js/main.js":"968b700c5a6e43ac2721768f44776f6fc592e34bd22884c0a2cfa79cb7231127","js/mat.js":"ee2b9d585b5f51602316e521eada3b48b7ef4dd0086fde259a25a3d0191005d0","js/meet.js":"2951b85f3626e24acf5a5fd51cfa59feb64386036dddebd752faa714ff8e0f0c","js/modes/billiard-frame.js":"53314335404ebd002dfdffc07e2c509df19d613511d4d03b1a7a62409f78ac0d","js/modes/billiard-snooker.js":"f66d9f6fde7e13a579b5491dd0498b08dc9ed3c4738cfc09ab2e00500d242bec","js/modes/billiard.js":"ec28a67b500198870f33aa2c13ae9944e4ff78d36777685806ec03f5d757ac34","js/modes/bomb.js":"e2be4f9d2a168a620920947d9d8a70417582b3e40514dc2e155011b2055a7ea2","js/modes/crown.js":"09d87ceb55951a1273e16a6a9063a84b757ac95dde996b5580f74a86203c7450","js/modes/goals.js":"9fdb2f319f1f26d5d77dff3a5fe1df7b05fdda93b04a2b3813e0de2f83f9137e","js/modes/hill.js":"7e151840335c8aa8a0445b2c383bd6eef0a04f158823e2f6562b860cce5f730a","js/modes/hoops.js":"9d52dfc8801fff540fff3577da681ff6efcea3e210a50b9f24e80e40c114837b","js/modes/list.js":"c134d8df2e751a9582c23cb0f82855e4aac04e8cd6822e0fcd7b06d3df51af3e","js/modes/petanque.js":"c3cf55c432d84453c4c07670a41be4189fd103630e438a102206752ebd1f6304","js/modes/ringer.js":"e40ab91c2e0d41dee6e878b0a104d2b5a96cbed8a74d30af45dc97438ac4238d","js/modes/tag.js":"70469fb588754557035436f2c4cf5a560fc7683b87cdf0a883e38fe6f35f5ff4","js/modes/zombies.js":"287841934e09cf0eab9c738278a9279f329c773b5765a0a3f53c26adcfcba18c","js/motion.js":"58d328773aa85886ae5a48eb683a00ac2dd3d1d739b6136dd1064224fe3e4c8f","js/net.js":"2c7a31b71410db8a289d42e138975d94a61f3f23b533a06ed0c344cc7ebd125d","js/night.js":"012a1e107b2a508220cd778b6cd667761d309d6e5f856163e83532626ad3c84c","js/picker.js":"97e0bfebb05184bb6f7a00b4782145fc481651da3830f8f23bffa5814829b420","js/play.js":"07a5cdabf3d0c69ddcd0e516305cd1f065c4a3ea09740e07b02147041bb4cacc","js/qr.js":"0b5f0c4f9baac4ea84587290c0eb22618ed98bbe24d602baf0b9e1d2a2021172","js/remote.js":"3b4580985f6607b955cd4d3b01e86c6274c8dc4baaf62a943885d2e524ec4ae3","js/rtc.js":"1667e85e972df0f1d9d4889d4c341298749bce8940795db067bb90110314f3ba","js/ruler.js":"c0ce26bff74b7a6f57d3fcde89058b1a75a773a875f2593a82912a092381a332","js/scan.js":"70216bdb58b23614af4779e7f5c8302fe11a98e34e9444b0865e67e6b8cf40f0","js/scene.js":"95126285063b0039ef65d362a16b044b08bf7115b02332b842c48eebcfd316db","js/sides.js":"10b53756051658e81d5a159ed6744add93991100750739fa1cb8304069875a56","js/sizer.js":"618b4d28eb41d21c01c4d8302a05841201913655d3f2a3e5b8d157eb1b25b962","js/skins.js":"7962e57afe06ec5e3443f65c1c0e5fb2eb03616564660da8890baff398b7067f","js/slate.js":"0793e914c292eac225e60dbd9eb0724d5cb3b4a6f6747b770ba62978738c1b26","js/sound-game.js":"3393105c916ff284d794f36d015970bcdd8bc2e93443c71eff47c077db898d94","js/sound-render.js":"2ac057e5473080e1d46b5db9c82326b5743d81ce52c6ef5917c5b09fe2f08558","js/sound.js":"4ad6d6528fb5b1d9b8b9b2b1b9ffabd70f5686b1f11e8d0c39e3d0b842d88a57","js/stats.js":"7e631828dd13446642590f74a74932b34ca144de8bb3d72b44c27541030b7197","js/table.js":"ff6664c9e47b6b1b37b48407a2a2da636eb26ea6017dc33bb8acf6e08cc7a350","js/teams.js":"3a79343fbbe5fe103ce5a2a395936e1399c88a4598439ffda93c97395803b16d","js/ticker.js":"b803ef091f99a516bb5a968ae7010dac6dd4a0631cbc664ddd3e381eb214c58a","js/tracker.js":"4c6fc97f88278a8a91c120ac3f4fa41322b043e8dd13bd9ba739632fc2d44eb6","js/tune.js":"e84f23e13348cc9c914a43255de7c49d102e92835e7b84abc79bd08409255d73","js/version.js":"4e90e58332fc7324f19febf8fc873b41e880e9a6e7c141e7bcf2ecce6b3b66e3","js/xr.js":"fac5a5206c5c720fa1e8dee6ec394ca51ae4bd921091ca00ef07373c6882244f","look.html":"d2bf1d95c0ed55f695dd64837c0c271707939b476e10384ae3c3ff7a67c47a01","manifest.webmanifest":"83af91b82467a7b37b0b08de06ac2ca823e48e7e858c32a8b31bd379a8297eed","sound.html":"e95e515922df050bfa7574e17d81ba15c05df8f88e49e1840aa378bbd1e40e30","style.css":"9b5f57fae9136922eea114c43fc7335c6bb16da312ab7561322c5c4a6cf59d2c","tracker.html":"bfbe854257cfd4873a41b01ddb1a677766ac45209daa4dcc6747541195b34cae","wasm/game.wasm":"1a282db346fa9647338cbde438103c21c187fe5a8c0bd752a4153383ea2b7cac","wasm/look.wasm":"b78e893817a5729a8d5301365db51aa9b86ead51103930a445fafcd0fb37a77d","wasm/room.wasm":"83b6ee56fb3810f9e08a158b4d089f53a7a7ee47342a947d1ea84044d547912d","wasm/sound.wasm":"0dba544052006f352472561b61200dfb20aa9d3dce6f24c8b241494559404a0c","wasm/track.wasm":"c45a0b0c60eaa6c12b3038632b395237d642d2d0b82d83caeb58ced50d453eb1"}; // path: SHA-256
const BASE = new URL('./', location.href).href, MINE = `keep ${BASE} `, NAME = MINE + VERSION; // other sites of the same address keep theirs

const load = async path => {
  const r = await fetch(BASE + path, { cache: 'reload' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const data = await r.arrayBuffer(), sum = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  if (Array.from(sum, b => b.toString(16).padStart(2, '0')).join('') !== FILES[path]) throw new Error(path + ' is of another version');
  return new Response(data, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' } });
};

const install = async () => {
  if (!VERSION) { await self.skipWaiting(); return; }
  try {
    const c = await caches.open(NAME);
    await Promise.all(Object.keys(FILES).map(async path => c.put(BASE + path, await load(path))));
  } catch (e) { await caches.delete(NAME); throw e; } // the next start tries again
};
const activate = async () => {
  for (const name of await caches.keys()) if (name.startsWith(MINE) && (name !== NAME || !VERSION)) await caches.delete(name);
  if (!VERSION) await self.registration.unregister();
};
const alone = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => c.url.startsWith(BASE)).length < 2;
const takeOver = async () => {
  for (let i = 0; i < 10; i++) { // a page that was just left may still count
    if (await alone()) { await self.skipWaiting(); return; }
    await new Promise(done => setTimeout(done, 100));
  }
};

const answer = async path => {
  const kept = await caches.match(BASE + path, { cacheName: NAME });
  if (kept) return kept;
  // The browser threw it away for want of space.
  const r = await load(path);
  const c = await caches.open(NAME);
  await c.put(BASE + path, r.clone()).catch(() => {});
  return r;
};

self.addEventListener('install', e => e.waitUntil(install()));
self.addEventListener('activate', e => e.waitUntil(activate()));
self.addEventListener('message', e => { if (e.data === 'take over') e.waitUntil(takeOver()); });
self.addEventListener('fetch', e => {
  const { request } = e, url = request.url.split(/[?#]/)[0];
  if (request.method !== 'GET' || !url.startsWith(BASE)) return;
  const path = url.slice(BASE.length) || 'index.html';
  if (!Object.prototype.hasOwnProperty.call(FILES, path)) return;
  e.respondWith(answer(path).catch(async () => {
    if (request.mode !== 'navigate') return Response.error();
    await self.registration.unregister(); // begin again with whatever is there now
    return fetch(request);
  }));
});
