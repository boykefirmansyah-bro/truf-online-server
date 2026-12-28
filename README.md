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

## Aplikasi Android
Folder `android/` membuka gim dari `truf-online-server.pages.dev`, jadi perubahan tampilan dan aturan langsung berlaku tanpa memasang ulang APK. Salinan `public/` ikut di dalam APK untuk latihan tanpa internet.

Kunci penanda tangan tidak ada di repositori ini dan tidak boleh ditaruh di sini. Pembaruan APK harus memakai kunci yang sama dan `versionCode` yang lebih besar. Untuk membuat rilis, isi `TRUF_KEYSTORE` (lokasi berkas kunci) dan `TRUF_KEYSTORE_PASSWORD`, lalu jalankan `gradle assembleRelease` di folder `android`. Sidik jari kuncinya tercatat di `public/.well-known/assetlinks.json` supaya tautan undangan terbuka di aplikasi.
