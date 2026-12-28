/* Obrolan suara antarpemain, diteruskan server lewat WebSocket permainan. */
(() => {
  /* IMA ADPCM: 16 bit menjadi 4 bit per sampel. Tiap potongan membawa keadaan awalnya
     sendiri, jadi potongan yang hilang tidak merusak potongan berikutnya. */
  const INDEX = [-1, -1, -1, -1, 2, 4, 6, 8], STEP = [7];
  for (const x of '8 9 10 11 12 13 14 16 17 19 21 23 25 28 31 34 37 41 45 50 55 60 66 73 80 88 97 107 118 130 143 157 173 190 209 230 253 279 307 337 371 408 449 494 544 598 658 724 796 876 963 1060 1166 1282 1411 1552 1707 1878 2066 2272 2499 2749 3024 3327 3660 4026 4428 4871 5358 5894 6484 7132 7845 8630 9493 10442 11487 12635 13899 15289 16818 18500 20350 22385 24623 27086 29794 32767'.split(' ')) STEP.push(+x);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function next(s, n) {
    const st = STEP[s.i];
    let d = st >> 3;
    if (n & 4) d += st;
    if (n & 2) d += st >> 1;
    if (n & 1) d += st >> 2;
    s.p = clamp(s.p + (n & 8 ? -d : d), -32768, 32767);
    s.i = clamp(s.i + INDEX[n & 7], 0, 88);
  }
  function encode(pcm, s) {
    const out = new Uint8Array(3 + (pcm.length >> 1));
    out[0] = s.p & 255; out[1] = (s.p >> 8) & 255; out[2] = s.i;
    for (let k = 0; k < pcm.length; k++) {
      let d = pcm[k] - s.p, n = 0, st = STEP[s.i];
      if (d < 0) { n = 8; d = -d; }
      if (d >= st) { n |= 4; d -= st; }
      st >>= 1; if (d >= st) { n |= 2; d -= st; }
      st >>= 1; if (d >= st) n |= 1;
      next(s, n);
      out[3 + (k >> 1)] |= k & 1 ? n << 4 : n;
    }
    return out;
  }
  function decode(b) {
    const s = { p: ((b[0] | (b[1] << 8)) << 16) >> 16, i: Math.min(88, b[2]) }, out = new Int16Array((b.length - 3) * 2);
    for (let k = 0; k < out.length; k++) { next(s, k & 1 ? b[3 + (k >> 1)] >> 4 : b[3 + (k >> 1)] & 15); out[k] = s.p; }
    return out;
  }

  class Voice {
    constructor({ send, talking }) { Object.assign(this, { send, talking, on: false, ctx: null, ready: null, timers: {} }); }
    /* Menyiapkan suara keluar. Harus dipanggil dari sentuhan pemain. */
    listen() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return Promise.reject(new Error('audio'));
        this.ctx = new AC();
        this.ready = this.ctx.audioWorklet.addModule('voice-worklet.js').then(() => {
          this.out = new AudioWorkletNode(this.ctx, 'putar', { numberOfInputs: 0, outputChannelCount: [2] });
          this.out.connect(this.ctx.destination);
        });
        this.ready.catch(() => { this.ctx = null; });
      }
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      return this.ready;
    }
    async speak() {
      const ready = this.listen();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      try { await ready; } catch (e) { stream.getTracks().forEach((t) => t.stop()); throw e; }
      this.stream = stream;
      this.input = this.ctx.createMediaStreamSource(stream);
      this.rec = new AudioWorkletNode(this.ctx, 'rekam', { numberOfOutputs: 0 });
      Object.assign(this, { on: true, code: { p: 0, i: 0 }, floor: 0.01, hold: 0, before: null });
      this.rec.port.onmessage = (e) => this.frame(e.data);
      this.input.connect(this.rec);
    }
    /* Hanya mengirim saat ada suara, supaya hemat kuota. */
    frame(pcm) {
      if (!this.on) return;
      let e = 0;
      for (const v of pcm) e += v * v;
      const level = Math.sqrt(e / pcm.length) / 32768;
      if (level > Math.max(0.006, this.floor * 2.5)) this.hold = 9; else if (this.hold) this.hold--;
      this.floor = clamp(level < this.floor ? this.floor * 0.7 + level * 0.3 : this.floor * 1.01, 0.001, 0.03);
      if (!this.hold) { this.before = pcm; return; }
      if (this.before) { this.send(encode(this.before, this.code)); this.before = null; }
      this.send(encode(pcm, this.code));
    }
    mute() {
      this.on = false;
      this.stream?.getTracks().forEach((t) => t.stop());
      this.input?.disconnect();
      this.stream = this.input = this.rec = null;
    }
    receive(b) { // [kursi, potongan ADPCM]
      if (!this.out || this.ctx.state !== 'running' || b.length < 5) return;
      const seat = b[0], pcm = decode(b.subarray(1));
      this.out.port.postMessage({ seat, pcm }, [pcm.buffer]);
      this.talking(seat, true);
      clearTimeout(this.timers[seat]);
      this.timers[seat] = setTimeout(() => this.talking(seat, false), 400);
    }
    stop() { this.mute(); this.ctx?.close().catch(() => {}); this.ctx = this.out = this.ready = null; }
  }
  globalThis.TrufVoice = Voice;
  Voice.encode = encode;
  Voice.decode = decode;
})();
