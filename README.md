# Truf Online

Permainan kartu Truf untuk 4 orang di browser: kamar dengan kode undangan, bot pengisi kursi kosong, dan mode latihan.

## Menjalankan
Butuh Node.js 20 ke atas.

    npm install
    npm start        # buka http://localhost:3000
    npm test

## Isi
- `public/engine.js`: aturan dan skor. Dugaan yang belum ditegaskan ditandai `DUGAAN`.
- `public/table.js`: giliran, bot, batas waktu.
- `public/app.js`, `style.css`: tampilan.
- `public/voice.js`, `voice-worklet.js`: obrolan suara. Suara 16 kHz dikecilkan dengan ADPCM (sekitar 64 kbps, hanya saat berbicara) dan diteruskan server lewat WebSocket yang sama, jadi tidak perlu layanan suara lain.
- `hub.js`: kamar online. Server yang memegang semua kartu; tiap pemain hanya dikirimi kartunya sendiri.

- `server.js` dan `worker.js`: penghubung untuk Node dan untuk Cloudflare.

## Memasang online
**Cloudflare Workers** (paket gratis, tidak tertidur): `wrangler.jsonc` sudah siap. Semua kamar berada di satu Durable Object. Kamar yang ditinggal semua pemainnya bisa hilang setelah beberapa menit.

**Alamat pages.dev:** sebagian jaringan memblokir `workers.dev`. Proyek Cloudflare Pages dari repositori yang sama memakai `functions/_middleware.js` untuk menyajikan `public/` dan meneruskan sambungan ke Worker.

**Node biasa:** butuh satu proses yang mendukung WebSocket. `render.yaml` sudah siap untuk Render (paket gratis tertidur setelah 15 menit tanpa pemain). Jalankan satu instance saja, karena kamar disimpan di memori dan hilang bila server dimulai ulang.

## Menuju APK
Folder `public/` bisa dibungkus Capacitor tanpa proses build. Isi `public/config.js` dengan alamat server online.
