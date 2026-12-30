// The panel for bringing phones together, and what lies behind it: a code (broker.js), QR codes in both directions
// without internet (qr.js, scan.js), or texts carried by hand. What comes after them is always the same wire (rtc.js).
import { Wire, possible } from './rtc.js';
import { HostWay } from './guest.js';
import { HostRoom } from './host.js';
import { Reception, callHost } from './broker.js';
import { encode, paint, wifi } from './qr.js';
import { Scanner, canScan } from './scan.js';
import { load, save, reportError } from './net.js';

const $ = id => document.getElementById(id);
const text = (e, t) => { if (e.textContent !== t) e.textContent = t; };
const PATIENCE = 30000; // ms from both texts to an open wire
const PARTS = ['meetCode', 'qr', 'scan', 'wifiBox', 'meetPlay', 'meetScan', 'meetCopyLink', 'meetShareLink', 'meetWifi', 'meetOffline', 'meetTexts'];
export const NOT_FOUND = 'The phones don’t find each other. Are both in the same wifi? Some wifis for guests keep phones apart; the hotspot of a phone works then.';

// Phones find each other by their addresses. Browsers give these only to pages that may use the camera, and a made-up
// name otherwise, which not every wifi can look up. The game uses the camera anyway, so it is asked for here already.
// Chrome only wants the permission; Safari wants the camera running: it stays on until the addresses are there.
const withCamera = async (wanted, work) => {
  let stream = null;
  if (wanted && navigator.userAgentData) try { wanted = (await navigator.permissions.query({ name: 'camera' })).state !== 'granted'; } catch (e) { /* then ask */ }
  if (wanted) try { stream = await navigator.mediaDevices.getUserMedia({ video: true }); } catch (e) { /* then by name */ }
  try { return await work(); } finally { if (stream) stream.getTracks().forEach(t => t.stop()); }
};

export class Meeting {
  // act: what the page does for this panel:
  //   service          the meeting service (broker.js)
  //   flat()           no camera in this game?
  //   ready()          may the game begin right now, or does it need a new tap?
  //   tap()            called directly in the tap that begins something
  //   play(way)        enter the game
  //   game()           the one that runs: {code, link, phone: does it run in a phone?}, or null
  //   codeIn(text)     the code in a scanned link: {code, phone}, or null       join(code, phone)   what to do with it
  //   changed()        the host's code is there, or gone
  //   release()        frees the camera, returns whether the view had to close   back()   opens it again, in a tap
  constructor(act) {
    this.act = act;
    this.room = this.reception = null; // as a host
    this.wire = null;    // as a guest without a code, until the game has it
    this.view = '';
    this.turn = 0;       // changes with everything begun or given up
    this.scans = false;
    this.settled = canScan().then(ok => { this.scans = ok; });
    $('invite').onclick = $('inviteMore').onclick = () => { $('panel').hidden = true; this.show('invite'); };
    $('meetIn').oninput = () => this.heard();
    $('meetCopy').onclick = () => this.copy($('meetCopy'), $('meetOut').value, 'Copy');
    $('meetShare').hidden = !navigator.share;
    $('meetShare').onclick = () => navigator.share({ text: $('meetOut').value }).catch(() => {});
    $('meetCopyLink').onclick = () => this.copy($('meetCopyLink'), act.game().link, 'Copy the link');
    $('meetShareLink').onclick = () => navigator.share({ url: act.game().link }).catch(() => {});
    $('meetClose').onclick = () => this.close();
    $('meetPlay').onclick = () => { act.tap(); this.enter(this.ready); };
    $('meetScan').onclick = () => this.scan(this.room ? 'offer' : 'answer');
    $('meetOffline').onclick = () => this.show('byHand');
    $('meetWifi').onclick = () => this.show('wifi');
    $('wifiName').value = load('wifiName', ''); $('wifiPassword').value = load('wifiPassword', '');
    $('wifiName').oninput = $('wifiPassword').oninput = () => this.drawWifi();
    window.addEventListener('resize', () => { if (this.drawn) this.draw(this.drawn); });
  }

  // ---- The panel
  // view: 'wait', 'ready', 'invite', 'byHand' (host without a code), 'answer' (host), 'offer' (guest), 'wifi', 'scan'.
  show(view) {
    const { act } = this, on = new Set(), game = act.game(), at = $('ar').hidden ? document.body : $('ar'); // only what is in there can be seen in WebXR
    if (this.scanner && view !== 'scan') { this.scanner.stop(); this.scanner = null; }
    if ($('meet').parentNode !== at) at.append($('meet'));
    if (view !== this.view) text($('meetSays'), '');
    this.view = view;
    this.drawn = null;
    let title = '', words = '';
    if (view === 'wait') title = 'One moment…';
    if (view === 'ready') { title = 'Ready'; words = this.room ? '' : 'The phones have found each other.'; on.add('meetPlay'); }
    if (view === 'invite') {
      title = 'Invite';
      on.add('meetWifi');
      if (game && game.code) {
        words = 'Scan this with the camera of the other phone. Or open the page there, type the code and tap “Join”.' + (game.phone ? ' Both phones must be in the same wifi, or one in the hotspot of the other.' : '');
        ['meetCode', 'qr', 'meetCopyLink'].forEach(p => on.add(p));
        if (navigator.share) on.add('meetShareLink');
        this.say(this.reception && this.reception.state !== 'open' ? 'Right now the meeting service can’t be reached, so this works only for guests who are in already. Others can join by scanning.' : '');
      } else words = this.reception && this.reception.state === 'calling' ? 'Getting a code…' : 'There is no code, because the meeting service can’t be reached. It needs internet. Without it, guests join by scanning.';
      if (this.room) on.add('meetOffline');
    }
    if (view === 'byHand') {
      title = 'A guest without internet';
      words = this.scans ? 'On the other phone, tap “Join without internet”. A code appears there. Then scan it here.' : 'This browser can’t scan. Let the guest send the text, and paste it below. Chrome on Android can scan.';
      if (this.scans) on.add('meetScan');
      on.add('meetTexts');
    }
    if (view === 'answer') { title = 'Now the other way'; words = 'Let the guest scan this.'; on.add('qr'); on.add('meetTexts'); if (this.scans) on.add('meetScan'); }
    if (view === 'offer') {
      title = 'Join without internet';
      words = 'Both phones must be in the same wifi, or one in the hotspot of the other. 1. On the host’s phone, tap “Invite”, then “A guest without internet”, and scan this. ' + (this.scans ? '2. Then scan the code that appears there.' : '2. This browser can’t scan the answer: let the host send it as a text, and paste it below. Chrome on Android can scan.');
      on.add('meetTexts');
      if (this.offer) { on.add('qr'); if (this.scans) on.add('meetScan'); }
    }
    if (view === 'wifi') { title = 'Code for a wifi or hotspot'; words = 'Type the name and password as your phone shows them. The other phone’s camera then offers to connect. The name and the password stay on this phone.'; on.add('wifiBox'); }
    if (view === 'scan') { title = { offer: 'Scan the guest’s phone', answer: 'Scan the host’s phone', link: 'Scan the host’s phone' }[this.wanted]; words = 'Hold the phones 15 to 30 cm apart, until the whole code is in the picture.'; on.add('scan'); }
    text($('meetTitle'), title); text($('meetText'), words);
    PARTS.forEach(p => { $(p).hidden = !on.has(p); });
    text($('meetScan'), view === 'answer' ? 'Scan the next guest' : this.room ? 'Scan the guest’s phone' : '2. Scan the host’s phone');
    text($('meetClose'), view === 'scan' || view === 'wifi' || view === 'byHand' ? 'Back' : game || this.released ? 'Back to the game' : 'Back');
    if (view === 'invite' && on.has('qr')) { text($('meetCode'), game.code); this.draw(game.link); }
    if (view === 'byHand') { $('meetIn').value = $('meetOut').value = ''; $('meetOutBox').hidden = true; $('meetInBox').hidden = false; }
    if (view === 'offer') { $('meetInBox').hidden = $('meetOutBox').hidden = !this.offer; if (this.offer) this.draw(this.offer); }
    if (view === 'answer') this.draw($('meetOut').value);
    if (view === 'wifi') this.drawWifi();
    $('meet').hidden = false;
    $('meet').scrollTop = 0;
    this.light(true);
  }

  get open() { return !$('meet').hidden; }
  say(words) { text($('meetSays'), words); }
  // Any trouble but a wrong text is the browser's.
  trouble(e) { reportError(e); this.say('This did not work: ' + e.message); }
  give(t) { $('meetOut').value = t; $('meetOutBox').hidden = false; }

  // As large as fits: from another phone every millimetre helps.
  draw(what) {
    this.drawn = what;
    paint($('qr'), encode(what), Math.min(innerWidth - 24, innerHeight * (innerHeight > innerWidth ? 0.62 : 0.92), 480));
  }

  drawWifi() {
    const name = $('wifiName').value, password = $('wifiPassword').value;
    save('wifiName', name); save('wifiPassword', password);
    $('qr').hidden = !name;
    this.drawn = null;
    this.say(password && password.length < 8 ? 'A wifi’s password has at least 8 signs.' : '');
    if (name) try { this.draw(wifi(name, password)); } catch (e) { $('qr').hidden = true; this.say('This is too long.'); }
  }

  // The screen must not go dark while somebody scans it.
  async light(on) {
    if (on === !!this.lit || !navigator.wakeLock) return;
    this.lit = on;
    if (!on) { if (this.lock) this.lock.release().catch(() => {}); this.lock = null; return; }
    const lock = await navigator.wakeLock.request('screen').catch(() => null);
    if (this.lit) this.lock = lock; else if (lock) lock.release().catch(() => {});
  }

  hide() {
    if (this.scanner) this.scanner.stop();
    this.scanner = null;
    this.view = '';
    this.drawn = null;
    $('meet').hidden = true;
    this.light(false);
  }

  close() {
    if (this.view === 'scan' && this.before) { this.show(this.before); return; }
    if (this.view === 'wifi' || this.view === 'byHand') { this.show('invite'); return; }
    this.hide();
    if (this.released) { this.released = false; this.act.back(); return; }
    if (!this.act.game()) this.drop();
  }

  // Gives up whatever isn't a game yet.
  drop() {
    this.turn++;
    clearTimeout(this.timer);
    const { wire, ready, room } = this;
    this.wire = this.ready = null;
    this.offer = '';
    if (ready) ready.close();
    if (wire) wire.close();
    if (room) room.close();
  }

  // Runs `work` with words on the screen when it takes long. It gets a function that tells whether it is still wanted.
  async begin(work) {
    if (!possible()) { alert('This browser can’t connect phones with each other (WebRTC is missing).'); return; }
    this.act.tap();
    if (!this.act.game()) this.drop();
    const turn = this.turn, wanted = () => turn === this.turn, slow = setTimeout(() => { if (wanted()) this.show('wait'); }, 300);
    try { await work(wanted); } catch (e) { if (wanted()) { this.show('wait'); this.trouble(e); } } finally { clearTimeout(slow); }
  }

  // The phone may ask for permissions first, and the browser then wants a new tap for the game.
  enter(way) {
    if (!this.act.ready()) { this.ready = way; this.show('ready'); return; }
    this.ready = this.wire = null;
    this.hide();
    this.act.play(way);
  }

  // ---- Host
  host() {
    return this.begin(async wanted => {
      const room = await HostRoom.load();
      if (!wanted()) { room.close(); return; }
      const reception = new Reception(this.act.service, {
        guest: wire => room.join(wire),
        change: () => { room.invite(reception.code); this.act.changed(); if (this.view === 'invite') this.show('invite'); },
      });
      this.room = room; this.reception = reception;
      room.onover = () => { reception.close(); if (this.room === room) { this.room = this.reception = null; this.released = false; this.hide(); } };
      await withCamera(!this.act.flat(), () => {});
      if (wanted()) this.enter(room);
    });
  }

  // The text of a guest who came without a code.
  async invited(t) {
    const { room, last } = this;
    // The same guest still in front of the camera: another answer would only confuse.
    if (last && last.text === t && last.room === room && !last.wire.over) { this.give(last.answer); return; }
    const line = { more: false, send: answer => { this.give(answer); this.last = { text: t, room, wire, answer }; } }, wire = new Wire(line);
    try { await wire.hear(t); } catch (e) { wire.close(); throw e; }
    if (wire.over || room.over) { wire.close(); return; }
    room.join(wire);
    const { onopen } = wire;
    wire.onopen = () => { onopen(); if (this.view === 'answer') this.say('The guest is in.'); };
    $('meetIn').value = '';
  }

  // ---- Guest
  join(code) {
    return this.begin(async wanted => {
      const wire = callHost(this.act.service, code, work => withCamera(!this.act.flat(), work));
      this.wire = wire;
      await wire.begun;
      if (wanted()) this.enter(new HostWay(wire, c => callHost(this.act.service, c), code));
    });
  }

  joinByHand() {
    return this.begin(async wanted => {
      this.show('offer');
      this.say('One moment…');
      const wire = this.wire = new Wire({ more: false, send: t => { if (!wanted()) return; this.offer = t; this.give(t); $('meetIn').value = ''; this.show('offer'); this.say(''); } });
      const gone = () => { if (this.wire === wire) { this.wire = this.ready = null; this.offer = ''; this.show('offer'); this.say('The host’s phone is gone. Go back and begin again.'); } };
      wire.onclose = gone;
      wire.onopen = () => {
        clearTimeout(this.timer);
        if (this.wire !== wire) return;
        const way = new HostWay(wire, c => callHost(this.act.service, c)), { onclose } = wire;
        wire.onclose = () => { gone(); onclose(); };
        this.ready = way;
        this.show('ready');
      };
      await withCamera(!this.act.flat(), () => wire.call());
    });
  }

  async answered(t) {
    const { wire } = this;
    if (!wire || wire.pc.remoteDescription) return;
    await wire.hear(t);
    $('meetIn').blur();
    this.say('Looking for the other phone…');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.wire === wire && !wire.open) this.say(NOT_FOUND); }, PATIENCE);
  }

  // ---- Reading what the other phone shows
  // wanted: 'offer' (of a guest), 'answer' (of the host), 'link' (with a code).
  async scan(wanted) {
    this.wanted = wanted;
    this.before = wanted === 'offer' ? 'byHand' : this.view;
    if (this.act.game() && this.act.release()) this.released = true;
    const back = this.before;
    this.show('scan');
    const scanner = this.scanner = new Scanner($('scan'), t => this.seen(t, wanted, back));
    try { await scanner.start(); } catch (e) { if (this.scanner === scanner) this.say(e.name === 'NotAllowedError' ? 'The camera is not allowed for this page. Allow it in the browser’s site settings.' : 'The camera did not start: ' + e.message); }
  }

  seen(t, wanted, back) {
    if (this.view !== 'scan' || this.reading) return false;
    if (wanted === 'link') {
      const c = this.act.codeIn(t);
      if (!c) { this.say('This code is not of a game here. Open it with the phone’s own camera.'); return false; }
      this.hide();
      this.act.join(c.code, c.phone);
      return true;
    }
    this.reading = true;
    (wanted === 'offer' ? this.invited(t) : this.answered(t).then(() => { this.show(back); this.say('Looking for the other phone…'); }))
      .then(() => { if (wanted === 'offer') this.show('answer'); }, e => this.say(e.message)).then(() => { this.reading = false; });
    return false; // show() ends the scan when it was right
  }

  // The text field, for both.
  async heard() {
    const t = $('meetIn').value;
    if (!t.trim() || this.hearing) return;
    this.hearing = true;
    this.say('');
    try {
      if (this.room) { await this.invited(t); this.say('Send this answer back. Then the next guest can come.'); } else await this.answered(t);
    } catch (e) { this.say(e.message); }
    this.hearing = false;
    if ($('meetIn').value !== t) this.heard(); // another one came meanwhile
  }

  async copy(button, what, label) {
    let done = false;
    try { await navigator.clipboard.writeText(what); done = true; } catch (e) {
      const t = document.createElement('textarea'); // older browsers, or no permission
      t.value = what;
      $('meet').append(t);
      t.select();
      done = document.execCommand('copy');
      t.remove();
    }
    text(button, done ? 'Copied' : 'Not copied');
    clearTimeout(this.said);
    this.said = setTimeout(() => text(button, label), 1500);
  }
}
