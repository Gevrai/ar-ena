// Zombies: what only this minigame says. The mark over each zombie is drawn for all.
const CAUGHT = 10, POINTS = 11, FIRST = 12, OFF = 13;

export const zombies = {
  key: 'zombies',

  says(e, me, name) {
    const own = e.slot === me;
    if (e.kind === FIRST) return own ? { text: 'You are the zombie!', ms: 1500, buzz: [60, 40, 60] } : { text: `${name(e.slot)} is the zombie`, ms: 1500 };
    if (e.kind === OFF) return { text: own ? 'Catch them!' : 'The zombie is loose!', ms: 900, buzz: 30 };
    if (e.kind === CAUGHT) return own ? { text: 'You are a zombie now', ms: 1400, buzz: [90, 50, 160] } : { text: e.other === me ? `You caught ${name(e.slot)}!` : `${name(e.slot)} is caught`, ms: 900, buzz: e.other === me ? [40, 40, 80] : 0 };
    if (e.kind === POINTS && own && e.strength >= 1) return { text: `+${Math.round(e.strength)}`, ms: 1200 };
    return null;
  },
};
