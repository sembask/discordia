// Escuta do microfone pro bot (só existe enquanto alguém está falando com ele).
//
// Recebe o áudio já limpo, junta em mono, reduz de 48 kHz pra 16 kHz (o que o
// reconhecimento de fala usa) e entrega em pedaços de 100 ms, com o volume de
// cada um pra saber quando a pessoa parou de falar.

const OUT_RATE = 16000;
const CHUNK = OUT_RATE / 10;
const TAPS = 48;
const CUTOFF_HZ = 7000;

class BotTapProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = Math.max(1, Math.round(sampleRate / OUT_RATE));
    // Filtro passa-baixa (sinc com janela de Hann): sem ele, os agudos virariam ruído.
    this.fir = new Float32Array(TAPS);
    let sum = 0;
    for (let i = 0; i < TAPS; i++) {
      const x = i - (TAPS - 1) / 2;
      const w = (2 * Math.PI * CUTOFF_HZ) / sampleRate;
      this.fir[i] = (Math.sin(w * x) / x) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (TAPS - 1)));
      sum += this.fir[i];
    }
    for (let i = 0; i < TAPS; i++) this.fir[i] /= sum;
    this.ring = new Float32Array(TAPS);
    this.pos = 0;
    this.skip = 0;
    this.out = new Int16Array(CHUNK);
    this.filled = 0;
    this.energy = 0;
    this.stopped = false;
    this.port.onmessage = () => (this.stopped = true);
  }

  process(inputs) {
    if (this.stopped) return false;
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    for (let i = 0; i < input[0].length; i++) {
      let mono = 0;
      for (const ch of input) mono += ch[i];
      this.ring[this.pos] = mono / input.length;
      this.pos = (this.pos + 1) % TAPS;
      if (++this.skip < this.step) continue;
      this.skip = 0;
      let y = 0;
      for (let k = 0; k < TAPS; k++) y += this.fir[k] * this.ring[(this.pos + k) % TAPS];
      this.energy += y * y;
      this.out[this.filled++] = Math.max(-1, Math.min(1, y)) * 32767;
      if (this.filled === CHUNK) {
        this.port.postMessage({ pcm: this.out, level: Math.sqrt(this.energy / CHUNK) });
        this.filled = 0;
        this.energy = 0;
      }
    }
    return true;
  }
}

registerProcessor('discordia-bot-tap', BotTapProcessor);
