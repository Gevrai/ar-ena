// A bad line for WebRTC on this machine: both phones get to know each other under its ports instead of their own, so
// all their packets go through here, where they can be lost, late or cut. Works on the texts of invite.js, and needs
// true addresses in them (the camera permission).
import dgram from 'node:dgram';
import { read, write, OFFER, ANSWER } from '../js/invite.js';

export const udpLine = async (ports, { delay = 0, loss = 0 } = {}) => {
  const l = { delay, loss, cut: false, packets: 0, bytes: 0 }, homes = [null, null]; // 0 the guest, 1 the host
  const doors = await Promise.all(ports.map((port, i) => new Promise((ok, no) => { const s = dgram.createSocket('udp4'); s.on('error', no); s.bind(port, () => ok(s)); s.on('message', m => pass(i, m)); })));
  // What arrives at the door of one comes from the other, and leaves through the other's door.
  const pass = (to, m) => {
    if (l.cut || Math.random() < l.loss || !homes[to]) return;
    l.packets++; l.bytes += m.length;
    const go = () => { if (!l.closed) doors[1 - to].send(m, homes[to].port, homes[to].address, () => {}); };
    if (l.delay) setTimeout(go, l.delay); else go();
  };
  const move = (who, d) => {
    const p = d.places.find(o => o.kind === 4);
    if (!p) throw new Error('no true address in the text');
    homes[who] = { address: p.bytes.join('.'), port: p.port };
    return { ...d, places: [{ ...p, port: ports[who] }] };
  };
  l.offer = text => { l.told = text; l.given = write(move(0, read(text, OFFER))); return l.given; };
  l.answer = text => write(move(1, read(text, ANSWER, l.given)), l.told);
  l.close = () => { l.closed = true; doors.forEach(s => s.close()); };
  return l;
};
