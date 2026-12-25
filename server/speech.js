// Ponte com o processo que ouve e fala (speech-worker.js).

import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ASR_DIR = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
export const TTS_DIR = 'vits-piper-pt_BR-faber-medium';

const here = path.dirname(fileURLToPath(import.meta.url));
const TIMEOUT_MS = 60_000;

export function createSpeech({ env = process.env, log = console.log } = {}) {
  const dir = env.BOT_MODELS_DIR || path.join(here, 'models');
  const available = [
    path.join(dir, ASR_DIR, 'encoder.int8.onnx'),
    path.join(dir, ASR_DIR, 'encoder.int8.weights'),
    path.join(dir, TTS_DIR, 'pt_BR-faber-medium.onnx'),
  ].every((f) => fs.existsSync(f));

  let child = null;
  let nextId = 1;
  let closed = false;
  const pending = new Map();

  function failAll(message) {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error(message));
    }
    pending.clear();
  }

  function start() {
    if (child || closed || !available) return;
    const proc = fork(path.join(here, 'speech-worker.js'), [], {
      serialization: 'advanced',
      // Só o necessário: este processo não precisa conhecer nenhuma chave.
      env: { PATH: process.env.PATH, BOT_MODELS_DIR: dir, BOT_THREADS: env.BOT_THREADS || '2' },
      // A biblioteca escreve avisos a cada frase; só interessa se ela cair.
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    child = proc;
    proc.on('message', (msg) => {
      if (msg.ready) {
        log('[bot] voz pronta (ouvir e falar)');
        return;
      }
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error));
      else p.resolve(msg.result);
    });
    const gone = (why) => {
      if (child !== proc) return;
      child = null;
      if (!closed) log(`[bot] o processo de voz parou (${why}); volta na próxima pergunta`);
      failAll('o processo de voz parou');
    };
    proc.on('error', (err) => gone(err.message));
    proc.on('exit', (code, signal) => gone(signal ?? code));
  }

  function request(msg) {
    start();
    if (!child) return Promise.reject(new Error('voz indisponível'));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('a voz demorou demais'));
        // Travou: derruba, e a próxima pergunta sobe outro.
        child?.kill('SIGKILL');
      }, TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      child.send({ id, ...msg }, (err) => {
        if (!err || !pending.delete(id)) return;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  return {
    available,
    /** Carrega os modelos já, pra primeira pergunta não esperar. */
    warmUp: start,
    /** Int16Array mono → texto. */
    transcribe: (pcm, sampleRate) => request({ op: 'transcribe', pcm, sampleRate }),
    /** Texto → { pcm: Int16Array, sampleRate }. */
    speak: (text) => request({ op: 'speak', text }),
    close() {
      closed = true;
      failAll('servidor encerrando');
      child?.kill();
      child = null;
    },
  };
}
