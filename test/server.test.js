import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createServer } from '../server.js';
const T = globalThis.Truf;

function client(port, log) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const c = { ws, state: null, errors: [], subs: new Set(), send: (m) => ws.send(JSON.stringify(m)) };
  c.audio = [];
  ws.on('message', (d, bin) => {
    if (bin) { c.audio.push(d); c.subs.forEach((f) => f()); return; }
    const m = JSON.parse(d);
    if (m.type === 'state') { c.state = m; log?.(c, m, String(d)); }
    if (m.type === 'token') c.token = m.token;
    if (m.type === 'error') c.errors.push(m.message);
    if (m.type === 'gone') c.gone = true;
    c.subs.forEach((f) => f());
  });
  c.until = (f) => new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('waktu habis: ' + f)), 15000);
    const go = () => { if (f(c)) { clearTimeout(t); c.subs.delete(go); ok(c); } };
    c.subs.add(go); go();
  });
  c.open = new Promise((r) => ws.on('open', r));
  return c;
}
async function boot(opt) {
  const srv = createServer({ speed: 0.01, perSecond: 1e5, ...opt });
  await new Promise((r) => srv.listen(0, r));
  return { srv, port: srv.address().port };
}

test('4 pemain online: undang, menawar tersembunyi, main 5 ronde sampai habis', async (t) => {
  const { srv, port } = await boot();
  t.after(() => srv.stop());
  const seen = { hidden: 0 };
  const cs = Array.from({ length: 4 }, () => client(port, (c, m) => {
    const g = m.game; if (!g) return;
    assert.equal(g.hands, undefined);
    if (g.phase === 'bid') g.bidCards.forEach((b, i) => { if (i !== g.seat) { assert.equal(b, null); if (g.hasBid[i]) seen.hidden++; } });
    const key = [g.round, g.phase, g.won, g.trick.length, g.hasBid[g.seat]].join();
    if (c.key === key) return;
    c.key = key;
    if ((g.phase === 'bid' && !g.hasBid[g.seat]) || (['adjust', 'play'].includes(g.phase) && g.turn === g.seat)) c.send({ type: 'move', move: T.botMove(g) });
    if (g.phase === 'score') c.send({ type: 'ready' });
  }));
  await Promise.all(cs.map((c) => c.open));
  cs[0].send({ type: 'create', name: 'Ani' });
  await cs[0].until((c) => c.state);
  for (let i = 1; i < 4; i++) { cs[i].send({ type: 'join', code: cs[0].state.code.toLowerCase(), name: '<b>P' + i }); await cs[i].until((c) => c.state); }
  assert.equal(cs[1].state.seats[1].name, 'bP1');
  cs[1].send({ type: 'start' }); await cs[1].until((c) => c.errors.length);
  const fifth = client(port); await fifth.open;
  fifth.send({ type: 'join', code: cs[0].state.code, name: 'x' }); await fifth.until((c) => c.errors.length);
  cs[0].send({ type: 'start' });
  await Promise.all(cs.map((c) => c.until((x) => x.state.game?.phase === 'over')));
  assert.equal(cs[0].state.game.history.length, 5);
  assert.ok(seen.hidden > 0);
  assert.equal(cs[0].errors.length, 0);
});

test('terputus lalu kembali ke kursi yang sama; keluar digantikan bot', async (t) => {
  const { srv, port } = await boot({ graceMs: 100 });
  t.after(() => srv.stop());
  const a = client(port), b = client(port); await a.open; await b.open;
  a.send({ type: 'create', name: 'A' }); await a.until((c) => c.token && c.state);
  b.send({ type: 'join', code: a.state.code, name: 'B' }); await b.until((c) => c.token && c.state);
  a.send({ type: 'start' }); await b.until((c) => c.state.game);
  b.ws.terminate(); await a.until((c) => !c.state.seats[1].online);
  await a.until((c) => c.state.game.hasBid[1]); // terputus lama: ditawarkan otomatis
  const b2 = client(port); await b2.open; b2.send({ type: 'resume', token: b.token });
  await b2.until((c) => c.state); assert.equal(b2.state.seat, 1); assert.equal(b2.state.game.hand.length, 13);
  a.send({ type: 'leave' }); await b2.until((c) => c.state.seats[0].bot && c.state.host === 1);
  b2.send({ type: 'move', move: { type: 'play', card: null } }); b2.ws.send('rusak'); b2.send({ type: '__proto__' });
  await b2.until((c) => c.errors.length >= 3);
  const r = await fetch(`http://localhost:${port}/..%2fserver.js`); assert.equal(r.status, 404);
});

test('suara diteruskan ke pemain lain di kamar yang sama saja, dan hanya bila mikrofon nyala', async (t) => {
  await import('../public/voice.js');
  const V = globalThis.TrufVoice, pcm = Int16Array.from({ length: 960 }, (_, i) => Math.sin(i / 8) * 12000);
  const frame = V.encode(pcm, { p: 0, i: 0 }), back = V.decode(frame);
  assert.equal(frame.length, 483);
  const err = Math.sqrt(back.slice(100).reduce((s, v, i) => s + (v - pcm[i + 100]) ** 2, 0) / 860);
  assert.ok(err < 700, `galat ${err}`);
  const { srv, port } = await boot(); t.after(() => srv.stop());
  const [a, b, x] = [client(port), client(port), client(port)]; await Promise.all([a.open, b.open, x.open]);
  a.send({ type: 'create', name: 'A' }); await a.until((c) => c.state);
  x.send({ type: 'create', name: 'X' }); await x.until((c) => c.state);
  b.send({ type: 'join', code: a.state.code, name: 'B' }); await b.until((c) => c.state);
  a.ws.send(frame); // mikrofon belum nyala: diabaikan
  a.send({ type: 'mic', on: true }); await b.until((c) => c.state.seats[0].mic);
  assert.equal(b.audio.length, 0);
  a.ws.send(new Uint8Array(601)); a.ws.send(frame);
  await b.until((c) => c.audio.length);
  assert.deepEqual([...b.audio[0]], [0, ...frame]);
  for (let i = 0; i < 200; i++) a.ws.send(frame); // banjir dibatasi
  a.send({ type: 'mic', on: false }); await b.until((c) => !c.state.seats[0].mic);
  assert.ok(b.audio.length <= 45);
  assert.equal(a.audio.length + x.audio.length, 0);
  assert.equal(a.errors.length, 0);
});
