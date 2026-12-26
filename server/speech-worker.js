// Ouvir (Parakeet) e falar (Kokoro), rodando no próprio servidor.
//
// Fica num processo separado de propósito: os cálculos são pesados e aqui eles
// não travam o servidor de sinalização. Roda com prioridade baixa e poucos
// núcleos, pra não brigar com o resto da máquina.

import os from 'node:os';
import path from 'node:path';
import sherpa from 'sherpa-onnx-node';
import { ASR_DIR, TTS_DIR } from './speech.js';

const dir = process.env.BOT_MODELS_DIR;
const numThreads = Math.max(1, Number(process.env.BOT_THREADS) || 2);

try {
  os.setPriority(10);
} catch {
  // Sem permissão pra mudar a prioridade: segue normal.
}

const asr = path.join(dir, ASR_DIR);
const tts = path.join(dir, TTS_DIR);

const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: {
    transducer: {
      encoder: path.join(asr, 'encoder.int8.onnx'),
      decoder: path.join(asr, 'decoder.int8.onnx'),
      joiner: path.join(asr, 'joiner.int8.onnx'),
    },
    tokens: path.join(asr, 'tokens.txt'),
    modelType: 'nemo_transducer',
    numThreads,
    provider: 'cpu',
  },
});

const voice = new sherpa.OfflineTts({
  model: {
    kokoro: {
      model: path.join(tts, 'model.onnx'),
      voices: path.join(tts, 'voices.bin'),
      tokens: path.join(tts, 'tokens.txt'),
      dataDir: path.join(tts, 'espeak-ng-data'),
      lang: 'pt-br',
    },
    numThreads,
    provider: 'cpu',
  },
});

function transcribe(pcm, sampleRate) {
  const samples = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate, samples });
  recognizer.decode(stream);
  return recognizer.getResult(stream).text.trim();
}

/** "Dora" (pf_dora), a voz feminina brasileira do Kokoro. */
const DORA = 42;

function speak(text) {
  const { samples, sampleRate } = voice.generate({ text, sid: DORA, speed: 1.05 });
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) pcm[i] = Math.max(-1, Math.min(1, samples[i])) * 32767;
  return { pcm, sampleRate };
}

process.on('message', ({ id, op, pcm, sampleRate, text }) => {
  try {
    process.send({ id, result: op === 'transcribe' ? transcribe(pcm, sampleRate) : speak(text) });
  } catch (err) {
    process.send({ id, error: String(err?.message ?? err) });
  }
});
process.on('disconnect', () => process.exit(0));
process.send({ ready: true });
