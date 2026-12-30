// Teams in the minigames that have them: the own choice, who is in which, and for the host moving somebody and mixing.
// The room keeps the teams; playing alone, LocalGame does.
const make = (tag, box, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; box.append(e); return e; };
const WORDS = ['None', '1', '2'];
const ORDER = [1, 2, 0];

// The row "Team 1 2 None". pick(team); mix: only where the host may.
export class TeamRow {
  constructor(box, pick, mix) {
    this.box = box;
    make('span', box, 'word', 'Your team');
    this.buttons = ORDER.map(t => { const b = make('button', box, '', WORDS[t]); b.onclick = () => pick(t); b.dataset.team = t; return b; });
    if (mix) { this.mix = make('button', box, 'mix', 'Mix'); this.mix.onclick = mix; }
  }

  show(on, team, host) {
    this.box.hidden = !on;
    this.buttons.forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.team === team)));
    if (this.mix) this.mix.hidden = !host;
  }
}

// Does this room know teams and game nights? An older one doesn't say anybody's team.
export const known = room => !!room && !!room.players[0] && room.players[0].team !== undefined;

// In the list of players: the team, and for the host a button that moves a person on to the next one.
export const mark = (row, p, host, own, wish) => {
  const team = p.team || 0, word = team ? `Team ${team}` : 'No team';
  if (host && !own && !p.bot) {
    const b = make('button', row, 'team', word);
    b.setAttribute('aria-label', `${p.name}: ${word}. Tap to move.`);
    b.onclick = () => wish({ team: (team + 1) % 3, slot: p.slot });
  } else make('small', row, 'team', word);
};
