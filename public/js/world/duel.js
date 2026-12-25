// A duel against another player. Each player chooses in secret on their own screen.
// The server plays the round once both have chosen, and both screens show it.
import { api } from '../api.js';
import { actionButton, el, showMessage } from '../ui.js';
import { Arena, ENEMY_SPOTS, HERO_AT } from './arena.js';
import { createHero } from './assets.js';
import { wait } from './engine.js';
import { skillMoves, weaponMoves } from './moves.js';

const POLL = 700; // milliseconds between questions to the server

export class Duel extends Arena {
  // Plays the whole duel, and resolves when the player closes the result.
  async run({ duel }) {
    this.duel = duel;
    this.potions = []; // not used in duels, so that no items are at stake
    this.shown = duel.turnNo; // how many rounds this screen has played
    const fighters = await Promise.all([duel.me, 1 - duel.me].map(async (i) => {
      const fighter = duel.fighters[i];
      return { actor: await createHero(fighter.hero, fighter), player: fighter, at: i === duel.me ? HERO_AT : ENEMY_SPOTS[1][0],
        name: `${fighter.name}, level ${fighter.level}`, hp: fighter.hp, maxHp: fighter.maxHp };
    }));
    await this.open({ fighters, area: 'town', view: 3.7 });
    this.opponent = fighters[1].player.name;
    this.leaveButton = actionButton('Leave duel', () => api('DELETE', `/duels/${duel._id}`), { class: 'leave-duel' });
    this.panel.append(this.leaveButton);
    try {
      return await new Promise((resolve) => {
        this.finish = resolve;
        if (duel.chosen) this.waitForOpponent();
        else this.showActions(this.mine());
        this.watch();
      });
    } finally {
      this.duel = null;
      this.close();
    }
  }

  mine() {
    return { potionWait: 0, ...this.duel.fighters[this.duel.me] };
  }

  waitForOpponent() {
    this.busy = true;
    this.waiting = true;
    this.turnText.textContent = `Waiting for ${this.opponent}`;
  }

  choose(action) {
    if (!this.waiting) super.choose(action); // the choice for this round is already made
  }

  async playRound({ action, block }) {
    this.sound.play('click');
    try {
      const duel = await api('POST', `/duels/${this.duel._id}/turn`, { action, block: Boolean(block), turnNo: this.duel.turnNo });
      if (duel.turnNo === this.shown && duel.status === 'active') this.waitForOpponent();
      await this.update(duel);
    } catch (error) {
      this.queued = null;
      if (this.duel) this.showActions(this.mine());
      throw error;
    }
  }

  // Asks for news until the duel is over.
  async watch() {
    const { _id } = this.duel;
    while (this.duel?._id === _id && this.duel.status === 'active') {
      await new Promise((resolve) => { setTimeout(resolve, POLL); });
      if (this.playing || !this.duel) continue;
      try {
        await this.update(await api('GET', `/duels/${_id}`));
      } catch (error) {
        showMessage(error.message, true);
        if (error.status === 404) this.finish();
      }
    }
  }

  // Shows whatever is new since the last answer from the server.
  async update(duel) {
    if (this.playing || !this.duel || this.duel.status === 'finished' || duel.turnNo < this.shown) return;
    this.duel = duel;
    const isNew = this.shown < duel.turnNo;
    if (isNew) {
      this.playing = true;
      this.waiting = false;
      this.busy = true;
      while (this.shown < duel.turnNo) {
        await this.act(duel.turns[this.shown]);
        this.shown += 1;
      }
      this.playing = false;
    }
    if (duel.status === 'finished') this.showResult();
    else if (isNew) this.showActions(this.mine());
    else if (!this.busy && duel.opponentChosen) this.turnText.textContent = `${this.opponent} is ready. Your turn`;
  }

  async act({ blows, hp }) {
    const { engine, duel } = this;
    const sides = [{ from: this.hero, to: this.enemies[0], i: duel.me }, { from: this.enemies[0], to: this.hero, i: 1 - duel.me }];
    for (const { from, to, i } of sides) {
      const blow = blows[i];
      const who = i === duel.me ? 'You' : this.opponent;
      const verb = i === duel.me ? ['use', 'attack'] : ['uses', 'attacks'];
      this.turnText.textContent = blow.skill ? `${who} ${verb[0]} ${blow.skillName}` : `${who} ${verb[1]}`;
      const move = blow.skill ? skillMoves[blow.skill] : weaponMoves[from.player.weapon?.range];
      await (move ?? weaponMoves.melee)(this.view(from, to), () => {
        this.land(to, blow);
        if (blow.blocked) this.turnText.textContent = i === duel.me ? `${this.opponent} blocked it` : 'You blocked it';
      });
      await wait(engine, 0.2);
    }
    for (const { from, i } of sides) if (blows[i].healed) this.heal(from, blows[i].healed);
    for (const { from, i } of sides) this.setHealth(from, hp[i]);
    await Promise.all(sides.filter(({ from }) => from.hp === 0).map(({ from }) => this.fall(from)));
  }

  showResult() {
    const { winner, won, endedBy } = this.duel;
    const [title, text] = winner === null ? ['A draw', 'You both fell at the same moment.']
      : won ? ['You win', { left: `${this.opponent} left the duel.`, time: `${this.opponent} took too long.` }[endedBy] ?? `You defeated ${this.opponent}.`]
        : [`${this.opponent} wins`, { left: 'You left the duel.', time: 'You took too long to choose.' }[endedBy] ?? 'Better luck next time.'];
    this.engine.speed = 1;
    this.queued = null;
    this.turnText.textContent = '';
    this.leaveButton.remove();
    this.sound.play(won ? 'win' : 'lose');
    if (won) this.hero.actor.playOnce('cheer', 0.9);
    this.actions.replaceChildren(el('div', { class: 'result' }, el('h2', {}, title),
      el('p', {}, `${text} Duels are only for honor: no gold or items change hands.`),
      actionButton('Continue', () => this.finish())));
    this.actions.querySelector('button').focus();
  }
}
