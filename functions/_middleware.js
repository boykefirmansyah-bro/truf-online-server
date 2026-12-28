/* Pintu masuk pages.dev, karena sebagian jaringan memblokir workers.dev.
   Cloudflare Pages memasang seluruh repositori ini; berkas ini menyajikan
   public/ sebagai halaman depan dan meneruskan sambungan gim ke Worker.
   Worker (worker.js) sendiri tidak memakai berkas ini. */
const SERVER = 'https://truf-online-server.boyke-firmansyah.workers.dev';

export function onRequest({ request, env }) {
  const url = new URL(request.url);
  if (url.pathname === '/ws' || url.pathname === '/sehat') return fetch(new Request((env.SERVER || SERVER) + url.pathname, request));
  // Pages tidak menyajikan folder berawalan titik, jadi berkas untuk tautan aplikasi Android diambil dari sini.
  if (url.pathname === '/.well-known/assetlinks.json') url.pathname = '/assetlinks.json';
  url.pathname = '/public' + url.pathname;
  return env.ASSETS.fetch(new Request(url, request));
}
