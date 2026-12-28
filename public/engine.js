/* Mesin aturan Truf. Dipakai bersama oleh server dan browser.
   Semua state berupa JSON biasa supaya mudah disimpan dan dikirim. */
(() => {
  const SUITS = ['S', 'H', 'D', 'C']; // urutan kekuatan bila penawaran tertinggi seri
  const SUIT_NAME = { S: 'sekop', H: 'hati', D: 'wajik', C: 'keriting' };
  const RANK_NAME = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

  /* Aturan yang boleh diubah pembuat kamar. Yang bertanda DUGAAN belum
     ditegaskan oleh pemilik gim. */
  const DEFAULT_RULES = {
    rounds: 5,            // DUGAAN: jumlah ronde per permainan
    exact: 'bid',         // dipilih pemilik gim: 'bid' = tepat dapat poin sebesar tebakan, 'zero' = 0
    loweredZero: true,    // DUGAAN: tebakan yang menjadi 0 karena diturunkan tetap dapat bonus
    trumpLead: 'broken',  // DUGAAN: 'broken' = truf boleh membuka trik setelah pernah keluar, 'free' = bebas
    trumpFace: 'closed',  // truf untuk memotong ditaruh tertutup sampai trik lengkap; 'open' = terbuka.
                          // DUGAAN: truf yang membuka trik, dan yang mengikutinya, tetap terbuka
  };
  const CHOICES = {
    rounds: [1, 5, 10, 13], exact: ['bid', 'zero'], loweredZero: [true, false], trumpLead: ['broken', 'free'], trumpFace: ['closed', 'open'],
  };
  const cleanRules = (r) => {
    const out = { ...DEFAULT_RULES };
    for (const k in CHOICES) if (r && CHOICES[k].includes(r[k])) out[k] = r[k];
    return out;
  };

  const suit = (c) => c[0];
  const suitOf = (p) => p.suit || suit(p.card); // kartu di meja bisa tertutup, tetapi jenisnya pasti truf
  const rank = (c) => +c.slice(1);
  const rankName = (c) => RANK_NAME[rank(c)] || String(rank(c));
  const bidValue = (c) => { const r = rank(c); return r === 14 ? 1 : r > 10 ? 0 : r; };
  const cardName = (c) => `${rankName(c)} ${SUIT_NAME[suit(c)]}`;
  const next = (s) => (s + 1) % 4;

  function randomInt(n) {
    const lim = Math.floor(2 ** 32 / n) * n, buf = new Uint32Array(1);
    do globalThis.crypto.getRandomValues(buf); while (buf[0] >= lim);
    return buf[0] % n;
  }
  function deck() {
    const d = SUITS.flatMap((s) => Array.from({ length: 13 }, (_, i) => s + (i + 2)));
    for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
    return d;
  }
  const SHOW = 'SHCD'; // hitam-merah berselang agar mudah dibaca
  const sortHand = (h) => h.sort((a, b) => SHOW.indexOf(suit(a)) - SHOW.indexOf(suit(b)) || rank(b) - rank(a));

  function newGame(rules) {
    return deal({ rules: cleanRules(rules), round: 0, totals: [0, 0, 0, 0], history: [] });
  }
  function deal(g, cards = deck()) {
    g.round++;
    g.phase = 'bid';
    g.hands = [0, 1, 2, 3].map((s) => sortHand(cards.slice(s * 13, s * 13 + 13)));
    g.bidCards = [null, null, null, null];
    g.bids = null;      // nilai penawaran yang berlaku, setelah naik/turun
    g.delta = 0;
    g.decider = null;
    g.trump = null;
    g.mode = null;      // 'atas' | 'bawah'
    g.won = [0, 0, 0, 0];
    g.trick = [];       // [{seat, card}]
    g.last = null;
    g.turn = null;
    g.trumpOut = false;
    return g;
  }
  const fail = (m) => { throw new Error(m); };

  function bid(g, seat, card) {
    if (g.phase !== 'bid') fail('Bukan waktunya menawar.');
    if (g.bidCards[seat]) fail('Anda sudah menawar.');
    if (!g.hands[seat].includes(card)) fail('Kartu penawaran harus ada di tangan Anda.');
    g.bidCards[seat] = card;
    if (g.bidCards.every(Boolean)) reveal(g);
  }
  function reveal(g) {
    g.bids = g.bidCards.map(bidValue);
    let top = 0;
    for (let s = 1; s < 4; s++) {
      const d = g.bids[s] - g.bids[top];
      if (d > 0 || (d === 0 && SUITS.indexOf(suit(g.bidCards[s])) < SUITS.indexOf(suit(g.bidCards[top])))) top = s;
      // Dua kartu gambar sejenis (mis. K dan Q sekop) sama-sama 0: angka kartu lebih tinggi menang.
      else if (d === 0 && suit(g.bidCards[s]) === suit(g.bidCards[top]) && rank(g.bidCards[s]) > rank(g.bidCards[top])) top = s;
    }
    g.decider = top;
    g.trump = suit(g.bidCards[top]);
    g.phase = 'reveal';
  }
  /* Dipanggil setelah semua pemain sempat melihat tawaran yang dibuka. */
  function settle(g) {
    if (g.phase !== 'reveal') return;
    if (sum(g.bids) === 13) { g.phase = 'adjust'; g.turn = g.decider; } else startPlay(g);
  }
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const applyDelta = (bids, d) => bids.map((b) => Math.max(0, b + d)); // DUGAAN: tidak pernah di bawah 0
  const deltaRange = (bids) => ({ up: 13 - Math.max(...bids), down: Math.max(...bids) });

  function adjust(g, seat, delta) {
    if (g.phase !== 'adjust' || seat !== g.decider) fail('Bukan Anda penentunya.');
    const r = deltaRange(g.bids);
    if (!Number.isInteger(delta) || !delta || delta > r.up || -delta > r.down) fail('Jumlah naik atau turun tidak berlaku.');
    g.delta = delta;
    g.bids = applyDelta(g.bids, delta);
    startPlay(g);
  }
  function startPlay(g) {
    g.mode = sum(g.bids) > 13 ? 'atas' : 'bawah';
    g.phase = 'play';
    g.turn = g.decider;
  }

  /* v boleh berupa state penuh atau tampilan satu pemain. */
  function legal(v, hand) {
    if (v.trick.length) {
      const same = hand.filter((c) => suit(c) === suitOf(v.trick[0]));
      return same.length ? same : hand.slice();
    }
    if (v.rules.trumpLead === 'broken' && !v.trumpOut) {
      const non = hand.filter((c) => suit(c) !== v.trump);
      if (non.length) return non;
    }
    return hand.slice();
  }
  const beats = (a, b, trump) => (suit(a) === suit(b) ? rank(a) > rank(b) : suit(a) === trump);
  const winning = (trick, trump) => trick.reduce((w, p) => (beats(p.card, w.card, trump) ? p : w));

  function play(g, seat, card) {
    if (g.phase !== 'play' || g.turn !== seat) fail('Belum giliran Anda.');
    const hand = g.hands[seat];
    if (!hand.includes(card)) fail('Kartu itu tidak ada di tangan Anda.');
    if (!legal(g, hand).includes(card)) {
      fail(g.trick.length ? `Anda masih punya ${SUIT_NAME[suit(g.trick[0].card)]}, jadi wajib mengikuti.` : 'Truf belum boleh dipakai untuk membuka.');
    }
    hand.splice(hand.indexOf(card), 1);
    const cut = g.trick.length > 0 && suit(card) === g.trump && suitOf(g.trick[0]) !== g.trump;
    g.trick.push(cut && g.rules.trumpFace === 'closed' ? { seat, card, closed: true } : { seat, card });
    if (suit(card) === g.trump) g.trumpOut = true;
    if (g.trick.length === 4) { g.phase = 'trick'; g.turn = winning(g.trick, g.trump).seat; } else g.turn = next(seat);
  }
  /* Dipanggil setelah pemain sempat melihat empat kartu di meja. */
  function collect(g) {
    if (g.phase !== 'trick') return;
    g.won[g.turn]++;
    g.last = { cards: g.trick, winner: g.turn };
    g.trick = [];
    g.phase = 'play';
    if (!g.hands[0].length) finish(g);
  }
  function score({ bid, won, mode, rules, lowered = false }) {
    const d = won - bid;
    if (!d) {
      if (bid === 0) return lowered && !rules.loweredZero ? 0 : mode === 'bawah' ? 10 : 5;
      return rules.exact === 'bid' ? bid : 0;
    }
    if (mode === 'bawah') return d < 0 ? d : -2 * d;
    return d < 0 ? 2 * d : -d;
  }
  function finish(g) {
    const points = g.bids.map((b, s) => score({
      bid: b, won: g.won[s], mode: g.mode, rules: g.rules, lowered: g.delta < 0 && bidValue(g.bidCards[s]) > 0,
    }));
    g.totals = g.totals.map((t, s) => t + points[s]);
    g.history.push({ bids: g.bids, won: g.won.slice(), points, mode: g.mode, trump: g.trump });
    g.turn = null;
    g.phase = g.round >= g.rules.rounds ? 'over' : 'score';
  }

  /* Hanya yang berhak dilihat pemain di kursi itu. */
  function view(g, seat) {
    const { hands, bidCards, ...pub } = g;
    const open = g.phase !== 'bid';
    return {
      ...pub, seat, hand: hands[seat],
      trick: g.trick.map((p) => (p.closed && g.phase === 'play' && p.seat !== seat ? { seat: p.seat, card: null, suit: g.trump, closed: true } : p)), counts: hands.map((h) => h.length),
      hasBid: bidCards.map(Boolean),
      bidCards: bidCards.map((c, s) => (open || s === seat ? c : null)),
    };
  }

  /* Bot hanya menerima view(), jadi tidak bisa mengintip kartu orang lain. */
  function estimate(hand, trump) {
    let e = 0;
    for (const s of SUITS) {
      const r = hand.filter((c) => suit(c) === s).map(rank), n = r.length;
      if (r.includes(14)) e += 0.95;
      if (r.includes(13)) e += n > 1 ? 0.7 : 0.35;
      if (r.includes(12) && n > 2) e += 0.35;
      if (s === trump) e += Math.max(0, n - 3) * 0.75;
      else if (trump && n < 2) e += 0.5;
    }
    return e;
  }
  function botMove(real) {
    // Truf tertutup milik lawan ditaksir bernilai tengah.
    const v = { ...real, trick: real.trick.map((p) => (p.card ? p : { ...p, card: p.suit + 8 })) };
    const { hand, seat } = v;
    if (v.phase === 'bid') {
      let best = null, cost = Infinity;
      for (const c of hand) {
        const len = hand.filter((x) => suit(x) === suit(c)).length;
        const k = Math.abs(bidValue(c) - estimate(hand, suit(c))) - len * 0.05;
        if (k < cost) { cost = k; best = c; }
      }
      return { type: 'bid', card: best };
    }
    if (v.phase === 'adjust') {
      const up = estimate(hand, v.trump) >= v.bids[seat] && deltaRange(v.bids).up > 0;
      return { type: 'adjust', delta: up ? 1 : -1 };
    }
    const ok = legal(v, hand).sort((a, b) => (suit(a) === v.trump) - (suit(b) === v.trump) || rank(a) - rank(b));
    const need = v.bids[seat] - v.won[seat];
    if (!v.trick.length) return { type: 'play', card: need > 0 ? ok.reduce((a, b) => (rank(b) > rank(a) ? b : a)) : ok.reduce((a, b) => (rank(b) < rank(a) ? b : a)) };
    const top = winning(v.trick, v.trump).card;
    const win = ok.filter((c) => beats(c, top, v.trump)), lose = ok.filter((c) => !win.includes(c));
    const last = v.trick.length === 3;
    let card;
    if (need > 0) card = win.length ? (last || suit(win[0]) === v.trump ? win[0] : win.at(-1)) : lose[0];
    else card = lose.length ? lose.reduce((a, b) => (rank(b) > rank(a) ? b : a)) : last ? win.at(-1) : win[0];
    return { type: 'play', card };
  }
  function act(g, seat, m) {
    if (m.type === 'bid') bid(g, seat, m.card);
    else if (m.type === 'adjust') adjust(g, seat, m.delta);
    else if (m.type === 'play') play(g, seat, m.card);
    else fail('Perintah tidak dikenal.');
  }

  globalThis.Truf = {
    randomInt, suitOf, SUITS, SUIT_NAME, DEFAULT_RULES, CHOICES, cleanRules, suit, rank, rankName, bidValue, cardName,
    newGame, deal, bid, adjust, play, settle, collect, score, act, view, legal, botMove, applyDelta, deltaRange, sum, next,
  };
})();
