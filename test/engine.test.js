import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/engine.js';
const T = globalThis.Truf;
const R = T.DEFAULT_RULES;
const g0 = (cards, rules) => {
  const g = T.newGame(rules);
  // beri setiap pemain kartu tawaran yang diinginkan
  const all = T.SUITS.flatMap((s) => Array.from({ length: 13 }, (_, i) => s + (i + 2))).filter((c) => !cards.includes(c));
  g.round = 0;
  T.deal(g, cards.flatMap((c, i) => [c, ...all.slice(i * 12, i * 12 + 12)]));
  return g;
};
const bidAll = (g, cards) => { cards.forEach((c, s) => T.bid(g, s, c)); assert.equal(g.phase, 'reveal'); T.settle(g); };
const s = (bid, won, mode, extra) => T.score({ bid, won, mode, rules: R, ...extra });

test('aturan 1: penawaran tersembunyi sampai semua menawar', () => {
  const c = ['S4', 'H3', 'D2', 'C5'], g = g0(c);
  T.bid(g, 0, 'S4');
  const v = T.view(g, 1);
  assert.deepEqual(v.hasBid, [true, false, false, false]);
  assert.ok(!JSON.stringify(v).includes('"S4"'));
  assert.equal(v.hands, undefined);
  T.bid(g, 1, 'H3'); T.bid(g, 2, 'D2'); T.bid(g, 3, 'C5');
  assert.deepEqual(T.view(g, 1).bidCards, c);
});
test('aturan 2: kartu penawaran harus dimiliki', () => {
  const g = g0(['S4', 'H3', 'D2', 'C5']);
  assert.throws(() => T.bid(g, 0, 'C5'), /harus ada/);
  assert.equal(g.hands[0].length, 13);
});
test('nilai kartu dan penentu; seri memakai urutan jenis', () => {
  assert.deepEqual(['S14', 'S13', 'S12', 'S11', 'S10', 'S2'].map(T.bidValue), [1, 0, 0, 0, 10, 2]);
  const c = ['C5', 'H5', 'D2', 'S2'], g = g0(c); bidAll(g, c);
  assert.equal(g.trump, 'H'); assert.equal(g.decider, 1); assert.equal(g.mode, 'atas'); assert.equal(g.turn, 1);
});
test('aturan 3: total 13, penentu menggeser semua', () => {
  const c = ['S6', 'H2', 'D3', 'C2'], g = g0(c); bidAll(g, c);
  assert.equal(g.phase, 'adjust'); assert.equal(g.decider, 0);
  assert.throws(() => T.adjust(g, 1, -2), /penentu/);
  assert.throws(() => T.adjust(g, 0, 0));
  assert.throws(() => T.adjust(g, 0, 8));
  T.adjust(g, 0, -2);
  assert.deepEqual(g.bids, [4, 0, 1, 0]); assert.equal(g.mode, 'bawah');
  const h = g0(c); bidAll(h, c); T.adjust(h, 0, 1);
  assert.deepEqual(h.bids, [7, 3, 4, 3]); assert.equal(h.mode, 'atas');
  const k = g0(c); bidAll(k, c); T.adjust(k, 0, -3);
  assert.deepEqual(k.bids, [3, 0, 0, 0]);
});
test('aturan 4: main bawah', () => { assert.deepEqual([s(4, 3, 'bawah'), s(4, 5, 'bawah'), s(4, 6, 'bawah')], [-1, -2, -4]); });
test('aturan 5: main atas', () => { assert.deepEqual([s(4, 3, 'atas'), s(4, 2, 'atas'), s(4, 5, 'atas')], [-2, -4, -1]); });
test('aturan 6: bonus penawaran 0', () => { assert.deepEqual([s(0, 0, 'bawah'), s(0, 0, 'atas')], [10, 5]); });
test('aturan 7: penawaran 0 yang berlebih', () => { assert.deepEqual([s(0, 1, 'bawah'), s(0, 1, 'atas'), s(0, 3, 'bawah')], [-2, -1, -6]); });
test('aturan dugaan bisa diubah', () => {
  assert.equal(s(4, 4, 'atas'), 4);
  assert.equal(s(4, 4, 'atas', { rules: { ...R, exact: 'zero' } }), 0);
  assert.equal(s(0, 0, 'bawah', { lowered: true }), 10);
  assert.equal(s(0, 0, 'bawah', { lowered: true, rules: { ...R, loweredZero: false } }), 0);
  assert.deepEqual(T.cleanRules({ rounds: 999, exact: 'x', jahat: 1 }), R);
});
test('wajib ikut jenis, truf mengalahkan, truf belum boleh membuka', () => {
  const base = { rules: R, trump: 'H', trumpOut: false };
  assert.deepEqual(T.legal({ ...base, trick: [{ card: 'S3' }] }, ['S5', 'H2']), ['S5']);
  assert.deepEqual(T.legal({ ...base, trick: [{ card: 'D3' }] }, ['S5', 'H2']), ['S5', 'H2']);
  assert.deepEqual(T.legal({ ...base, trick: [] }, ['S5', 'H2']), ['S5']);
  assert.deepEqual(T.legal({ ...base, trick: [] }, ['H2']), ['H2']);
  assert.deepEqual(T.legal({ ...base, rules: { ...R, trumpLead: 'free' }, trick: [] }, ['S5', 'H2']), ['S5', 'H2']);
  const g = { ...base, phase: 'play', turn: 0, hands: [['S14'], ['S3'], ['H2'], ['D14']], won: [0, 0, 0, 0], trick: [] };
  ['S14', 'S3', 'H2', 'D14'].forEach((c, i) => T.play(g, i, c));
  assert.equal(g.phase, 'trick'); assert.equal(g.turn, 2);
});
test('200 permainan bot selesai dengan sah', () => {
  let adj = 0;
  for (let n = 0; n < 200; n++) {
    const g = T.newGame({ rounds: 1 });
    while (g.phase !== 'over') {
      if (g.phase === 'trick') { T.collect(g); continue; }
      if (g.phase === 'reveal') { T.settle(g); continue; }
      if (g.phase === 'adjust') adj++;
      const seat = g.phase === 'bid' ? g.bidCards.indexOf(null) : g.turn;
      T.act(g, seat, T.botMove(T.view(g, seat)));
    }
    assert.equal(T.sum(g.won), 13);
    assert.notEqual(T.sum(g.bids), 13);
  }
  assert.ok(adj > 0);
});

test('setiap truf tertutup bagi lawan sampai trik lengkap', () => {
  const mk = (rules) => ({ rules: { ...R, ...rules }, trump: 'H', trumpOut: false, phase: 'play', turn: 0, round: 1, bids: [1, 1, 1, 1], bidCards: ['S2', 'S2', 'S2', 'S2'],
    hands: [['S14'], ['S3'], ['H9'], ['H2']], won: [0, 0, 0, 0], trick: [] });
  const g = mk({});
  T.play(g, 0, 'S14'); T.play(g, 1, 'S3'); T.play(g, 2, 'H9');
  const lawan = T.view(g, 3);
  assert.deepEqual(lawan.trick[2], { seat: 2, card: null, suit: 'H', closed: true });
  assert.ok(!JSON.stringify(lawan).includes('H9'));
  assert.equal(T.view(g, 2).trick[2].card, 'H9');
  assert.equal(T.botMove(lawan).card, 'H2');
  T.play(g, 3, 'H2');
  assert.equal(g.turn, 2);
  assert.equal(T.view(g, 3).trick[2].card, 'H9');
  const o = mk({ trumpFace: 'open' }); T.play(o, 0, 'S14'); T.play(o, 1, 'S3'); T.play(o, 2, 'H9');
  assert.equal(T.view(o, 3).trick[2].card, 'H9');
  const l = mk({}); l.hands[0] = ['H14']; T.play(l, 0, 'H14');
  const v = T.view(l, 1);
  assert.deepEqual(v.trick[0], { seat: 0, card: null, suit: 'H', closed: true });
  assert.deepEqual(T.legal(v, ['S3', 'H4']), ['H4']); // tetap wajib mengikuti truf
});
