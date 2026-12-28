// Menjalankan aplikasi di emulator dan mencatat hasilnya. Hanya untuk pengujian.
import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import '../../public/engine.js'; import '../../public/voice.js';
const D = process.argv[2], PKG = 'id.trufonline.app', R = []; mkdirSync(D, { recursive: true });
const adb = (...a) => { try { return execFileSync('adb', a, { timeout: 60000, maxBuffer: 5e7 }); } catch (e) { return Buffer.from('ERR ' + e.message); } };
const sh = (c) => adb('shell', c).toString().trim(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const save = () => writeFileSync(`${D}/hasil.json`, JSON.stringify(R, null, 1));
const log = (k, v) => { R.push([k, v]); console.log(k, JSON.stringify(v)); save(); };
const shot = (n) => writeFileSync(`${D}/${n}.png`, adb('exec-out', 'screencap', '-p'));
let id = 0;
async function ev(js) {
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${sh('pidof ' + PKG)}`);
  const [p] = await (await fetch('http://localhost:9333/json', { signal: AbortSignal.timeout(8000) })).json();
  return new Promise((ok, no) => { const ws = new WebSocket(p.webSocketDebuggerUrl), n = ++id; setTimeout(() => { ws.close(); no(Error('ev timeout')); }, 15000);
    ws.onopen = () => ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: js, awaitPromise: true, returnByValue: true, userGesture: true } }));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === n) { ws.close(); if (m.error) return no(Error(m.error.message)); ok(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description); } }; });
}
async function until(js, ms = 40000) { const t = Date.now(); let v; while (Date.now() - t < ms) { try { v = await ev(js); if (v) return v; } catch (e) { v = e.message; } await wait(700); } return 'GAGAL ' + v; }
const step = async (n, f) => { try { log(n, await f()); } catch (e) { log(n, 'ERROR ' + e.message); } };
const click = (s) => ev(`document.querySelector('${s}').click(), true`);

await step('pasang', () => adb('install', '-r', execSync('ls android/app/build/outputs/apk/debug/*.apk').toString().trim()).toString().trim());
await step('webview', () => sh('dumpsys webviewupdate | grep -i "current webview"'));
sh(`am start -n ${PKG}/.MainActivity`);
await step('beranda', () => until(`document.querySelector('h1')?.textContent && ({h:document.querySelector('h1').textContent,w:innerWidth,t:innerHeight,jembatan:!!window.TrufAndroid,daring:performance.getEntriesByType('navigation')[0].transferSize>0})`));
await wait(1500); shot('1-beranda');
await ev(`document.querySelector('#name').value='Boy'`); await click('[data-do=create]');
let code; await step('kamar', async () => (code = await until(`document.querySelector('.code')?.textContent`)));
await step('mikrofon', async () => {
  await click('#micbtn'); await wait(3500); shot('2-izin');
  sh('uiautomator dump /sdcard/u.xml'); const x = sh('cat /sdcard/u.xml');
  const m = x.match(/resource-id="[^"]*permission_allow_(?:foreground_only_)?button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (!m) return 'dialog tidak ditemukan ' + x.slice(0, 300);
  sh(`input tap ${(+m[1] + +m[3]) / 2} ${(+m[2] + +m[4]) / 2}`);
  return { nyala: await until(`document.querySelector('#micbtn')?.getAttribute('aria-pressed')==='true'`, 15000), pesan: await ev(`document.querySelector('#toast').textContent`), izin: sh(`dumpsys package ${PKG} | grep "RECORD_AUDIO: granted"`) };
});
await step('suara masuk dari teman', async () => {
  const ws = new WebSocket('wss://truf-online-server.pages.dev/ws'); ws.binaryType = 'arraybuffer'; let n = 0, s;
  ws.onmessage = (e) => { if (typeof e.data === 'string') { const m = JSON.parse(e.data); if (m.type === 'state') s = m; } else n++; };
  await new Promise((r) => { ws.onopen = r; }); ws.send(JSON.stringify({ type: 'join', code, name: 'Sari' })); await wait(1500);
  const lihat = s?.seats?.[0]; const perekam = (() => { try { return execSync('pactl list short source-outputs').toString().trim(); } catch (e) { return e.message; } })(); ws.send('{"type":"mic","on":true}');
  const f = TrufVoice.encode(Int16Array.from({ length: 960 }, (_, i) => Math.sin(i / 6) * 9000), { p: 0, i: 0 }), iv = setInterval(() => ws.send(f), 60);
  const bicara = await until(`!!document.querySelector('.mic.talk')`, 15000); clearInterval(iv); await wait(3000); shot('3-kamar'); ws.send('{"type":"leave"}'); ws.close();
  return { perekam, bicara, mikrofonAppTerlihat: lihat?.mic, potonganSuaraDariApp: n };
});
await step('bagikan', async () => { await click('[data-do=share]'); await wait(3000); shot('4-bagikan'); const r = sh('dumpsys activity activities | grep -m1 -i resumedactivity'); sh('input keyevent BACK'); await wait(1500); return r; });
await step('tombol kembali di ruang tunggu', async () => { sh('input keyevent BACK'); return until(`!!document.querySelector('.home')`, 10000); });
await click('[data-do=practice]').catch(() => {}); await until(`!!document.querySelector('.hand')`); await wait(1000); shot('5-main');
await step('tombol kembali saat bermain', async () => { sh('input keyevent BACK'); return until(`document.querySelector('#sheet').open && document.querySelector('#sheet h2').textContent`, 10000); });
await step('tautan undangan', async () => { sh(`am start -a android.intent.action.VIEW -d "https://truf-online-server.pages.dev/?kamar=ABCDE" ${PKG}`); return until(`document.querySelector('#code')?.value`); });
await step('tanpa internet', async () => { sh('svc wifi disable; svc data disable'); await wait(4000); sh(`am force-stop ${PKG}`); await ev('1').catch(() => {}); sh(`run-as ${PKG} rm -rf cache`); sh(`am start -n ${PKG}/.MainActivity`);
  const h = await until(`document.querySelector('h1')?.textContent`); await click('[data-do=practice]'); const m = await until(`document.querySelectorAll('.hand .card').length`); await wait(1500); shot('6-tanpa-internet'); return { h, kartu: m, huruf: await until(`document.fonts.check('20px Lilita')`, 15000), pid: sh('pidof ' + PKG) }; });
await step('galat', () => sh('logcat -d | grep -E "FATAL|Renderer process|Fatal signal|Process id.trufonline|Killing.*trufonline" | tail -15'));
sh('svc wifi enable; svc data enable');
