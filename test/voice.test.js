import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import '../public/voice.js';
const V = globalThis.TrufVoice;

test('nada 440 Hz melewati rekam, kode, dan putar tanpa putus', () => {
  for (const sampleRate of [48000, 44100]) {
    const P = {}, box = { sampleRate, Map, Math, Int16Array, registerProcessor: (n, c) => { P[n] = c; }, AudioWorkletProcessor: class { port = { postMessage: (d) => this.sink?.(d) }; } };
    vm.runInNewContext(readFileSync(new URL('../public/voice-worklet.js', import.meta.url), 'utf8'), box);
    const rec = new P.rekam(), play = new P.putar(), code = { p: 0, i: 0 }, heard = [];
    rec.sink = (pcm) => play.port.onmessage({ data: { seat: 1, pcm: V.decode(V.encode(pcm, code)) } });
    for (let t = 0; t < sampleRate * 2; t += 128) {
      rec.process([[Float32Array.from({ length: 128 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * (t + i)) / sampleRate))]]);
      const out = [[new Float32Array(128), new Float32Array(128)]];
      play.process([], out); heard.push(...out[0][0]);
    }
    const x = heard.slice(sampleRate / 2, sampleRate * 1.5), w = (2 * Math.PI * 440) / sampleRate;
    let a = 0, b = 0, p = 0;
    x.forEach((v, i) => { a += v * Math.cos(w * i); b += v * Math.sin(w * i); p += v * v; });
    const tone = (2 * (a * a + b * b)) / x.length, snr = 10 * Math.log10(tone / (p - tone));
    assert.ok(snr > 18, `${sampleRate}: SNR ${snr.toFixed(1)} dB`);
    assert.ok(Math.abs(Math.sqrt((2 * p) / x.length) - 0.4) < 0.03);
  }
});
