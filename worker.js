/* Server untuk Cloudflare Workers. Berkas di public/ dilayani langsung oleh Cloudflare. */
import { DurableObject } from 'cloudflare:workers';
import { createHub } from './hub.js';

export class Lobi extends DurableObject {
  hub = createHub();
  fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    // accept() biasa: kamar hidup di memori selama masih ada pemain yang tersambung.
    server.binaryType = 'arraybuffer';
    server.accept();
    const c = this.hub.connect(server);
    server.addEventListener('message', (e) => c.message(e.data));
    server.addEventListener('close', () => { c.closed(); try { server.close(); } catch { /* sudah tertutup */ } });
    server.addEventListener('error', c.closed);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/sehat') return new Response('ok');
    if (pathname !== '/ws') return new Response('Tidak ditemukan', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Perlu WebSocket', { status: 426 });
    return env.LOBI.get(env.LOBI.idFromName('utama'), { locationHint: 'apac' }).fetch(req);
  },
};
