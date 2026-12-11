import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createDiscordiaServer } from '../server.js';

function wsClient(url) {
  const ws = new WebSocket(url);
  const queue = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    const i = waiters.findIndex((w) => w.type === msg.t);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
    else queue.push(msg);
  });
  return {
    ws,
    open: () => new Promise((r) => ws.once('open', r)),
    send: (m) => ws.send(JSON.stringify(m)),
    next(type, ms = 2500) {
      const i = queue.findIndex((m) => m.t === type);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout esperando ${type}`)), ms);
        waiters.push({
          type,
          resolve: (v) => {
            clearTimeout(timer);
            resolve(v);
          },
        });
      });
    },
  };
}

async function api(base, pathname, { method = 'GET', token = null, body = null } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body != null) headers['content-type'] = 'application/json';
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers,
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('contas: cadastro, login, perfil, verificação de e-mail e recuperação de senha', async () => {
  const sent = [];
  const mailer = {
    configured: true,
    provider: 'mock',
    async sendPasswordReset(p) {
      sent.push({ kind: 'reset', ...p });
      return { delivered: true };
    },
    async sendEmailVerification(p) {
      sent.push({ kind: 'verify', ...p });
      return { delivered: true };
    },
  };
  const srv = createDiscordiaServer({ log: () => {}, mailer });
  const { port } = await srv.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;

  try {
    const cfg = await api(base, '/api/auth/config');
    assert.equal(cfg.status, 200);
    assert.equal(cfg.data.mail, true);
    assert.equal(cfg.data.google, false);

    // Cadastro
    const reg = await api(base, '/api/auth/register', {
      method: 'POST',
      body: { email: 'Ana@Example.com', username: 'ana.silva', name: 'Ana Silva', password: 'secret123' },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.email, 'ana@example.com');
    assert.equal(reg.data.user.username, 'ana.silva');
    assert.equal(reg.data.user.emailVerified, false);

    // E-mail duplicado rejeitado
    const dup = await api(base, '/api/auth/register', {
      method: 'POST',
      body: { email: 'ana@example.com', username: 'outra', name: 'Outra', password: 'secret123' },
    });
    assert.equal(dup.status, 409);

    // Verifica e-mail pelo token enviado
    await new Promise((r) => setTimeout(r, 30));
    const verifyMail = sent.find((m) => m.kind === 'verify');
    assert.ok(verifyMail);
    const verifyToken = new URL(verifyMail.url).searchParams.get('verify');
    const ver = await api(base, '/api/auth/verify-email', { method: 'POST', body: { token: verifyToken } });
    assert.equal(ver.status, 200);

    // Atualiza perfil
    const patch = await api(base, '/api/auth/me', {
      method: 'PATCH',
      token: reg.data.token,
      body: { name: 'Ana S.', bio: 'Jogando agora' },
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.data.user.name, 'Ana S.');
    assert.equal(patch.data.user.bio, 'Jogando agora');
    assert.equal(patch.data.user.emailVerified, true);

    // Login por username
    const login = await api(base, '/api/auth/login', {
      method: 'POST',
      body: { login: '@ana.silva', password: 'secret123' },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.id, reg.data.user.id);

    // Esqueci minha senha
    const forgot = await api(base, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'ana@example.com' },
    });
    assert.equal(forgot.status, 200);
    const resetMail = sent.find((m) => m.kind === 'reset');
    assert.ok(resetMail);
    const resetToken = new URL(resetMail.url).searchParams.get('reset');

    // Redefinir senha invalida sessões antigas e retorna nova sessão
    const reset = await api(base, '/api/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, password: 'novaSenha456' },
    });
    assert.equal(reset.status, 200);
    assert.ok(reset.data.token);

    const oldMe = await api(base, '/api/auth/me', { token: reg.data.token });
    assert.equal(oldMe.status, 401);

    const newLogin = await api(base, '/api/auth/login', {
      method: 'POST',
      body: { login: 'ana@example.com', password: 'novaSenha456' },
    });
    assert.equal(newLogin.status, 200);
  } finally {
    await srv.close();
  }
});

test('login com Google OAuth (fluxo web e desktop poll)', async () => {
  const mockFetch = async (url) => {
    const s = String(url);
    if (s.includes('oauth2.googleapis.com/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'g-access' }) };
    }
    if (s.includes('openidconnect.googleapis.com/v1/userinfo')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          sub: 'google-123',
          email: 'carlos@gmail.com',
          name: 'Carlos Souza',
          picture: 'https://lh3.googleusercontent.com/avatar.png',
        }),
      };
    }
    throw new Error(`unexpected fetch ${s}`);
  };
  const srv = createDiscordiaServer({
    log: () => {},
    env: { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csec' },
    fetchImpl: mockFetch,
  });
  const { port } = await srv.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;

  try {
    const pollId = 'desktop_poll_1234567890abcdef';
    const start = await fetch(`${base}/api/auth/google/start?poll=${pollId}`, { redirect: 'manual' });
    assert.equal(start.status, 302);
    const googleUrl = new URL(start.headers.get('location'));
    const state = googleUrl.searchParams.get('state');
    assert.ok(state);

    const cb = await fetch(`${base}/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`);
    assert.equal(cb.status, 200);

    const polled = await api(base, `/api/auth/google/poll?id=${pollId}`);
    assert.equal(polled.status, 200);
    assert.equal(polled.data.ready, true);
    assert.equal(polled.data.user.email, 'carlos@gmail.com');
    assert.equal(polled.data.user.hasGoogle, true);
    assert.equal(polled.data.user.emailVerified, true);
  } finally {
    await srv.close();
  }
});

test('servidores, canais de texto/voz, amigos, DMs e eventos em tempo real', async () => {
  const srv = createDiscordiaServer({ log: () => {} });
  const { port } = await srv.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const u1 = (
      await api(base, '/api/auth/register', {
        method: 'POST',
        body: { email: 'a@test.com', username: 'alice', name: 'Alice', password: 'password1' },
      })
    ).data;
    const u2 = (
      await api(base, '/api/auth/register', {
        method: 'POST',
        body: { email: 'b@test.com', username: 'bruno', name: 'Bruno', password: 'password2' },
      })
    ).data;

    // Conectar sockets sociais
    const ws1 = wsClient(wsUrl);
    const ws2 = wsClient(wsUrl);
    await Promise.all([ws1.open(), ws2.open()]);
    ws1.send({ t: 'auth', token: u1.token });
    ws2.send({ t: 'auth', token: u2.token });
    await ws1.next('auth-ok');
    await ws2.next('auth-ok');

    // Alice cria servidor
    const created = await api(base, '/api/servers', {
      method: 'POST',
      token: u1.token,
      body: { name: 'Clube da Jogatina' },
    });
    assert.equal(created.status, 201);
    const server = created.data.server;
    assert.equal(server.channels.length, 3);
    const textCh = server.channels.find((c) => c.type === 'text');
    const voiceCh = server.channels.find((c) => c.type === 'voice');

    // Bruno não pode entrar no canal de voz antes de ser membro
    const wsVoiceBlocked = wsClient(wsUrl);
    await wsVoiceBlocked.open();
    wsVoiceBlocked.send({ t: 'join', room: voiceCh.roomId, token: u2.token, name: 'Bruno' });
    assert.equal((await wsVoiceBlocked.next('error')).code, 'bad-room');
    wsVoiceBlocked.ws.close();

    // Bruno entra no servidor por convite
    const joined = await api(base, `/api/invites/${server.inviteCode}/join`, {
      method: 'POST',
      token: u2.token,
    });
    assert.equal(joined.status, 200);

    // Alice manda mensagem no canal de texto -> Bruno recebe em tempo real e fica persistida
    const posted = await api(base, `/api/channels/${textCh.id}/messages`, {
      method: 'POST',
      token: u1.token,
      body: { text: 'Bora jogar hoje?' },
    });
    assert.equal(posted.status, 201);
    const rtCh = await ws2.next('channel-message');
    assert.equal(rtCh.message.text, 'Bora jogar hoje?');
    assert.equal(rtCh.message.author.username, 'alice');

    const hist = await api(base, `/api/channels/${textCh.id}/messages`, { token: u2.token });
    assert.equal(hist.data.messages.length, 1);

    // Bruno entra no canal de voz -> Alice recebe voice-presence
    const wsVoice = wsClient(wsUrl);
    await wsVoice.open();
    wsVoice.send({ t: 'join', room: voiceCh.roomId, token: u2.token, name: 'Bruno' });
    await wsVoice.next('welcome');
    const vp = await ws1.next('voice-presence');
    assert.equal(vp.channelId, voiceCh.id);
    assert.equal(vp.peers.length, 1);
    assert.equal(vp.peers[0].name, 'Bruno');
    wsVoice.ws.close();

    // DMs livres sem precisar ser amigo
    const dmThread = await api(base, '/api/dms', {
      method: 'POST',
      token: u1.token,
      body: { username: 'bruno' },
    });
    assert.equal(dmThread.status, 200);
    const tid = dmThread.data.thread.id;

    // Upload de arquivo autenticado e envio na DM
    const startUp = await api(base, '/files/start', {
      method: 'POST',
      token: u1.token,
      body: { name: 'nota.txt', size: 4, mime: 'text/plain' },
    });
    assert.equal(startUp.status, 200);
    const putRes = await fetch(`${base}/files/upload/${startUp.data.upload}?offset=0`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${u1.token}` },
      body: Buffer.from('hola'),
    });
    const uploaded = await putRes.json();
    assert.equal(uploaded.done, true);

    const dmSent = await api(base, `/api/dms/${tid}/messages`, {
      method: 'POST',
      token: u1.token,
      body: { text: 'Fala Bruno!', fileId: uploaded.file.id },
    });
    assert.equal(dmSent.status, 201);
    assert.equal(dmSent.data.message.file.name, 'nota.txt');

    const rtDm = await ws2.next('dm-message');
    assert.equal(rtDm.message.text, 'Fala Bruno!');

    // Pedido de amizade + aceitar
    const freq = await api(base, '/api/friends/request', {
      method: 'POST',
      token: u1.token,
      body: { username: 'bruno' },
    });
    assert.equal(freq.status, 201);
    const bFriends = await api(base, '/api/friends', { token: u2.token });
    assert.equal(bFriends.data.incoming.length, 1);
    const acc = await api(base, `/api/friends/${bFriends.data.incoming[0].id}/accept`, {
      method: 'POST',
      token: u2.token,
    });
    assert.equal(acc.status, 200);
    const aFriends = await api(base, '/api/friends', { token: u1.token });
    assert.equal(aFriends.data.friends.length, 1);
    assert.equal(aFriends.data.friends[0].user.username, 'bruno');

    // Banner GIF animado + cor + endpoint de card de perfil
    const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const bannerUp = await api(base, '/api/auth/me', {
      method: 'PATCH',
      token: u2.token,
      body: { banner: gif, bannerColor: '#6656f5', bio: 'Curto RPG' },
    });
    assert.equal(bannerUp.status, 200);
    assert.equal(bannerUp.data.user.banner, gif);
    assert.equal(bannerUp.data.user.bannerColor, '#6656f5');

    const card = await api(base, `/api/users/${u2.user.id}`, { token: u1.token });
    assert.equal(card.status, 200);
    assert.equal(card.data.user.banner, gif);
    assert.equal(card.data.user.bannerColor, '#6656f5');
    assert.equal(card.data.user.bio, 'Curto RPG');
    assert.equal(card.data.friendship.status, 'accepted');
    assert.equal(card.data.mutualServers.length, 1);
    assert.equal(card.data.mutualServers[0].name, 'Clube da Jogatina');

    ws1.ws.close();
    ws2.ws.close();
  } finally {
    await srv.close();
  }
});
