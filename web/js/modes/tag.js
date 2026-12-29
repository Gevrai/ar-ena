// Tag: what only this minigame says. The mark over "it" is drawn for all.
const TAGGED = 10, NEW = 11;

export const tag = {
  key: 'tag',

  says(e, me, name) {
    if (e.kind !== TAGGED && e.kind !== NEW) return null;
    if (e.slot === me) return { text: 'You are it!', ms: 1100, buzz: [60, 40, 60] };
    if (e.kind === TAGGED && e.other === me) return { text: `${name(e.slot)} is it now`, ms: 900, buzz: 25 };
    return e.kind === NEW ? { text: `${name(e.slot)} is it`, ms: 1200 } : null;
  },
};
