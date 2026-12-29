// A stand-in for the PeerJS service, after peerjs-server's src (webSocketServer, transmission, messagesExpire,
// checkBrokenConnections), and as strict as the real one was on 2026-12-29: it closes on anything that isn't a genuine message
// of PeerJS. It has a WebSocket server of its own, since Node has none. No test contacts the real one.
import http from 'node:http';
import { createHash } from 'node:crypto';

const frame = text => { const d = Buffer.from(text), n = d.length; return Buffer.concat([n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]), d]); };

export const broker = (port, { expire = 5000, alive = 90000 } = {}) => new Promise((done, fail) => {
  const clients = new Map(), queues = new Map(), sockets = new Set(); // id: {id, token, socket, ping}; id: {at, list}
  const b = { clients, log: [], closed: false, mute: false, connections: 0, thrown: 0, lax: false, change: m => m }; // lax: passes everything on; change: for bad lines
  const say = (socket, m) => { if (!socket.destroyed) socket.write(frame(JSON.stringify(m))); };
  const pass = was => {
    const m = b.change(was);
    if (!m) return;
    const to = clients.get(m.dst);
    if (to) { say(to.socket, m); return; }
    if (m.type === 'LEAVE' || m.type === 'EXPIRE' || !m.dst) return;
    if (!queues.has(m.dst)) queues.set(m.dst, { at: Date.now(), list: [] });
    queues.get(m.dst).list.push(m);
  };
  const told = (c, text) => {
    let m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (!m || typeof m !== 'object') return; // the original throws the socket out or ignores it
    b.log.push({ ...m, src: c.id, size: text.length });
    const { payload: p } = m, genuine = p && p.type === 'data' && typeof p.connectionId === 'string' && (m.type === 'CANDIDATE' ? p.candidate && /^candidate:/.test(p.candidate.candidate) : p.sdp && p.sdp.type === m.type.toLowerCase() && /^v=0\r\n/.test(p.sdp.sdp));
    if (['OFFER', 'ANSWER', 'CANDIDATE'].includes(m.type) && !genuine && !b.lax) { b.thrown++; c.socket.end(Buffer.from([0x88, 2, 3, 232])); return; }
    if (m.type === 'HEARTBEAT') { c.ping = Date.now(); return; }
    if (['OFFER', 'ANSWER', 'CANDIDATE', 'LEAVE', 'EXPIRE'].includes(m.type)) pass({ type: m.type, src: c.id, dst: m.dst, payload: m.payload });
  };
  const server = http.createServer((q, a) => a.writeHead(404).end());
  server.on('upgrade', (q, socket) => {
    const u = new URL(q.url, 'http://x'), id = u.searchParams.get('id'), token = u.searchParams.get('token');
    if (b.closed || u.pathname !== '/peerjs') { socket.destroy(); return; }
    b.connections++;
    sockets.add(socket);
    socket.on('error', () => {});
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
    const refuse = m => { say(socket, m); socket.end(Buffer.from([0x88, 0])); };
    if (!id || !token || u.searchParams.get('key') !== 'peerjs') { refuse({ type: 'ERROR', payload: { msg: 'No id, token, or key supplied to websocket server' } }); return; }
    let c = clients.get(id);
    if (c && c.token !== token) { refuse({ type: 'ID-TAKEN', payload: { msg: 'ID is taken' } }); return; }
    if (c) c.socket = socket; // no OPEN then, as in the original
    else { clients.set(id, c = { id, token, socket, ping: Date.now() }); say(socket, { type: 'OPEN' }); }
    const q0 = queues.get(id);
    queues.delete(id);
    if (q0) q0.list.forEach(pass);
    socket.on('close', () => { sockets.delete(socket); if (c.socket === socket) clients.delete(id); });
    let rest = Buffer.alloc(0);
    socket.on('data', d => {
      rest = Buffer.concat([rest, d]);
      for (;;) { // clients' frames are always masked, and ours always whole
        if (rest.length < 6) return;
        let n = rest[1] & 127, at = 2;
        if (n === 126) { n = rest.readUInt16BE(2); at = 4; }
        if (rest.length < at + 4 + n) return;
        const op = rest[0] & 15, key = rest.subarray(at, at + 4), data = Buffer.from(rest.subarray(at + 4, at + 4 + n).map((v, i) => v ^ key[i & 3]));
        rest = rest.subarray(at + 4 + n);
        if (op === 8) { socket.end(Buffer.from([0x88, 0])); return; }
        if (op === 1 && !b.mute) told(c, data.toString());
      }
    });
  });
  const clock = setInterval(() => {
    const t = Date.now();
    for (const [id, { at, list }] of queues) if (t - at >= expire) { queues.delete(id); [...new Set(list.map(m => m.src))].forEach(src => pass({ type: 'EXPIRE', src: id, dst: src })); }
    for (const c of clients.values()) if (t - c.ping > alive) { c.socket.destroy(); clients.delete(c.id); }
  }, 300);
  // Everybody is thrown out; while `closed`, nobody gets in. unseen: the service doesn't notice, and keeps their names.
  b.drop = unseen => { if (unseen) clients.forEach(c => { c.socket = { destroyed: true, destroy() {} }; }); else clients.clear(); sockets.forEach(s => s.destroy()); };
  b.close = () => { clearInterval(clock); b.closed = true; b.drop(); server.close(); };
  server.on('error', fail);
  server.listen(port, '127.0.0.1', () => done(b));
});
