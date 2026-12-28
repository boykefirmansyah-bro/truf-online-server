/* Berjalan di jalur audio. 'rekam' mengubah mikrofon menjadi 16 kHz, 'putar' mencampur suara pemain lain. */
const RATE = 16000, FRAME = 960; // 60 ms

registerProcessor('rekam', class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(FRAME); this.n = 0; this.sum = 0; this.count = 0; this.pos = 0; }
  process([input]) {
    const x = input[0];
    if (!x) return true;
    const step = RATE / sampleRate;
    for (let i = 0; i < x.length; i++) {
      this.sum += x[i]; this.count++; this.pos += step;
      if (this.pos < 1) continue;
      this.pos -= 1;
      const v = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = this.count = 0;
      this.buf[this.n++] = v * 32767;
      if (this.n === FRAME) { this.port.postMessage(this.buf, [this.buf.buffer]); this.buf = new Int16Array(FRAME); this.n = 0; }
    }
    return true;
  }
});

registerProcessor('putar', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.src = new Map(); // kursi -> {q, len, pos, run}
    this.port.onmessage = ({ data: { seat, pcm } }) => {
      if (!this.src.has(seat)) this.src.set(seat, { q: [], len: 0, pos: 0, run: false });
      const s = this.src.get(seat);
      s.q.push(pcm); s.len += pcm.length;
      while (s.len - s.pos > RATE * 0.7) { s.len -= s.q.shift().length; s.pos = 0; } // tertinggal jauh: lompat
      s.late = 0;
    };
  }
  process(_, [out]) {
    const o = out[0], step = RATE / sampleRate;
    for (const s of this.src.values()) {
      if (!s.run) {
        s.late = (s.late || 0) + o.length / sampleRate;
        // kumpulkan dulu sekitar 0,15 detik supaya tidak putus-putus
        if (s.len - s.pos >= RATE * 0.15 || (s.len - s.pos > 1 && s.late > 0.2)) s.run = true; else continue;
      }
      for (let i = 0; i < o.length; i++) {
        while (s.q.length && s.pos >= s.q[0].length) { s.pos -= s.q[0].length; s.len -= s.q.shift().length; }
        if (!s.q.length) { s.run = false; s.late = 0; s.pos = 0; break; }
        const k = Math.floor(s.pos), a = s.q[0][k], b = k + 1 < s.q[0].length ? s.q[0][k + 1] : s.q[1] ? s.q[1][0] : a;
        o[i] += (a + (b - a) * (s.pos - k)) / 32768;
        s.pos += step;
      }
    }
    for (let i = 0; i < o.length; i++) o[i] = Math.max(-1, Math.min(1, o[i]));
    for (let c = 1; c < out.length; c++) out[c].set(o);
    return true;
  }
});
