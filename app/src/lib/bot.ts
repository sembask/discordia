// Bot de voz da sala.
//
// Ele só ouve quando alguém aperta a tecla ou o botão. Aí este módulo pega o
// MEU microfone (já com a supressão de ruído), manda pro servidor enquanto eu
// falo e para sozinho quando eu fico quieto. A resposta em voz chega pra sala
// inteira e toca aqui. Funciona até mutado: os amigos não ouvem, só o bot.

import { audio } from './audio';
import { call } from './call';
import { settings } from './settings';
import { createStore } from './store';

export type BotPhase = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface BotState {
  /** null = este servidor não tem bot. */
  name: string | null;
  /** Convidado sem conta pode ver e ouvir o bot, mas não chamar. */
  canAsk: boolean;
  phase: BotPhase;
  by: { id: string; name: string } | null;
  /** Meu microfone está indo pro bot agora. */
  capturing: boolean;
  error: string | null;
}

interface TapChunk {
  pcm: Int16Array;
  level: number;
}

const SILENCE_MS = 1300;
const NO_SPEECH_MS = 6000;
const MAX_MS = 20_000;
const ERROR_MS = 5000;
/** Volume (RMS) que conta como fala: acompanha o ruído do ambiente entre estes limites. */
const SPEECH_MIN = 0.008;
const SPEECH_MAX = 0.03;
const SPEECH_OVER_NOISE = 3;

const initial = (): BotState => ({ name: null, canAsk: false, phase: 'idle', by: null, capturing: false, error: null });

function toBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(text: string): Int16Array {
  const bin = atob(text);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer, 0, bytes.length >> 1);
}

class Bot {
  store = createStore<BotState>(initial());

  private stopTap: (() => void) | null = null;
  /** Cada vez que chamo o bot ganha um número; respostas atrasadas da vez anterior são ignoradas. */
  private session = 0;
  /** O servidor já confirmou que está me ouvindo. */
  private confirmed = false;
  private spoke = false;
  private quietMs = 0;
  private noise = SPEECH_MAX;
  private limit: number | null = null;
  private errorTimer: number | null = null;

  constructor() {
    call.on('welcome', (msg) => {
      this.release();
      audio.stopVoice();
      const b = msg.features?.bot;
      this.store.set({ ...initial(), ...(b ? { name: b.name, canAsk: !!b.canAsk, phase: b.phase, by: b.by } : {}) });
    });
    call.on('bot-state', (msg) => {
      const mine = msg.phase === 'listening' && msg.by?.id === call.store.get().selfId;
      if (mine) this.confirmed = true;
      else if (this.confirmed) this.release();
      this.store.set({ phase: msg.phase, by: msg.by ?? null });
    });
    call.on('bot-voice', (msg) => audio.playVoice(fromBase64(msg.pcm), msg.sampleRate));
    call.on('bot-stop', () => audio.stopVoice());
    call.on('bot-error', (msg) => {
      this.release();
      this.fail(msg.message);
    });
    call.store.subscribe(() => {
      if (call.store.get().status === 'connected') return;
      if (this.store.get().capturing) this.release();
      if (this.store.get().name) this.store.set(initial());
    });
  }

  /** Tecla ou botão: começa a ouvir; apertando de novo, manda na hora. */
  press() {
    const s = this.store.get();
    if (!s.name || call.store.get().status !== 'connected') return;
    if (s.capturing) return this.finish();
    if (!s.canAsk) return this.fail(`Entre com uma conta pra falar com o ${s.name}.`);
    void this.start();
  }

  /** Desiste sem perguntar nada. */
  cancel() {
    if (!this.store.get().capturing) return;
    this.release();
    call.sendRaw({ t: 'bot-cancel' });
  }

  private async start() {
    const session = ++this.session;
    this.confirmed = false;
    this.spoke = false;
    this.quietMs = 0;
    this.noise = SPEECH_MAX;
    this.store.set({ capturing: true, error: null });
    audio.stopVoice();
    call.sendRaw({ t: 'bot-start' });
    if (settings.get().sounds) audio.chime('bot-on');
    this.limit = window.setTimeout(() => this.finish(), MAX_MS);
    let stop: (() => void) | null = null;
    try {
      stop = await call.tapMic((chunk) => {
        if (session === this.session) this.onChunk(chunk);
      });
    } catch (err) {
      console.warn('[bot] não deu pra escutar o microfone', err);
    }
    if (session !== this.session) return stop?.();
    if (!stop) {
      this.cancel();
      return this.fail('Sem microfone. Confira a permissão e o aparelho escolhido.');
    }
    this.stopTap = stop;
  }

  private onChunk({ pcm, level }: TapChunk) {
    call.sendRaw({ t: 'bot-chunk', pcm: toBase64(pcm) });
    this.noise = Math.min(this.noise, level);
    const threshold = Math.min(SPEECH_MAX, Math.max(SPEECH_MIN, this.noise * SPEECH_OVER_NOISE));
    if (level > threshold) {
      this.spoke = true;
      this.quietMs = 0;
      return;
    }
    this.quietMs += (pcm.length / 16_000) * 1000;
    if (this.spoke ? this.quietMs >= SILENCE_MS : this.quietMs >= NO_SPEECH_MS) {
      if (this.spoke) this.finish();
      else {
        this.cancel();
        this.fail('Não ouvi nada. Chama de novo quando quiser.');
      }
    }
  }

  private finish() {
    if (!this.store.get().capturing) return;
    this.release();
    call.sendRaw({ t: 'bot-end' });
    if (settings.get().sounds) audio.chime('bot-off');
  }

  /** Solta o microfone. */
  private release() {
    this.session += 1;
    this.confirmed = false;
    this.stopTap?.();
    this.stopTap = null;
    if (this.limit !== null) clearTimeout(this.limit);
    this.limit = null;
    if (this.store.get().capturing) this.store.set({ capturing: false });
  }

  private fail(message: string) {
    if (this.errorTimer !== null) clearTimeout(this.errorTimer);
    this.store.set({ error: message });
    this.errorTimer = window.setTimeout(() => this.store.set({ error: null }), ERROR_MS);
  }
}

export const bot = new Bot();
