import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createDiscordiaServer } from '../server.js';
import { sentences, speakable } from '../bot.js';

const text = (t) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] });
const use = (...calls) => ({
  stop_reason: 'tool_use',
  content: [
    { type: 'thinking', thinking: '', signature: 'assinatura' },
    ...calls.map(([name, input], i) => ({ type: 'tool_use', id: `t${i}`, name, input })),
  ],
});
const found = (id, link = id) => ({
  stop_reason: 'end_turn',
  content: [
    {
      type: 'web_search_tool_result',
      content: [
        { type: 'web_search_result', url: 'https://www.youtube.com/@canal', title: 'Canal' },
        { type: 'web_search_result', url: 'https://www.youtube.com/watch?v=OUTRO_VIDEO', title: 'Outro' },
        { type: 'web_search_result', url: `https://www.youtube.com/watch?v=${id}`, title: 'Evidências - YouTube' },
      ],
    },
    { type: 'text', text: `https://www.youtube.com/watch?v=${link}` },
  ],
});

/** Sala com bot de mentira: a "voz" é combinada e o Claude responde na ordem dada. */
async function setup({ replies = [], heard = 'oi bot', env = {}, speech: extra = {}, ...opts } = {}) {
  const requests = [];
  const pcms = [];
  const speech = {
    available: true,
    transcribe: async (pcm) => {
      pcms.push(pcm);
      return heard;
    },
    speak: async () => ({ pcm: new Int16Array(220), sampleRate: 22050 }),
    close: () => {},
    ...extra,
  };
  const anthropic = {
    messages: {
      create: async (req) => {
        requests.push(structuredClone(req));
        const r = replies.shift() ?? text('Fala!');
        if (r instanceof Error) throw r;
        return r;
      },
    },
  };
  const srv = createDiscordiaServer({
    log: () => {},
    env: { BOT_GUESTS: '1', ...env },
    speech,
    anthropic,
    resolveMeta: async (id) => ({ title: `Título ${id}`, author: 'Autor' }),
    ...opts,
  });
  const { port } = await srv.listen(0, '127.0.0.1');
  const join = async (name) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const log = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      log.push(msg);
      for (const w of [...waiters]) w();
    });
    await new Promise((r) => ws.once('open', r));
    const c = {
      log,
      ws,
      send: (m) => ws.send(JSON.stringify(m)),
      /** Espera a primeira mensagem que passe no filtro (e descarta até ela). */
      until: (pred) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`não chegou; vi: ${JSON.stringify(log)}`)), 3000);
          const check = () => {
            const i = log.findIndex(pred);
            if (i < 0) return;
            clearTimeout(timer);
            waiters.splice(waiters.indexOf(check), 1);
            resolve(log.splice(0, i + 1)[i]);
          };
          waiters.push(check);
          check();
        }),
      phase: (p) => c.until((m) => m.t === 'bot-state' && m.phase === p),
      ask() {
        c.send({ t: 'bot-start' });
        c.send({ t: 'bot-chunk', pcm: Buffer.from(new Int16Array(16000).fill(7).buffer).toString('base64') });
        c.send({ t: 'bot-end' });
      },
    };
    c.send({ t: 'join', room: 'sala', name });
    c.welcome = await c.until((m) => m.t === 'welcome');
    return c;
  };
  return { srv, join, requests, pcms };
}

test('bot: ouve quem chamou, responde por voz pra sala e escreve no chat', async () => {
  const { srv, join, requests, pcms } = await setup({ replies: [text('Tudo certo por aqui. E com você?')], heard: 'tudo bem?' });
  try {
    const ana = await join('Ana');
    const bia = await join('Bia');
    assert.deepEqual(ana.welcome.features.bot, { name: 'Discordinho', canAsk: true, phase: 'idle', by: null });
    ana.ask();
    const st = await bia.phase('listening');
    assert.equal(st.by.name, 'Ana');
    await bia.phase('thinking');
    assert.match((await bia.until((m) => m.t === 'chat')).msg.text, /Ana pro Discordinho: “tudo bem\?”/);
    const reply = await bia.until((m) => m.t === 'chat');
    assert.equal(reply.msg.bot, true);
    assert.equal(reply.msg.text, 'Tudo certo por aqui. E com você?');
    await bia.phase('speaking');
    const voice = await bia.until((m) => m.t === 'bot-voice');
    assert.equal(voice.sampleRate, 22050);
    assert.equal(Buffer.from(voice.pcm, 'base64').length, 440);
    await bia.phase('idle');
    assert.equal(pcms[0].length, 16000);
    assert.equal(pcms[0][5], 7);
    const asked = requests[0].messages.at(-1).content;
    assert.match(asked, /Na sala: Ana, Bia/);
    assert.match(asked, /Ana disse: tudo bem\?/);

    // A segunda pergunta lembra da primeira, sem repetir a situação antiga da sala.
    ana.ask();
    await bia.phase('speaking');
    assert.deepEqual(
      requests[1].messages.map((m) => m.role),
      ['user', 'assistant', 'user'],
    );
    assert.equal(requests[1].messages[0].content, 'Ana disse: tudo bem?');
  } finally {
    await srv.close();
  }
});

test('bot: toca música pelo nome e controla a fila', async () => {
  const { srv, join, requests } = await setup({
    replies: [
      use(['tocar_musica', { busca: 'Evidências Chitãozinho e Xororó', quando: 'fim_da_fila' }]),
      found('ePjtnSPFWK8'),
      text('Tá na mão.'),
      use(['controlar_musica', { acao: 'pausar' }]),
      text('Pausei.'),
    ],
  });
  try {
    const ana = await join('Ana');
    ana.ask();
    const m = await ana.until((x) => x.t === 'music' && x.state?.queue?.length === 1);
    assert.equal(m.state.queue[0].videoId, 'ePjtnSPFWK8');
    assert.equal(m.state.playing, true);
    await ana.phase('speaking');
    // O raciocínio volta intacto junto com o resultado da ferramenta.
    const back = requests[2].messages;
    assert.equal(back.at(-2).content[0].signature, 'assinatura');
    assert.match(back.at(-1).content[0].content, /Título ePjtnSPFWK8.*Já está tocando/);
    ana.ask();
    await ana.until((x) => x.t === 'music' && x.state?.playing === false);
    await ana.phase('speaking');
  } finally {
    await srv.close();
  }
});

test('bot: link inventado que não veio da busca é ignorado', async () => {
  const { srv, join } = await setup({
    replies: [use(['tocar_musica', { busca: 'x', quando: 'agora' }]), found('ePjtnSPFWK8', 'INVENTADO_1'), text('Foi.')],
  });
  try {
    const ana = await join('Ana');
    ana.ask();
    const m = await ana.until((x) => x.t === 'music' && x.state?.queue?.length === 1);
    assert.equal(m.state.queue[0].videoId, 'OUTRO_VIDEO');
  } finally {
    await srv.close();
  }
});

test('bot: um de cada vez, desistir e sair no meio', async () => {
  const { srv, join, requests } = await setup();
  try {
    const ana = await join('Ana');
    const bia = await join('Bia');
    ana.send({ t: 'bot-start' });
    await bia.phase('listening');
    bia.send({ t: 'bot-start' });
    assert.match((await bia.until((m) => m.t === 'bot-error')).message, /Ana já está falando/);
    bia.send({ t: 'bot-end' }); // não encerra a vez da Ana
    bia.send({ t: 'bot-cancel' });
    ana.send({ t: 'bot-cancel' });
    await bia.phase('idle');
    ana.send({ t: 'bot-start' });
    await bia.phase('listening');
    ana.ws.close();
    await bia.phase('idle');
    assert.equal(requests.length, 0);
  } finally {
    await srv.close();
  }
});

test('bot: chamar durante a fala interrompe a resposta', async () => {
  const { srv, join } = await setup({ speech: { speak: async () => ({ pcm: new Int16Array(22050 * 5), sampleRate: 22050 }) } });
  try {
    const ana = await join('Ana');
    ana.ask();
    await ana.phase('speaking');
    ana.send({ t: 'bot-start' });
    await ana.until((m) => m.t === 'bot-stop');
    await ana.phase('listening');
  } finally {
    await srv.close();
  }
});

test('bot: convidado não gasta a chave, e o limite do dia vale', async () => {
  const closed = await setup({ env: { BOT_GUESTS: '' } });
  try {
    const ana = await closed.join('Ana');
    assert.equal(ana.welcome.features.bot.canAsk, false);
    ana.ask();
    assert.match((await ana.until((m) => m.t === 'bot-error')).message, /conta/);
    assert.equal(closed.requests.length, 0);
  } finally {
    await closed.srv.close();
  }
  const limited = await setup({ env: { BOT_DAILY_LIMIT: '1' } });
  try {
    const ana = await limited.join('Ana');
    ana.ask();
    await ana.phase('speaking');
    ana.ask();
    assert.match((await ana.until((m) => m.t === 'bot-error')).message, /limite/);
    assert.equal(limited.requests.length, 1);
  } finally {
    await limited.srv.close();
  }
});

test('bot: erro da API e recusa não travam a sala', async () => {
  const { srv, join } = await setup({ replies: [new Error('caiu'), { stop_reason: 'refusal', content: [] }] });
  try {
    const ana = await join('Ana');
    ana.ask();
    assert.match((await ana.until((m) => m.t === 'bot-error')).message, /Tenta de novo/);
    await ana.phase('idle');
    ana.ask();
    assert.match((await ana.until((m) => m.t === 'chat' && m.msg.bot)).msg.text, /passar/);
  } finally {
    await srv.close();
  }
});

test('bot: sem chave ou sem modelos, o servidor segue normal e sem bot', async () => {
  const srv = createDiscordiaServer({ log: () => {}, env: { ANTHROPIC_API_KEY: 'x', BOT_MODELS_DIR: '/nao/existe' } });
  try {
    assert.equal(srv.bot.enabled, false);
  } finally {
    await srv.close();
  }
});

test('bot: texto vira fala sem emoji nem markdown, em frases', () => {
  assert.equal(speakable('**Boa**, _mano_! 🎵 https://x.com/a'), 'Boa, mano!');
  assert.deepEqual(sentences('Já botei Evidências pra tocar na sala. Canta junto aí, vai! Só não desafina.'), [
    'Já botei Evidências pra tocar na sala.',
    'Canta junto aí, vai! Só não desafina.',
  ]);
  assert.deepEqual(sentences('...'), []);
});
