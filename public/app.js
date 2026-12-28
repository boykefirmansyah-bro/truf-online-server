{
const T = window.Truf, Table = window.TrufTable, CFG = window.TRUF_CONFIG || {};
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const store = {
  get(k) { try { return localStorage.getItem('truf.' + k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem('truf.' + k) : localStorage.setItem('truf.' + k, v); } catch { /* mode privat */ } },
};
const app = $('#app'), sheet = $('#sheet');
let mode = 'home';      // home | online | local
let st = null;          // tampilan meja terakhir
let pick = null, delta = -1, deadline = null, seen = '', sheetKind = '';
let ws = null, local = null, retry = 0, wanted = false, queue = null, micTold = null;
const voice = new window.TrufVoice({
  send: (b) => { if (ws?.readyState === 1 && ws.bufferedAmount < 8000) ws.send(b); },
  talking: (seat, on) => document.querySelectorAll(`[data-mic="${seat}"]`).forEach((e) => e.classList.toggle('talk', on)),
});
const invite = (new URLSearchParams(location.search).get('kamar') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);

/* ---------- potongan tampilan ---------- */
const ico = (id) => `<svg class="s" viewBox="0 0 32 32" aria-hidden="true"><use href="#${id}"/></svg>`;
const isRed = (c) => 'HD'.includes(c[0]);
const face = (c) => {
  const r = T.rankName(c), pic = 'JQK'.includes(r) ? `<svg viewBox="0 0 32 20"><use href="#${r}"/></svg>` : '';
  return `<b>${r}${ico(c[0])}</b><i>${pic}<svg viewBox="0 0 32 32"><use href="#${c[0]}"/></svg></i>`;
};
const card = (c, cls = '') => `<span class="card ${isRed(c) ? 'r' : ''} ${cls}" role="img" aria-label="${T.cardName(c)}">${face(c)}</span>`;
const back = (cls) => `<span class="card back ${cls}" role="img" aria-label="Kartu tertutup"></span>`;
const mic = (on) => `<svg class="s" viewBox="0 0 24 24" aria-hidden="true"><use href="#${on ? 'mic' : 'micoff'}"/></svg>`;
const micButton = (long) => (mode === 'online' ? `<button id="micbtn" data-do="mic" class="${voice.on ? 'live' : ''}" aria-pressed="${voice.on}" aria-label="${voice.on ? 'Matikan' : 'Nyalakan'} mikrofon">${mic(voice.on)}${long ? (voice.on ? ' Mikrofon nyala' : ' Nyalakan mikrofon') : ''}</button>` : '');
const chip = (s) => `<span class="chip ${isRed(s) ? 'r' : ''}">${ico(s)}</span>`;
const pt = (n) => `<span class="${n < 0 ? 'neg' : ''}">${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}</span>`;
const RULE_FORM = [
  ['rounds', 'Jumlah ronde', [[1, '1 ronde'], [5, '5 ronde'], [10, '10 ronde'], [13, '13 ronde']]],
  ['exact', 'Tebakan tepat (selain 0)', [['bid', 'Dapat poin sebesar tebakan'], ['zero', 'Tidak dapat poin']]],
  ['loweredZero', 'Tebakan jadi 0 karena diturunkan', [[true, 'Tetap dapat bonus 10'], [false, 'Tidak dapat bonus']]],
  ['trumpFace', 'Kartu truf di meja', [['closed', 'Ditaruh tertutup, dibuka di akhir trik'], ['open', 'Langsung terbuka']]],
  ['trumpLead', 'Truf membuka trik', [['broken', 'Setelah truf pernah keluar'], ['free', 'Boleh kapan saja']]],
];
const ruleForm = (r, off) => `<div class="set">${RULE_FORM.map(([k, l, o]) => `<label>${l}<select id="rule-${k}" data-rule="${k}" ${off ? 'disabled' : ''}>${o.map(([v, t], i) => `<option value="${i}" ${r[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div>`;
let myRules = T.cleanRules(JSON.parse(store.get('rules') || 'null'));

/* ---------- layar ---------- */
function home() {
  const fan = ['S14', 'H13', 'D12', 'C4'].map((c, i) => `<div style="display:contents">${card(c).replace('role=', `style="transform:rotate(${(i - 1.5) * 15}deg)" role=`)}</div>`).join('');
  const online = CFG.practiceOnly
    ? '<p>Ini versi coba melawan bot. Main dengan teman aktif setelah server online dipasang.</p>'
    : `<div class="two"><label>Kode kamar<input id="code" maxlength="5" autocapitalize="characters" autocomplete="off" placeholder="ABCDE" value="${esc(invite)}"></label><button data-do="join" class="${invite ? 'go' : ''}">Gabung</button></div>
       <button data-do="create" class="${invite ? '' : 'go'}">Buat kamar dan undang teman</button>`;
  return `<main class="home"><div class="fan" aria-hidden="true">${fan}</div>
    <div class="head"><h1>Truf Online</h1><p>Empat orang, satu kartu tawaran tertutup.</p></div>
    <div class="stack"><label>Nama Anda<input id="name" maxlength="14" autocomplete="nickname" placeholder="Pemain" value="${esc(store.get('name') || '')}"></label>
    ${online}<button data-do="practice" class="${CFG.practiceOnly ? 'go' : ''}">Latihan lawan bot</button>
    ${store.get('game') ? '<button data-do="resume">Lanjutkan latihan terakhir</button>' : ''}
    <div class="links"><button class="plain" data-do="rules">Aturan main</button><button class="plain" data-do="settings">Atur aturan</button></div></div></main>`;
}
function lobby() {
  const host = st.seat === st.host, n = st.seats.filter(Boolean).length;
  return `<main class="lobby"><div><p style="margin:0">Kode kamar</p><div class="code">${st.code}</div></div>
    <button class="go" data-do="share">Bagikan undangan</button>
    ${micButton(true)}
    <ul class="seats">${st.seats.map((s, i) => s ? `<li><span>${esc(s.name)}${i === st.seat ? ' (Anda)' : ''}${s.mic ? ` <span class="mic" data-mic="${i}" role="img" aria-label="mikrofon nyala">${mic(true)}</span>` : ''}</span><span>${!s.online ? 'terputus' : i === st.host ? 'pembuat kamar' : 'siap'}</span></li>` : '<li class="empty">Menunggu teman</li>').join('')}</ul>
    ${host ? `<button class="go" data-do="start">${n < 4 ? `Mulai, ${4 - n} kursi kosong diisi bot` : 'Mulai main'}</button>` : '<p style="margin:0">Menunggu pembuat kamar memulai permainan.</p>'}
    <h2>Aturan kamar</h2>${ruleForm(st.rules, !host)}
    <div class="links"><button class="plain" data-do="rules">Aturan main</button><button class="plain" data-do="leave">Keluar kamar</button></div></main>`;
}
const rel = (s) => (s - st.seat + 4) % 4;
function plate(i) {
  const g = st.game, s = st.seats[i], turn = g.turn === i && g.phase !== 'trick';
  const line = g.bids ? tally(i) : g.phase === 'bid' ? `<small>${g.hasBid[i] ? 'sudah menawar' : 'memilih...'}</small>` : '';
  return `<div class="plate p${rel(i)} ${turn ? 'turn' : ''}"><strong>${esc(s.name)}${s.mic ? ` <span class="mic" data-mic="${i}" role="img" aria-label="mikrofon nyala">${mic(true)}</span>` : ''}</strong>${line}<small class="n">${s.online ? `skor ${g.totals[i]}` : 'terputus'}</small></div>`;
}
const tally = (i) => {
  const g = st.game, d = g.won[i] - g.bids[i];
  return `<span class="tally ${d === 0 ? 'ok' : d > 0 ? 'bad' : ''}" aria-label="menang ${g.won[i]} dari tebakan ${g.bids[i]}">${g.won[i]} / ${g.bids[i]}</span>`;
};
function pile() {
  const g = st.game;
  if (g.phase === 'bid') return g.hasBid.map((b, i) => b ? (i === st.seat ? card(g.bidCards[i], 'q0') : back('q' + rel(i))) : '').join('');
  if (g.phase === 'adjust' || g.phase === 'reveal') return g.bidCards.map((c, i) => card(c, `q${rel(i)} ${i === g.decider ? 'win' : ''}`)).join('');
  return g.trick.map((p, k) => (p.card ? (c) => card(p.card, c) : back)(`${p.closed && p.card && g.phase === 'play' ? 'tutup' : ''} q${rel(p.seat)} ${g.phase === 'trick' && g.turn === p.seat ? 'win' : ''} ${k === g.trick.length - 1 && g.phase === 'play' ? 'new' : ''}`)).join('');
}
function status() {
  const g = st.game, me = st.seat, name = (i) => (i === me ? 'Anda' : esc(st.seats[i].name));
  if (g.phase === 'bid') return g.hasBid[me] ? 'Tawaran Anda tersimpan. Menunggu yang lain, lalu dibuka serempak.' : pick ? `Menawar ${T.bidValue(pick)} trik dengan ${T.cardName(pick)}.` : 'Pilih satu kartu sebagai tawaran. A = 1, J Q K = 0.';
  if (g.phase === 'reveal') return `Total tawaran ${T.sum(g.bids)}. Tertinggi: ${name(g.decider)}, truf ${T.SUIT_NAME[g.trump]}.`;
  if (g.phase === 'adjust') return `Total tawaran 13. ${name(g.decider)} menentukan naik atau turun.`;
  if (g.phase === 'trick') return `${name(g.turn)} memenangkan trik ini.`;
  if (g.turn === me) {
    if (pick) return `Mainkan ${T.cardName(pick)}?`;
    return g.trick[0]?.closed ? `Giliran Anda. Kartu pertama truf${g.hand.some((c) => T.suit(c) === g.trump) ? `, ikuti dengan ${T.SUIT_NAME[g.trump]}` : ''}.` : g.trick.length ? 'Giliran Anda.' : 'Giliran Anda membuka trik.';
  }
  return g.turn == null ? 'Ronde selesai.' : `Menunggu ${name(g.turn)}.`;
}
function table() {
  const g = st.game, me = st.seat, hand = g.hand;
  const myTurn = g.phase === 'play' && g.turn === me, bidding = g.phase === 'bid' && !g.hasBid[me];
  const ok = myTurn ? T.legal(g, hand) : hand;
  if (!hand.includes(pick)) pick = null;
  const narrow = innerWidth < 600, n = narrow && hand.length > 7 ? Math.ceil(hand.length / 2) : Math.max(hand.length, 1);
  const width = Math.min(innerWidth, 1100) - 20, cw = Math.min(innerHeight < 480 ? 54 : 88, narrow ? 64 : 88), step = Math.min((width - cw) / Math.max(n - 1, 1), cw + 6);
  const cards = hand.map((c, i) => `<button class="card ${isRed(c) ? 'r' : ''} ${ok.includes(c) ? '' : 'off'} ${pick === c ? 'up' : ''} ${i >= n ? 'row2' : ''}" id="c-${c}" data-card="${c}" aria-pressed="${pick === c}" aria-label="${T.cardName(c)}">${face(c)}</button>`).join('');
  let action = '';
  if (pick && bidding) action = `<button class="go" id="act" data-do="bid">Tawar ${T.bidValue(pick)}</button>`;
  if (pick && myTurn) action = '<button class="go" id="act" data-do="play">Mainkan</button>';
  let panel = `<div class="who"><div><strong>Anda</strong> ${g.bids ? tally(me) : ''}<br><small>skor ${g.totals[me]}</small></div><p>${status()} <span id="clock"></span></p>${action}</div>`;
  if (g.phase === 'adjust' && g.decider === me) {
    const r = T.deltaRange(g.bids);
    delta = Math.max(-r.down, Math.min(r.up, delta)) || (r.up ? 1 : -1);
    const after = T.applyDelta(g.bids, delta);
    panel = `<div class="who"><div class="adjust"><p>Total 13, Anda penentunya. Hasil: ${after.map((b, i) => `${i === me ? 'Anda' : esc(st.seats[i].name)} ${b}`).join(', ')}. Total ${T.sum(after)}. <span id="clock"></span></p>
      <button id="dn" data-do="dn" aria-label="Kurangi" ${delta <= -r.down ? 'disabled' : ''}>−</button><output>${delta > 0 ? 'Naik' : 'Turun'} ${Math.abs(delta)}</output><button id="up" data-do="up" aria-label="Tambah" ${delta >= r.up ? 'disabled' : ''}>+</button>
      <button class="go" id="act" data-do="adjust">Main ${delta > 0 ? 'atas' : 'bawah'}</button></div></div>`;
  }
  const total = g.bids && T.sum(g.bids);
  return `<main class="game"><div class="bar"><div class="info"><span>Ronde ${g.round}/${g.rules.rounds}</span>${g.trump ? `<span>Truf ${chip(g.trump)}</span>` : ''}${g.mode ? `<span>Main ${g.mode}, total ${total}</span>` : ''}</div>
    ${micButton()}<button data-do="scores">Skor</button><button data-do="menu">Menu</button></div>
    <div class="mat">${[1, 2, 3].map((k) => plate((me + k) % 4)).join('')}<div class="pile">${pile()}</div></div>
    <div class="me ${g.turn === me && g.phase !== 'trick' ? 'turn' : ''}">${panel}<div class="hand" style="--cw:${cw}px;width:${step * n}px;grid-template-columns:repeat(${n},${step}px);transform:translateX(${(step - cw) / 2}px)">${cards}</div></div></main>`;
}

/* ---------- lembar dialog ---------- */
function openSheet(kind, html, lock) {
  if (sheetKind === kind && sheet.dataset.html === html) return;
  sheet.innerHTML = html; sheet.dataset.html = html; sheet.dataset.lock = lock ? '1' : ''; sheetKind = kind;
  if (!sheet.open) sheet.showModal();
}
function closeSheet() { sheetKind = ''; if (sheet.open) sheet.close(); }
const who = (i) => (i === st.seat ? 'Anda' : esc(st.seats[i].name));
function roundSheet() {
  const g = st.game, h = g.history.at(-1), over = g.phase === 'over', order = [0, 1, 2, 3];
  if (over) order.sort((a, b) => g.totals[b] - g.totals[a]);
  const champs = order.filter((i) => g.totals[i] === g.totals[order[0]]);
  const title = over ? (champs.length > 1 ? `Seri: ${champs.map(who).join(' dan ')}` : champs[0] === st.seat ? 'Anda menang!' : `${who(champs[0])} menang`) : `Ronde ${g.round} selesai`;
  const isReady = st.ready.includes(st.seat);
  const foot = over
    ? (mode === 'local' || st.seat === st.host ? '<button class="go" data-do="again">Main lagi</button>' : '<p>Menunggu pembuat kamar memulai lagi.</p>') + '<button data-do="leave">Selesai</button>'
    : `<button class="go" data-do="ready" ${isReady ? 'disabled' : ''}>${isReady ? 'Menunggu pemain lain' : 'Ronde berikutnya'}</button>`;
  openSheet('round', `<h2>${title}</h2><p>Main ${h.mode}, truf ${T.SUIT_NAME[h.trump]}.</p>
    <table><thead><tr><th>Pemain</th><th>Tebak</th><th>Dapat</th><th>Poin</th><th>Total</th></tr></thead><tbody>
    ${order.map((i) => `<tr class="${i === st.seat ? 'self' : ''}"><td>${who(i)}</td><td>${h.bids[i]}</td><td>${h.won[i]}</td><td class="pt">${pt(h.points[i])}</td><td class="pt">${pt(g.totals[i])}</td></tr>`).join('')}</tbody></table><footer>${foot}</footer>`, true);
}
function scoresSheet() {
  const g = st.game;
  openSheet('scores', `<h2>Skor</h2><table><thead><tr><th>Ronde</th>${[0, 1, 2, 3].map((i) => `<th>${who(i)}</th>`).join('')}</tr></thead><tbody>
    ${g.history.map((h, k) => `<tr><td>${k + 1} ${h.mode}</td>${h.points.map((p) => `<td>${pt(p)}</td>`).join('')}</tr>`).join('')}
    <tr class="self"><td>Total</td>${g.totals.map((t) => `<td class="pt">${pt(t)}</td>`).join('')}</tr></tbody></table>
    ${g.last ? `<h3>Trik terakhir, dimenangkan ${who(g.last.winner)}</h3><p>${g.last.cards.map((p) => `${who(p.seat)}: ${T.cardName(p.card)}`).join(', ')}</p>` : ''}
    <footer><button data-do="close">Tutup</button></footer>`);
}
function rulesSheet() {
  openSheet('rules', `<h2>Aturan main</h2>
  <h3>Menawar</h3><p>Setiap pemain memilih satu kartu dari tangannya, tertutup dan serempak. Angkanya adalah jumlah trik yang ditebak: 2 sampai 10 sesuai angka, A = 1, dan J, Q, K = 0. Setelah semua menawar, kartu dibuka lalu kembali ke tangan.</p>
  <p>Jenis kartu dari tawaran terbesar menjadi truf, dan pemiliknya menjadi penentu serta jalan pertama. Jika seri, urutannya sekop, hati, wajik, keriting.</p>
  <h3>Total tawaran</h3><ul><li>Lebih dari 13: main atas.</li><li>Kurang dari 13: main bawah.</li><li>Tepat 13: penentu memilih naik atau turun berapa. Semua tebakan ikut bergeser sama banyak, paling rendah 0.</li></ul>
  <h3>Bermain</h3><p>Wajib mengikuti jenis kartu pertama. Jika tidak punya, boleh membuang kartu lain atau memotong dengan truf. Setiap kartu truf ditaruh tertutup, dan baru dibuka setelah keempat pemain menaruh kartu. Jika kartu pertama adalah truf tertutup, pemain lain wajib mengikuti dengan truf.</p>
  <h3>Poin</h3><table><thead><tr><th>Hasil</th><th>Main bawah</th><th>Main atas</th></tr></thead><tbody>
  <tr><td>Kurang, per trik</td><td>−1</td><td>−2</td></tr><tr><td>Lebih, per trik</td><td>−2</td><td>−1</td></tr><tr><td>Tebak 0 dan tepat</td><td>+10</td><td>+5</td></tr><tr><td>Tebakan lain, tepat</td><td colspan="2" style="text-align:center">sebesar tebakan</td></tr></tbody></table>
  <p style="margin-top:10px">Jumlah ronde dan beberapa hal lain bisa diubah pembuat kamar.</p><footer><button data-do="close">Tutup</button></footer>`);
}
const settingsSheet = () => openSheet('settings', `<h2>Atur aturan</h2><p>Berlaku untuk latihan dan kamar baru yang Anda buat.</p>${ruleForm(myRules).replaceAll('<select', '<select style="background:#fff;color:#2a0f1e;border-color:#2a0f1e55"').replaceAll('<label', '<label style="color:#2a0f1e"')}<footer><button class="go" data-do="close">Simpan</button></footer>`);
const menuSheet = () => openSheet('menu', `<h2>Menu</h2><div class="stack">${mode === 'online' ? `<p>Kamar ${st.code}</p>` : ''}<button data-do="rules">Aturan main</button><button data-do="leave">${mode === 'online' ? 'Keluar, kursi diteruskan bot' : 'Kembali ke beranda'}</button><button class="go" data-do="close">Lanjut main</button></div>`);

/* ---------- gambar ulang ---------- */
function render() {
  const f = document.activeElement, id = app.contains(f) ? f.id : '', val = f?.tagName === 'INPUT' ? f.value : null;
  app.innerHTML = mode === 'home' || !st ? home() : st.game ? table() : lobby();
  if (id) { const e = document.getElementById(id); if (e) { if (val != null) e.value = val; e.focus({ preventScroll: true }); } }
  const p = mode !== 'home' && st?.game?.phase;
  if (p === 'score' || p === 'over') roundSheet();
  else if (sheetKind === 'round') closeSheet();
  clock();
}
function clock() {
  const e = $('#clock');
  if (!e || deadline == null) return;
  const s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  e.textContent = s <= 30 ? `Sisa ${s} detik.` : '';
}
setInterval(clock, 500);
let toastT;
function toast(m) { const e = $('#toast'); e.textContent = m; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 3200); if (sheet.open) sheet.close(), sheetKind = '', render(); }
function update(v) {
  st = v;
  deadline = v.left == null ? null : Date.now() + v.left;
  const k = v.game ? [v.game.round, v.game.phase, v.game.turn].join() : '';
  if (k !== seen) { if (v.game?.phase === 'adjust') delta = -1; if (v.game?.phase === 'bid') pick = null; seen = k; }
  render();
}

/* ---------- latihan di perangkat ---------- */
function practice(saved) {
  local = new Table({ rules: myRules, turnMs: Infinity, onChange: () => { store.set('game', local.game.phase === 'over' ? null : JSON.stringify({ g: local.game, s: local.seats })); update({ ...local.view(0), host: 0 }); } });
  mode = 'local';
  if (saved) { local.game = saved.g; local.seats = saved.s; local.rules = saved.g.rules; local.changed(); } else {
    local.seats[0] = { name: store.get('name') || 'Pemain', bot: false, online: true };
    local.start();
  }
}

/* ---------- online ---------- */
const wsUrl = () => CFG.server || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
function connect(first) {
  wanted = true;
  if (first) { queue = first; hear(); } // dipanggil dari ketukan tombol
  if (ws && ws.readyState < 2) { if (ws.readyState === 1 && queue) { ws.send(JSON.stringify(queue)); queue = null; } return; }
  const s = ws = new WebSocket(wsUrl());
  s.binaryType = 'arraybuffer';
  micTold = null;
  s.onopen = () => {
    retry = 0;
    if (queue) { s.send(JSON.stringify(queue)); queue = null; } else if (store.get('token')) s.send(JSON.stringify({ type: 'resume', token: store.get('token') }));
  };
  s.onmessage = (e) => {
    if (typeof e.data !== 'string') return voice.receive(new Uint8Array(e.data));
    const m = JSON.parse(e.data);
    if (m.type === 'token') store.set('token', m.token);
    if (m.type === 'state') { mode = 'online'; update(m); tellMic(); }
    if (m.type === 'error') toast(m.message);
    if (m.type === 'gone') { if (mode === 'online') toast('Anda sudah keluar dari kamar.'); quit(); }
    if (m.type === 'replaced') { wanted = false; voice.stop(); mode = 'home'; st = null; closeSheet(); render(); toast('Permainan dibuka di tempat lain.'); }
  };
  s.onclose = () => {
    if (ws !== s) return;
    ws = null;
    if (!wanted) return;
    if (mode === 'online') toast('Koneksi terputus, menyambung lagi.');
    else if (retry === 2) toast('Server belum bisa dihubungi. Masih mencoba.');
    setTimeout(() => wanted && !ws && connect(), Math.min(8000, 500 * 2 ** retry++));
  };
}
function tellMic() { if (micTold !== voice.on && ws?.readyState === 1 && (voice.on || micTold !== null)) { micTold = voice.on; ws.send(JSON.stringify({ type: 'mic', on: voice.on })); } }
async function toggleMic() {
  if (voice.on) voice.mute();
  else {
    try { await voice.speak(); } catch (e) {
      return toast(e.name === 'NotAllowedError' ? window.TrufAndroid ? 'Izin mikrofon ditolak. Izinkan lewat Pengaturan HP, Aplikasi, Truf Online, Izin.' : 'Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini di pengaturan peramban.' : e.name === 'NotFoundError' ? 'Mikrofon tidak ditemukan di perangkat ini.' : 'Mikrofon tidak bisa dinyalakan.');
    }
    if (mode !== 'online') return voice.stop();
  }
  tellMic(); render();
}
// Peramban baru mengizinkan suara keluar setelah layar disentuh.
const hear = () => voice.listen().catch(() => {});
document.addEventListener('pointerdown', () => { if (wanted) hear(); });
function send(m) { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); else { toast('Sedang menyambung ke server.'); connect(); } }
function quit() {
  wanted = false; voice.stop(); store.set('token', null); local?.stop(); local = null; ws?.close(); ws = null;
  mode = 'home'; st = null; pick = null; closeSheet(); render();
}
setInterval(() => { if (ws?.readyState === 1) ws.send('{"type":"ping"}'); }, 25000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && wanted && !ws) { retry = 0; connect(); } });

function move(m) {
  pick = null;
  if (mode === 'local') { try { local.act(0, m); } catch (e) { toast(e.message); render(); } } else { send({ type: 'move', move: m }); render(); }
}
async function share() {
  const base = CFG.publicUrl || location.origin + location.pathname, url = `${base}?kamar=${st.code}`;
  const text = `Ayo main Truf! Kode kamar: ${st.code}`;
  try {
    if (window.TrufAndroid) window.TrufAndroid.share(`${text}\n${url}`);
    else if (navigator.share) await navigator.share({ title: 'Truf Online', text, url });
    else { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Undangan disalin. Tempel di WhatsApp.'); }
  } catch (e) { if (e.name !== 'AbortError') toast(`Kirim kode ini ke teman: ${st.code}`); }
}
const name = () => { const n = $('#name')?.value.trim() || ''; store.set('name', n); return n || 'Pemain'; };
const actions = {
  create: () => connect({ type: 'create', name: name(), rules: myRules }),
  join: () => { const code = $('#code').value.trim(); if (code.length < 5) return toast('Kode kamar terdiri dari 5 huruf.'); connect({ type: 'join', code, name: name() }); },
  practice: () => { name(); practice(); },
  resume: () => { try { practice(JSON.parse(store.get('game'))); } catch { store.set('game', null); render(); } },
  start: () => send({ type: 'start' }), share,
  bid: () => move({ type: 'bid', card: pick }), play: () => move({ type: 'play', card: pick }), adjust: () => move({ type: 'adjust', delta }),
  up: () => { delta = delta === -1 ? 1 : delta + 1; render(); }, dn: () => { delta = delta === 1 ? -1 : delta - 1; render(); },
  ready: () => (mode === 'local' ? local.setReady(0) : send({ type: 'ready' })),
  again: () => (mode === 'local' ? local.start() : send({ type: 'start' })),
  leave: () => { if (mode === 'online') send({ type: 'leave' }); else quit(); },
  mic: toggleMic, scores: scoresSheet, rules: rulesSheet, settings: settingsSheet, menu: menuSheet, close: closeSheet,
};
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-card]'), a = e.target.closest('[data-do]');
  if (a && !a.disabled) return actions[a.dataset.do]();
  if (!c) return;
  const id = c.dataset.card, g = st.game, me = st.seat;
  if (g.phase === 'bid') { if (g.hasBid[me]) return; pick = pick === id ? null : id; return render(); }
  if (g.phase !== 'play' || g.turn !== me) return;
  if (!T.legal(g, g.hand).includes(id)) return toast(g.trick.length ? `Wajib mengikuti ${T.SUIT_NAME[T.suitOf(g.trick[0])]}.` : 'Truf belum boleh dipakai untuk membuka.');
  if (pick === id) return move({ type: 'play', card: id });
  pick = id; render();
});
document.addEventListener('change', (e) => {
  const k = e.target.dataset.rule;
  if (!k) return;
  const v = RULE_FORM.find((r) => r[0] === k)[2][e.target.value][0];
  myRules = T.cleanRules({ ...(sheet.contains(e.target) ? myRules : st.rules), [k]: v });
  store.set('rules', JSON.stringify(myRules));
  if (!sheet.contains(e.target)) send({ type: 'rules', rules: myRules });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'code') actions.join(); });
// Dipanggil aplikasi Android saat tombol kembali ditekan. false = keluar ke layar utama.
window.trufBack = () => {
  if (sheet.open) { if (!sheet.dataset.lock) closeSheet(); return true; }
  if (mode === 'home' || !st) return false;
  if (st.game) menuSheet(); else actions.leave();
  return true;
};
sheet.addEventListener('cancel', (e) => { if (sheet.dataset.lock) e.preventDefault(); });
sheet.addEventListener('close', () => { sheetKind = ''; });
addEventListener('resize', render);
render();
if (!CFG.practiceOnly && store.get('token')) connect();
}
