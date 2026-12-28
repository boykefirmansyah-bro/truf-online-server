/* Semua kamar dan pemain. Tidak bergantung pada Node, jadi dipakai
   bersama oleh server.js (Node) dan worker.js (Cloudflare). */
import './public/engine.js';
import './public/table.js';

const { Truf, TrufTable } = globalThis;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // tanpa I dan O, mudah tertukar dengan 1 dan 0
const MAX_ROOMS = 2000;
const token18 = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, '0')).join('');

export function createHub({ turnMs = 60000, graceMs = 12000, emptyMs = 10 * 60000, speed = 1, perSecond = 10, silentMs = 150000 } = {}) {
  const rooms = new Map();
  const sessions = new Map(); // token -> {code, seat}
  const socks = new Set();
  let sweep = null;

  const send = (ws, m) => ws && !ws.gone && ws.send(JSON.stringify(m));
  const cleanName = (n) => String(n ?? '').replace(/[\p{C}<>]/gu, '').trim().slice(0, 14) || 'Pemain';

  function broadcast(room) {
    room.table.seats.forEach((s, i) => {
      if (s && !s.bot) send(room.socks[i], { type: 'state', code: room.code, host: room.host, ...room.table.view(i) });
    });
  }
  function makeRoom(rules) {
    if (rooms.size >= MAX_ROOMS) throw new Error('Server sedang penuh. Coba lagi nanti.');
    let code;
    do code = Array.from({ length: 5 }, () => LETTERS[Truf.randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
    const room = { code, host: 0, socks: [null, null, null, null], tokens: [null, null, null, null], emptyTimer: null };
    room.table = new TrufTable({ rules, turnMs, graceMs, speed, onChange: () => broadcast(room) });
    rooms.set(code, room);
    return room;
  }
  function destroy(room) {
    room.dead = true;
    room.table.stop();
    clearTimeout(room.emptyTimer);
    room.tokens.forEach((t) => t && sessions.delete(t));
    rooms.delete(room.code);
  }
  function sit(ws, room, name) {
    const seat = room.table.seats.findIndex((s) => !s);
    if (room.table.game || seat < 0) throw new Error(room.table.game ? 'Permainan di kamar ini sudah dimulai.' : 'Kamar sudah penuh.');
    const token = token18();
    room.table.seats[seat] = { name: cleanName(name), bot: false, online: true };
    room.tokens[seat] = token;
    sessions.set(token, { code: room.code, seat });
    attach(ws, room, seat);
    send(ws, { type: 'token', token });
    room.table.changed();
  }
  function attach(ws, room, seat) {
    const old = room.socks[seat];
    if (old && old !== ws) { old.at = null; send(old, { type: 'replaced' }); old.close(); }
    room.socks[seat] = ws;
    ws.at = { room, seat };
    room.table.seats[seat].online = true;
    clearTimeout(room.emptyTimer);
  }
  function moveHost(room) {
    const s = room.table.seats, ok = (i) => s[i] && !s[i].bot;
    if (ok(room.host) && s[room.host].online) return;
    let i = [0, 1, 2, 3].find((k) => ok(k) && s[k].online);
    i ??= [0, 1, 2, 3].find(ok);
    if (i !== undefined) room.host = i;
  }
  function detach(ws, leave) {
    if (!ws.at) return;
    const { room, seat } = ws.at, t = room.table;
    if (t.seats[seat]) t.seats[seat].mic = false;
    ws.at = null;
    if (room.dead) return;
    room.socks[seat] = null;
    if (leave) {
      sessions.delete(room.tokens[seat]);
      room.tokens[seat] = null;
      if (t.game) t.seats[seat].bot = true; else t.seats[seat] = null; // kursi yang ditinggal di tengah permainan diteruskan bot
    } else { t.seats[seat].online = false; t.seats[seat].offAt = Date.now(); }
    if (!t.seats.some((s) => s && !s.bot)) return destroy(room);
    moveHost(room);
    if (!room.socks.some(Boolean)) {
      t.stop(); // semua terputus: jeda, lalu hapus bila tidak ada yang kembali
      room.emptyTimer = setTimeout(() => destroy(room), emptyMs);
    } else t.changed();
  }

  const handlers = {
    create(ws, m) { if (ws.at) detach(ws, true); sit(ws, makeRoom(m.rules), m.name); },
    join(ws, m) {
      const room = rooms.get(String(m.code ?? '').toUpperCase().trim());
      if (!room) throw new Error('Kamar tidak ditemukan. Periksa lagi kodenya.');
      if (ws.at?.room === room) return;
      if (ws.at) detach(ws, true);
      sit(ws, room, m.name);
    },
    resume(ws, m) {
      const s = sessions.get(String(m.token)), room = s && rooms.get(s.code);
      if (!room) return send(ws, { type: 'gone' });
      attach(ws, room, s.seat);
      moveHost(room);
      room.table.changed();
    },
    leave(ws) { detach(ws, true); send(ws, { type: 'gone' }); },
    rules(ws, m, room) {
      hostOnly(ws);
      if (room.table.game) throw new Error('Aturan tidak bisa diubah saat bermain.');
      room.table.rules = Truf.cleanRules(m.rules);
      broadcast(room);
    },
    start(ws, m, room) {
      hostOnly(ws);
      if (room.table.game && room.table.game.phase !== 'over') throw new Error('Permainan sudah berjalan.');
      room.table.start();
    },
    ready(ws, m, room) { room.table.setReady(ws.at.seat); },
    move(ws, m, room) {
      if (!room.table.game) throw new Error('Permainan belum dimulai.');
      room.table.act(ws.at.seat, m.move ?? {});
    },
  };
  handlers.ping = () => {};
  handlers.mic = (ws, m, room) => { room.table.seats[ws.at.seat].mic = !!m.on; broadcast(room); };
  const FREE = new Set(['create', 'join', 'resume', 'ping']);
  const hostOnly = (ws) => { if (ws.at.seat !== ws.at.room.host) throw new Error('Hanya pembuat kamar yang bisa melakukan ini.'); };

  /* Potongan suara (biner) diteruskan ke pemain lain di kamar, tidak disimpan. */
  const AUDIO_MAX = 600, AUDIO_PER_SECOND = 20;
  function relayAudio(ws, buf) {
    const at = ws.at;
    if (!at || !at.room.table.seats[at.seat]?.mic || buf.byteLength > AUDIO_MAX) return;
    const now = Date.now();
    ws.audio = Math.min(40, (ws.audio ?? 40) + ((now - (ws.audioAt ?? now)) / 1000) * AUDIO_PER_SECOND); ws.audioAt = now;
    if (ws.audio < 1) return;
    ws.audio--;
    const out = new Uint8Array(buf.byteLength + 1);
    out[0] = at.seat;
    out.set(new Uint8Array(buf.buffer ?? buf, buf.byteOffset ?? 0, buf.byteLength), 1);
    at.room.socks.forEach((s, i) => { if (s && i !== at.seat && !s.gone) s.send(out); });
  }

  /* sock: { send(teks), close(kode, alasan) }. Pemanggil meneruskan pesan dan penutupan. */
  function connect(sock) {
    let budget = 30, at = Date.now();
    const ws = {
      at: null, gone: false, heard: at,
      send: (t) => { try { sock.send(t); } catch { /* sudah tertutup */ } },
      close: (c, r) => { try { sock.close(c, r); } catch { /* sudah tertutup */ } closed(); },
    };
    const closed = () => {
      if (ws.gone) return;
      ws.gone = true;
      socks.delete(ws);
      if (!socks.size) { clearInterval(sweep); sweep = null; }
      detach(ws, false);
    };
    socks.add(ws);
    // Aplikasi mengirim ping berkala; yang diam terlalu lama dianggap putus.
    sweep ??= setInterval(() => { for (const w of [...socks]) if (Date.now() - w.heard > silentMs) w.close(1001, 'tidak ada kabar'); }, 30000);
    return {
      closed,
      message(raw) {
        if (ws.gone) return;
        const now = ws.heard = Date.now();
        if (typeof raw !== 'string') return relayAudio(ws, raw);
        budget = Math.min(30, budget + ((now - at) / 1000) * perSecond); at = now;
        if (--budget < 0) return ws.close(1008, 'terlalu cepat');
        if (raw.length > 2048) return ws.close(1009, 'terlalu besar');
        try {
          const m = JSON.parse(raw);
          if (!m || !Object.hasOwn(handlers, m.type)) throw new Error('Perintah tidak dikenal.');
          if (!FREE.has(m.type) && !ws.at) { if (m.type === 'leave') return send(ws, { type: 'gone' }); throw new Error('Anda belum berada di kamar.'); }
          handlers[m.type](ws, m, ws.at?.room);
        } catch (e) { send(ws, { type: 'error', message: e instanceof SyntaxError || e instanceof TypeError ? 'Pesan tidak terbaca.' : e.message }); }
      },
    };
  }
  function stop() { clearInterval(sweep); for (const r of [...rooms.values()]) destroy(r); }
  return { connect, stop };
}
