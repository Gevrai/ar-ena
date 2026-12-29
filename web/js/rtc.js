// WebRTC between two phones in the same wifi: one wire with two channels, `sure` (in order, repeated until it is there)
// and `quick` (neither). No STUN, TURN or other server.
//
// Meeting is apart from it. A line carries short texts (invite.js) between the two phones until the wire stands:
//   line.send(text)   to the other phone; what comes from there goes into wire.hear(text)
//   line.more         true when it can carry more than one text each way, so that late candidates may follow
//   line.close()      if it has one: the wire stands or is given up, and doesn't need the line any more
// By hand (meet.js) the user is the line; through a broker (broker.js) it is a pair of ids. A host has a line for every guest.
import { OFFER, ANSWER, MORE, fromSdp, toSdp, placesIn, candidateOf, write, read } from './invite.js';

const GATHER = 3000;     // ms at most for finding the own addresses
const GATHER_MORE = 300; // where more can follow
const BLOCKED = 4096;    // bytes of the quick channel still waiting: the way out is too slow
const STUCK = 262144;    // bytes of the sure one
// Kinds of messages (docs/plan.md) that are out of date soon: inputs, pings, states, events, pongs.
const QUICK = new Set([2, 4, 19, 20, 21]);

export const possible = () => typeof RTCPeerConnection === 'function';

export class Wire {
  constructor(line) {
    this.line = line;
    this.open = this.over = false;
    this.onopen = this.onclose = this.onword = this.onmessage = () => {}; // onword: a text of this page's own on `sure`
    const pc = this.pc = new RTCPeerConnection({ iceServers: [] });
    // Both sides know both channels, so nothing has to be agreed on when it opens.
    this.sure = pc.createDataChannel('sure', { negotiated: true, id: 0 });
    this.quick = pc.createDataChannel('quick', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    for (const c of [this.sure, this.quick]) {
      c.binaryType = 'arraybuffer';
      c.onopen = () => { if (!this.open && !this.over && this.sure.readyState === 'open' && this.quick.readyState === 'open') { this.open = true; if (line.close) line.close(); this.onopen(); } };
      c.onclose = () => this.close();
      c.onmessage = e => { if (this.over) return; if (typeof e.data === 'string') { if (c === this.sure) this.onword(e.data); } else this.onmessage(e.data); };
    }
    pc.onicecandidate = e => {
      if (!e.candidate || !this.told || !line.more) return;
      const places = placesIn([e.candidate.candidate]);
      if (places.length) line.send(write({ kind: MORE, places }));
    };
  }

  gathered() {
    const { pc } = this;
    return new Promise(done => {
      const look = () => { if (pc.iceGatheringState === 'complete') done(); };
      pc.addEventListener('icegatheringstatechange', look);
      setTimeout(done, this.line.more ? GATHER_MORE : GATHER);
      look();
    });
  }

  async tell(kind, offer) {
    await this.gathered();
    if (this.over) return;
    this.text = write(fromSdp(this.pc.localDescription.sdp, kind), offer);
    this.told = true;
    this.line.send(this.text);
  }

  // The guest begins.
  async call() {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await this.tell(OFFER);
  }

  // A text from the other phone. Throws words for the screen when it can't be right; the wire then waits for a better one.
  async hear(text) {
    const { pc } = this, more = pc.remoteDescription && this.line.more;
    if (more) { for (const [i, p] of read(text, MORE).places.entries()) await pc.addIceCandidate({ candidate: candidateOf(p, i), sdpMid: '0' }).catch(() => {}); return; }
    if (this.told) { await pc.setRemoteDescription({ type: 'answer', sdp: toSdp(read(text, ANSWER, this.text)) }); return; }
    await pc.setRemoteDescription({ type: 'offer', sdp: toSdp(read(text, OFFER)) });
    await pc.setLocalDescription(await pc.createAnswer());
    await this.tell(ANSWER, text);
  }

  get blocked() { return this.quick.bufferedAmount > BLOCKED; }

  send(data) {
    if (!this.open || this.over) return;
    const c = QUICK.has(new Uint8Array(data.buffer || data, data.byteOffset || 0, 1)[0]) ? this.quick : this.sure;
    try { c.send(data); } catch (e) { this.close(); return; } // full, or closed a moment ago
    if (this.sure.bufferedAmount > STUCK) this.close();
  }

  word(text) { if (this.open && !this.over) try { this.sure.send(text); } catch (e) { this.close(); } }

  close() {
    if (this.over) return;
    this.over = true;
    this.open = false;
    this.pc.close();
    if (this.line.close) this.line.close();
    this.onclose();
  }
}
