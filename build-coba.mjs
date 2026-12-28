// Membuat satu berkas HTML versi latihan lawan bot (tanpa server): node build-coba.mjs hasil.html
import { readFileSync as r, writeFileSync } from 'node:fs';
const p = (f) => r(new URL('public/' + f, import.meta.url));
const css = p('style.css').toString().replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${p(f).toString('base64')})`);
let h = p('index.html').toString()
  .replace(/<link rel="(manifest|icon)".*\n/g, '')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${css}</style>`)
  .replace('<script src="config.js"></script>', '<script>window.TRUF_CONFIG = { practiceOnly: true };</script>');
for (const f of ['engine.js', 'table.js', 'voice.js', 'app.js']) h = h.replace(`<script src="${f}"></script>`, () => `<script>\n${p(f)}</script>`);
writeFileSync(process.argv[2], h);
