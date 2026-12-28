/* Satu meja: menjalankan giliran, bot, dan batas waktu.
   Server memakai satu Table per kamar; mode latihan memakainya di browser. */
(() => {
  const T = globalThis.Truf;
  const BOT_NAMES = ['Bang Jago', 'Mpok Ati', 'Kang Ujang', 'Bude Sri'];

  class Table {
    constructor({ rules, onChange, turnMs = 60000, graceMs = 12000, speed = 1 }) {
      Object.assign(this, { rules: T.cleanRules(rules), onChange, turnMs, graceMs, speed });
      this.seats = [null, null, null, null]; // {name, bot, online, offAt}
      this.game = null;
      this.ready = new Set();
      this.timer = null;
      this.key = '';
      this.since = 0;
    }
    addBot(seat) {
      const used = this.seats.map((s) => s?.name);
      this.seats[seat] = { name: BOT_NAMES.find((n) => !used.includes(n)) || `Bot ${seat + 1}`, bot: true, online: true };
    }
    start() {
      this.seats.forEach((s, i) => s || this.addBot(i));
      this.game = T.newGame(this.rules);
      this.ready.clear();
      this.changed();
    }
    act(seat, move) { T.act(this.game, seat, move); this.changed(); }
    setReady(seat) {
      if (this.game?.phase !== 'score') return;
      this.ready.add(seat);
      this.changed();
    }
    changed() {
      if (this.game?.phase === 'score' && this.seats.every((s, i) => s.bot || !s.online || this.ready.has(i)) && this.seats.some((s) => !s.bot && s.online)) this.nextRound();
      this.schedule();
      this.onChange();
    }
    nextRound() { this.ready.clear(); T.deal(this.game); }
    actors() {
      const g = this.game;
      if (!g) return [];
      if (g.phase === 'bid') return [0, 1, 2, 3].filter((s) => !g.bidCards[s]);
      return g.phase === 'adjust' || g.phase === 'play' ? [g.turn] : [];
    }
    /* Kapan kursi ini dimainkan otomatis. Infinity berarti ditunggu terus. */
    due(i) {
      const s = this.seats[i];
      if (s.bot) return this.since + (600 + 250 * i) * this.speed;
      const limit = this.since + this.turnMs;
      return s.online ? limit : Math.min(limit, Math.max(this.since, s.offAt || 0) + this.graceMs);
    }
    deadline() {
      const h = this.actors().filter((i) => !this.seats[i].bot).map((i) => this.due(i));
      return h.length ? Math.min(...h) : Infinity;
    }
    schedule() {
      clearTimeout(this.timer);
      this.timer = null;
      const g = this.game;
      if (!g || g.phase === 'over') return;
      const key = [g.round, g.phase, g.phase === 'bid' ? '' : g.turn, T.sum(g.won), g.trick.length].join();
      if (key !== this.key) { this.key = key; this.since = Date.now(); }
      let at;
      if (g.phase === 'trick') at = this.since + (g.trick.some((p) => p.closed) ? 2600 : 1500) * this.speed;
      else if (g.phase === 'reveal') at = this.since + 3500 * this.speed;
      else if (g.phase === 'score') at = this.since + this.turnMs;
      else at = Math.min(...this.actors().map((i) => this.due(i)));
      if (at !== Infinity) this.timer = setTimeout(() => this.tick(), Math.max(0, at - Date.now()));
    }
    tick() {
      const g = this.game, now = Date.now() + 5;
      if (g.phase === 'trick') T.collect(g);
      else if (g.phase === 'reveal') T.settle(g);
      else if (g.phase === 'score') { if (now >= this.since + this.turnMs) this.nextRound(); }
      else for (const i of this.actors()) if (this.due(i) <= now) T.act(g, i, T.botMove(T.view(g, i)));
      this.changed();
    }
    view(seat) {
      const left = this.deadline() - Date.now();
      return {
        seat, rules: this.rules,
        seats: this.seats.map((s) => s && { name: s.name, bot: !!s.bot, online: s.online, mic: !!s.mic }),
        ready: [...this.ready],
        left: Number.isFinite(left) ? Math.max(0, left) : null, turnMs: Number.isFinite(this.turnMs) ? this.turnMs : null,
        game: this.game && T.view(this.game, seat),
      };
    }
    stop() { clearTimeout(this.timer); this.timer = null; }
  }
  globalThis.TrufTable = Table;
})();
