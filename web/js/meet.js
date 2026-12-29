// Meeting by hand: the user carries the two short texts between the phones, for example by messenger. The user is the
// line of rtc.js here. QR codes and a broker will be other lines; what comes after them stays the same.
import { Wire, possible } from './rtc.js';
import { HostWay } from './guest.js';
import { HostRoom } from './host.js';
import { reportError } from './net.js';

const $ = id => document.getElementById(id);
const text = (e, t) => { if (e.textContent !== t) e.textContent = t; };
const PATIENCE = 30000; // ms from both texts to an open wire

// Phones find each other by their addresses. Browsers give these only to pages that may use the camera, and a made-up
// name otherwise, which not every wifi can look up. The game uses the camera anyway, so it is asked for here already.
// Safari does so only while the camera runs: it stays on until the addresses are there.
const withCamera = async (wanted, work) => {
  let stream = null;
  if (wanted) try { stream = await navigator.mediaDevices.getUserMedia({ video: true }); } catch (e) { /* then by name */ }
  try { return await work(); } finally { if (stream) stream.getTracks().forEach(t => t.stop()); }
};

export class Meeting {
  // act: {flat(): no camera?, play(way, code): enter the game}
  constructor(act) {
    this.act = act;
    this.room = null;  // as a host
    this.wire = null;  // as a guest, until the game has it
    if (!/[?&]p2p/.test(location.search) || !possible()) return;
    $('phones').hidden = false;
    $('invite').hidden = false;
    $('hostPhone').onclick = () => this.host();
    $('joinPhone').onclick = () => this.join();
    $('invite').onclick = () => this.show(true);
    $('meetIn').oninput = () => this.heard();
    $('meetCopy').onclick = () => this.copy();
    $('meetShare').hidden = !navigator.share;
    $('meetShare').onclick = () => navigator.share({ text: $('meetOut').value }).catch(() => {});
    $('meetClose').onclick = () => this.close();
    $('meetPlay').onclick = () => this.play();
  }

  show(playing) {
    this.playing = playing;
    const at = $('ar').hidden ? document.body : $('ar'); // only what is in there can be seen in WebXR
    if ($('meet').parentNode !== at) at.append($('meet'));
    text($('meetText'), this.room ? 'This phone holds the game. For every guest: paste the text of their phone here, then send the answer back. Both phones must be in the same wifi.'
      : 'Send this text to the host’s phone, then paste the answer here. Both phones must be in the same wifi.');
    $('meetIn').value = $('meetOut').value = '';
    $('meetOutBox').hidden = true;
    $('meetInBox').hidden = !this.room;
    $('meetPlay').hidden = !this.room || playing;
    text($('meetClose'), playing ? 'Back to the arena' : 'Back');
    text($('meetSays'), '');
    $('meet').hidden = false;
  }

  say(words) { text($('meetSays'), words); }

  // Any trouble but a wrong text is the browser's.
  trouble(e) { reportError(e); this.say('This did not work: ' + e.message); }

  give(t) { $('meetOut').value = t; $('meetOutBox').hidden = false; }

  // ---- Host
  async host() {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!this.room || this.room.over) this.room = await HostRoom.load();
      this.show(false);
    } catch (e) { reportError(e); alert(e.message); }
    this.busy = false;
  }

  async invited(t) {
    const { room } = this, line = { more: false, send: answer => this.give(answer) }, wire = new Wire(line);
    try { await withCamera(!this.act.flat() && !this.playing, () => wire.hear(t)); } catch (e) { wire.close(); throw e; }
    if (wire.over || room.over) { wire.close(); return; }
    room.join(wire);
    $('meetIn').value = '';
    this.say('Send this answer back. Then the next guest can come.');
  }

  // ---- Guest
  async join() {
    if (this.busy) return;
    this.busy = true;
    this.drop();
    this.room = null;
    this.show(false);
    this.say('One moment…');
    const wire = this.wire = new Wire({ more: false, send: t => { this.give(t); $('meetInBox').hidden = false; this.say(''); } });
    const gone = () => { if (this.wire === wire) { this.wire = this.way = null; $('meetPlay').hidden = true; this.say('The host’s phone is gone. Go back and begin again.'); } };
    wire.onclose = gone;
    wire.onopen = () => {
      clearTimeout(this.timer);
      if (this.wire !== wire) return;
      this.way = new HostWay(wire);
      const { onclose } = wire;
      wire.onclose = () => { gone(); onclose(); };
      this.say('Connected.');
      $('meetInBox').hidden = $('meetOutBox').hidden = true;
      $('meetPlay').hidden = false;
    };
    try { await withCamera(!this.act.flat(), () => wire.call()); } catch (e) { if (this.wire === wire) this.trouble(e); }
    this.busy = false;
  }

  async answered(t) {
    const { wire } = this;
    if (!wire || wire.pc.remoteDescription) return;
    await wire.hear(t);
    $('meetIn').blur();
    this.say('Looking for the other phone…');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.wire === wire && !wire.open) this.say('The phones don’t find each other. Are both in the same wifi? Some wifis for guests keep phones apart; the hotspot of a phone works then.'); }, PATIENCE);
  }

  // ---- Both
  async heard() {
    const t = $('meetIn').value;
    if (!t.trim() || this.hearing) return;
    this.hearing = true;
    this.say('');
    try { await (this.room ? this.invited(t) : this.answered(t)); } catch (e) { this.say(e.message); }
    this.hearing = false;
    if ($('meetIn').value !== t) this.heard(); // another one came meanwhile
  }

  play() {
    const { room, way } = this;
    this.wire = this.way = null; // the game's from here on
    $('meet').hidden = true;
    this.act.play(room || way, '');
  }

  drop() { const { wire } = this; this.wire = this.way = null; clearTimeout(this.timer); if (wire) wire.close(); }

  close() {
    $('meet').hidden = true;
    if (this.playing) return;
    this.drop();
    if (this.room) this.room.close();
    this.room = null;
  }

  async copy() {
    let done = false;
    try { await navigator.clipboard.writeText($('meetOut').value); done = true; } catch (e) { $('meetOut').select(); done = document.execCommand('copy'); }
    text($('meetCopy'), done ? 'Copied' : 'Not copied');
    clearTimeout(this.said);
    this.said = setTimeout(() => text($('meetCopy'), 'Copy'), 1500);
  }
}
