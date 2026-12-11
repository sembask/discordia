// Autenticação de contas: e-mail + senha (scrypt), sessões com bearer token,
// recuperação/verificação por e-mail e login com Google (OAuth 2.0).

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { selfUser } from './db.js';

const scrypt = promisify(crypto.scrypt);

const SESSION_TTL_MS = 30 * 24 * 3600_000; // 30 dias
const RESET_TTL_MS = 60 * 60_000; // 1 hora
const VERIFY_TTL_MS = 24 * 3600_000; // 24 horas
const OAUTH_STATE_TTL_MS = 10 * 60_000; // 10 min
const DESKTOP_POLL_TTL_MS = 3 * 60_000; // 3 min

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_RE = /^[a-z0-9._]{3,24}$/;
const DATA_AVATAR_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const HTTPS_AVATAR_RE = /^https:\/\/[^\s"'<>]{1,500}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_AVATAR_CHARS = 2_000_000;
const MAX_BANNER_CHARS = 5_600_000;

export class ApiError extends Error {
  constructor(status, message, extra = null) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  const expected = Buffer.from(hex, 'hex');
  const derived = await scrypt(password, salt, expected.length);
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function normalizeEmail(raw) {
  return String(raw ?? '').trim().toLowerCase().slice(0, 120);
}

export function normalizeUsername(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9._]/g, '')
    .slice(0, 24);
}

export function normalizeDisplayName(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 32);
}

export function sanitizeAvatar(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') return null;
  if (raw.length <= MAX_AVATAR_CHARS && DATA_AVATAR_RE.test(raw)) return raw;
  if (HTTPS_AVATAR_RE.test(raw)) return raw;
  return null;
}

export function sanitizeBanner(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') return null;
  if (raw.length <= MAX_BANNER_CHARS && DATA_AVATAR_RE.test(raw)) return raw;
  if (HTTPS_AVATAR_RE.test(raw)) return raw;
  return null;
}

export function sanitizeBannerColor(raw) {
  if (raw == null || raw === '') return '';
  if (typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim())) return raw.trim().toLowerCase();
  return null;
}

/** Determina a URL pública do servidor (para links de e-mail e callback do Google). */
export function publicOrigin(req, env = process.env) {
  if (env.APP_URL) return env.APP_URL.replace(/\/+$/, '');
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = fwdProto || (req.socket?.encrypted ? 'https' : 'http');
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:8787').split(',')[0].trim();
  return `${proto}://${host}`;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function oauthFinishPage({ ok, message }) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Discordia — Login com Google</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0c10;color:#eceef4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif;padding:24px}
    .card{max-width:420px;background:#121419;border:1px solid #252a35;border-radius:20px;padding:32px;text-align:center;box-shadow:0 16px 40px -14px rgba(0,0,0,.7)}
    h1{margin:0 0 10px;font-size:20px}
    p{margin:0;color:#8f96a8;font-size:14px;line-height:1.6}
    .ok{color:#2fd27c}.err{color:#f2555a}
  </style>
</head>
<body>
  <div class="card">
    <h1 class="${ok ? 'ok' : 'err'}">${ok ? 'Login concluído!' : 'Não foi possível entrar'}</h1>
    <p>${escapeHtml(message)}</p>
  </div>
</body>
</html>`;
}

export function createAuth({ db, mailer, env = process.env, log = console.log, fetchImpl = fetch, onProfileUpdate = null }) {
  const googleClientId = (env.GOOGLE_CLIENT_ID || '').trim();
  const googleClientSecret = (env.GOOGLE_CLIENT_SECRET || '').trim();
  const googleEnabled = !!(googleClientId && googleClientSecret);

  /** Estados OAuth pendentes: state -> { createdAt, pollId } */
  const oauthStates = new Map();
  /** Resultados temporários para login via app desktop: pollId -> { token, user, expiresAt } */
  const desktopPolls = new Map();
  /** Rate limit simples por IP para rotas sensíveis. */
  const ipBuckets = new Map();

  function checkRate(req, key, burst, perMin) {
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    const id = `${key}:${ip}`;
    const now = Date.now();
    let b = ipBuckets.get(id);
    if (!b) {
      b = { tokens: burst, last: now };
      ipBuckets.set(id, b);
    }
    b.tokens = Math.min(burst, b.tokens + ((now - b.last) / 60_000) * perMin);
    b.last = now;
    if (b.tokens < 1) throw new ApiError(429, 'Muitas tentativas. Aguarde um instante e tente de novo.');
    b.tokens -= 1;
  }

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of oauthStates) if (now - v.createdAt > OAUTH_STATE_TTL_MS) oauthStates.delete(k);
    for (const [k, v] of desktopPolls) if (now > v.expiresAt) desktopPolls.delete(k);
    if (ipBuckets.size > 5000) ipBuckets.clear();
  }, 60_000);
  cleanupTimer.unref?.();

  // ---- Consultas SQL preparadas ----
  const qUserById = db.prepare('SELECT * FROM users WHERE id = ?');
  const qUserByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
  const qUserByUsername = db.prepare('SELECT * FROM users WHERE username = ?');
  const qUserByGoogle = db.prepare('SELECT * FROM users WHERE google_id = ?');
  const qInsertUser = db.prepare(
    'INSERT INTO users (id, email, username, name, avatar, bio, password_hash, google_id, email_verified, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const qInsertSession = db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)');
  const qSessionUser = db.prepare(
    'SELECT u.*, s.expires_at AS session_expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
  );
  const qDeleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const qDeleteUserSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  const qInsertAuthToken = db.prepare('INSERT INTO auth_tokens (token_hash, user_id, kind, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)');
  const qFindAuthToken = db.prepare('SELECT * FROM auth_tokens WHERE token_hash = ? AND kind = ?');
  const qUseAuthToken = db.prepare('UPDATE auth_tokens SET used_at = ? WHERE token_hash = ?');
  const qDeleteTokensKind = db.prepare('DELETE FROM auth_tokens WHERE user_id = ? AND kind = ?');

  function createSession(userId) {
    const token = randomToken(32);
    const now = Date.now();
    qInsertSession.run(sha256(token), userId, now, now + SESSION_TTL_MS);
    return token;
  }

  function authenticateToken(token) {
    if (!token || typeof token !== 'string') return null;
    const row = qSessionUser.get(sha256(token));
    if (!row) return null;
    if (row.session_expires_at < Date.now()) {
      qDeleteSession.run(sha256(token));
      return null;
    }
    return row;
  }

  function extractToken(req) {
    const h = req.headers.authorization;
    if (typeof h === 'string' && h.toLowerCase().startsWith('bearer ')) {
      return h.slice(7).trim();
    }
    return null;
  }

  function authenticateReq(req) {
    return authenticateToken(extractToken(req));
  }

  function requireAuth(req) {
    const user = authenticateReq(req);
    if (!user) throw new ApiError(401, 'Faça login para continuar.');
    return user;
  }

  function generateUniqueUsername(baseRaw) {
    let base = String(baseRaw || 'usuario')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9._]/g, '')
      .slice(0, 18);
    if (base.length < 3) base = `${base || 'user'}${crypto.randomInt(100, 999)}`;
    if (!qUserByUsername.get(base)) return base;
    for (let i = 0; i < 20; i++) {
      const candidate = `${base.slice(0, 18)}${crypto.randomInt(10, 9999)}`;
      if (!qUserByUsername.get(candidate)) return candidate;
    }
    return `user_${randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}`;
  }

  function issueEmailToken(userId, kind, ttlMs) {
    qDeleteTokensKind.run(userId, kind);
    const token = randomToken(32);
    qInsertAuthToken.run(sha256(token), userId, kind, Date.now() + ttlMs);
    return token;
  }

  async function sendVerification(user, origin) {
    try {
      const token = issueEmailToken(user.id, 'verify', VERIFY_TTL_MS);
      const url = `${origin}/?verify=${encodeURIComponent(token)}`;
      await mailer.sendEmailVerification({ to: user.email, name: user.name, url });
    } catch (err) {
      log('[email] falha ao enviar verificação:', err.message);
    }
  }

  async function handle(req, res, pathname, url, { readJson, jsonReply }) {
    // 1. Configuração pública de auth
    if (pathname === '/api/auth/config' && req.method === 'GET') {
      jsonReply(res, 200, {
        google: googleEnabled,
        mail: mailer.configured,
        mailProvider: mailer.provider,
      });
      return true;
    }

    // 2. Cadastro com e-mail + senha
    if (pathname === '/api/auth/register' && req.method === 'POST') {
      checkRate(req, 'register', 10, 5);
      const body = await readJson(req, 32_768);
      const email = normalizeEmail(body.email);
      const username = normalizeUsername(body.username);
      const name = normalizeDisplayName(body.name || username);
      const password = String(body.password ?? '');

      if (!EMAIL_RE.test(email)) throw new ApiError(400, 'Informe um e-mail válido.');
      if (!USERNAME_RE.test(username)) {
        throw new ApiError(400, 'Nome de usuário precisa ter entre 3 e 24 caracteres (letras, números, ponto ou _).');
      }
      if (!name) throw new ApiError(400, 'Informe seu nome.');
      if (password.length < 6) throw new ApiError(400, 'A senha precisa ter pelo menos 6 caracteres.');
      if (password.length > 128) throw new ApiError(400, 'Senha longa demais.');

      if (qUserByEmail.get(email)) throw new ApiError(409, 'Já existe uma conta com este e-mail.');
      if (qUserByUsername.get(username)) throw new ApiError(409, 'Este nome de usuário já está em uso.');

      const id = crypto.randomUUID();
      const passwordHash = await hashPassword(password);
      const now = Date.now();
      qInsertUser.run(id, email, username, name, null, '', passwordHash, null, 0, now);

      const user = qUserById.get(id);
      const token = createSession(id);
      const origin = publicOrigin(req, env);
      void sendVerification(user, origin);

      jsonReply(res, 201, { token, user: selfUser(user) });
      return true;
    }

    // 3. Login com e-mail ou username + senha
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      checkRate(req, 'login', 15, 10);
      const body = await readJson(req, 16_384);
      const rawLogin = String(body.login ?? body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      if (!rawLogin || !password) throw new ApiError(400, 'Preencha e-mail/usuário e senha.');

      const isEmail = rawLogin.includes('@') && !rawLogin.startsWith('@');
      const user = isEmail
        ? qUserByEmail.get(rawLogin)
        : qUserByUsername.get(rawLogin.replace(/^@+/, ''));

      if (!user) throw new ApiError(401, 'E-mail/usuário ou senha incorretos.');
      if (!user.password_hash) {
        throw new ApiError(400, 'Esta conta foi criada com o Google. Entre com o Google ou use "Esqueci minha senha" para definir uma senha.');
      }
      const ok = await verifyPassword(password, user.password_hash);
      if (!ok) throw new ApiError(401, 'E-mail/usuário ou senha incorretos.');

      const token = createSession(user.id);
      jsonReply(res, 200, { token, user: selfUser(user) });
      return true;
    }

    // 4. Logout
    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      const token = extractToken(req);
      if (token) qDeleteSession.run(sha256(token));
      jsonReply(res, 200, { ok: true });
      return true;
    }

    // 5. Sessão atual
    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const user = requireAuth(req);
      jsonReply(res, 200, { user: selfUser(user) });
      return true;
    }

    // 6. Atualizar perfil
    if (pathname === '/api/auth/me' && req.method === 'PATCH') {
      const user = requireAuth(req);
      const body = await readJson(req, 6_800_000);
      let nextName = user.name;
      let nextUsername = user.username;
      let nextAvatar = user.avatar;
      let nextBanner = user.banner ?? null;
      let nextBannerColor = user.banner_color ?? '';
      let nextBio = user.bio;

      if ('name' in body) {
        const clean = normalizeDisplayName(body.name);
        if (!clean) throw new ApiError(400, 'O nome não pode ficar vazio.');
        nextName = clean;
      }
      if ('username' in body) {
        const clean = normalizeUsername(body.username);
        if (!USERNAME_RE.test(clean)) {
          throw new ApiError(400, 'Nome de usuário precisa ter 3–24 caracteres (letras, números, ponto ou _).');
        }
        const existing = qUserByUsername.get(clean);
        if (existing && existing.id !== user.id) throw new ApiError(409, 'Este nome de usuário já está em uso.');
        nextUsername = clean;
      }
      if ('avatar' in body) {
        if (body.avatar === null || body.avatar === '') {
          nextAvatar = null;
        } else {
          const clean = sanitizeAvatar(body.avatar);
          if (!clean) throw new ApiError(400, 'Foto de perfil inválida ou grande demais.');
          nextAvatar = clean;
        }
      }
      if ('banner' in body) {
        if (body.banner === null || body.banner === '') {
          nextBanner = null;
        } else {
          const clean = sanitizeBanner(body.banner);
          if (!clean) throw new ApiError(400, 'Banner inválido ou grande demais (máximo ~4 MB).');
          nextBanner = clean;
        }
      }
      if ('bannerColor' in body) {
        const clean = sanitizeBannerColor(body.bannerColor);
        if (clean === null) throw new ApiError(400, 'Cor do banner inválida.');
        nextBannerColor = clean;
      }
      if ('bio' in body) {
        nextBio = String(body.bio ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160);
      }

      db.prepare('UPDATE users SET name = ?, username = ?, avatar = ?, banner = ?, banner_color = ?, bio = ? WHERE id = ?').run(
        nextName,
        nextUsername,
        nextAvatar,
        nextBanner,
        nextBannerColor,
        nextBio,
        user.id,
      );
      const updated = qUserById.get(user.id);
      onProfileUpdate?.(updated);
      jsonReply(res, 200, { user: selfUser(updated) });
      return true;
    }

    // 7. Trocar / definir senha
    if (pathname === '/api/auth/change-password' && req.method === 'POST') {
      const user = requireAuth(req);
      const body = await readJson(req, 16_384);
      const currentPassword = String(body.currentPassword ?? '');
      const newPassword = String(body.newPassword ?? '');
      if (newPassword.length < 6) throw new ApiError(400, 'A nova senha precisa ter pelo menos 6 caracteres.');
      if (newPassword.length > 128) throw new ApiError(400, 'Senha longa demais.');

      if (user.password_hash) {
        const ok = await verifyPassword(currentPassword, user.password_hash);
        if (!ok) throw new ApiError(401, 'Senha atual incorreta.');
      }
      const nextHash = await hashPassword(newPassword);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextHash, user.id);
      jsonReply(res, 200, { ok: true, user: selfUser(qUserById.get(user.id)) });
      return true;
    }

    // 8. Esqueci minha senha
    if (pathname === '/api/auth/forgot-password' && req.method === 'POST') {
      checkRate(req, 'forgot', 6, 3);
      const body = await readJson(req, 8192);
      const email = normalizeEmail(body.email);
      if (!EMAIL_RE.test(email)) throw new ApiError(400, 'Informe um e-mail válido.');

      const user = qUserByEmail.get(email);
      if (user) {
        const token = issueEmailToken(user.id, 'reset', RESET_TTL_MS);
        const resetUrl = `${publicOrigin(req, env)}/?reset=${encodeURIComponent(token)}`;
        try {
          await mailer.sendPasswordReset({ to: user.email, name: user.name, url: resetUrl });
        } catch (err) {
          log('[email] falha ao enviar recuperação:', err.message);
          throw new ApiError(502, 'Não foi possível enviar o e-mail agora. Tente novamente em instantes.');
        }
      }
      jsonReply(res, 200, {
        ok: true,
        mailConfigured: mailer.configured,
        message: 'Se este e-mail estiver cadastrado, enviamos um link de recuperação.',
      });
      return true;
    }

    // 9. Redefinir senha com token do e-mail
    if (pathname === '/api/auth/reset-password' && req.method === 'POST') {
      checkRate(req, 'reset', 10, 5);
      const body = await readJson(req, 8192);
      const token = String(body.token ?? '').trim();
      const password = String(body.password ?? '');
      if (!token) throw new ApiError(400, 'Token de recuperação ausente.');
      if (password.length < 6) throw new ApiError(400, 'A nova senha precisa ter pelo menos 6 caracteres.');
      if (password.length > 128) throw new ApiError(400, 'Senha longa demais.');

      const row = qFindAuthToken.get(sha256(token), 'reset');
      if (!row || row.used_at || row.expires_at < Date.now()) {
        throw new ApiError(400, 'Este link de recuperação expirou ou já foi usado. Peça um novo.');
      }

      const nextHash = await hashPassword(password);
      db.prepare('UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?').run(nextHash, row.user_id);
      qUseAuthToken.run(Date.now(), row.token_hash);
      qDeleteUserSessions.run(row.user_id);

      const sessionToken = createSession(row.user_id);
      const user = qUserById.get(row.user_id);
      jsonReply(res, 200, { ok: true, token: sessionToken, user: selfUser(user) });
      return true;
    }

    // 10. Verificar e-mail
    if (pathname === '/api/auth/verify-email' && req.method === 'POST') {
      const body = await readJson(req, 8192);
      const token = String(body.token ?? '').trim();
      if (!token) throw new ApiError(400, 'Token ausente.');
      const row = qFindAuthToken.get(sha256(token), 'verify');
      if (!row || row.used_at || row.expires_at < Date.now()) {
        throw new ApiError(400, 'Link de verificação expirado ou inválido.');
      }
      db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(row.user_id);
      qUseAuthToken.run(Date.now(), row.token_hash);
      jsonReply(res, 200, { ok: true });
      return true;
    }

    // 11. Reenviar verificação de e-mail
    if (pathname === '/api/auth/resend-verification' && req.method === 'POST') {
      checkRate(req, 'resend', 4, 2);
      const user = requireAuth(req);
      if (user.email_verified) {
        jsonReply(res, 200, { ok: true, alreadyVerified: true });
        return true;
      }
      await sendVerification(user, publicOrigin(req, env));
      jsonReply(res, 200, { ok: true, mailConfigured: mailer.configured });
      return true;
    }

    // 12. Google OAuth: iniciar fluxo
    if (pathname === '/api/auth/google/start' && req.method === 'GET') {
      if (!googleEnabled) {
        res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' });
        res.end(oauthFinishPage({ ok: false, message: 'Login com Google ainda não está configurado neste servidor.' }));
        return true;
      }
      const state = randomToken(24);
      const pollId = url.searchParams.get('poll') || null;
      if (pollId && !/^[A-Za-z0-9_-]{16,80}$/.test(pollId)) {
        throw new ApiError(400, 'Identificador inválido.');
      }
      oauthStates.set(state, { createdAt: Date.now(), pollId });
      const redirectUri = `${publicOrigin(req, env)}/api/auth/google/callback`;
      const params = new URLSearchParams({
        client_id: googleClientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        prompt: 'select_account',
      });
      res.writeHead(302, { location: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
      res.end();
      return true;
    }

    // 13. Google OAuth: callback
    if (pathname === '/api/auth/google/callback' && req.method === 'GET') {
      const origin = publicOrigin(req, env);
      const state = url.searchParams.get('state') || '';
      const code = url.searchParams.get('code') || '';
      const errParam = url.searchParams.get('error');
      const saved = oauthStates.get(state);
      oauthStates.delete(state);

      const finishError = (message) => {
        if (saved?.pollId) {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(oauthFinishPage({ ok: false, message }));
        } else {
          res.writeHead(302, { location: `${origin}/?auth_error=${encodeURIComponent(message)}` });
          res.end();
        }
      };

      if (!saved || Date.now() - saved.createdAt > OAUTH_STATE_TTL_MS) {
        finishError('Sessão de login expirada. Tente novamente.');
        return true;
      }
      if (errParam || !code) {
        finishError('Login com Google cancelado.');
        return true;
      }

      try {
        const redirectUri = `${origin}/api/auth/google/callback`;
        const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: googleClientId,
            client_secret: googleClientSecret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
          }),
        });
        if (!tokenRes.ok) throw new Error(`Google token HTTP ${tokenRes.status}`);
        const tokenData = await tokenRes.json();

        const infoRes = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { authorization: `Bearer ${tokenData.access_token}` },
        });
        if (!infoRes.ok) throw new Error(`Google userinfo HTTP ${infoRes.status}`);
        const profile = await infoRes.json();

        const googleId = String(profile.sub || '').trim();
        const email = normalizeEmail(profile.email);
        if (!googleId || !EMAIL_RE.test(email)) throw new Error('Perfil do Google incompleto.');

        let user = qUserByGoogle.get(googleId) || qUserByEmail.get(email);
        if (user) {
          // Vincula Google à conta existente com o mesmo e-mail e marca verificado.
          const nextAvatar = user.avatar || sanitizeAvatar(profile.picture);
          db.prepare('UPDATE users SET google_id = ?, email_verified = 1, avatar = ? WHERE id = ?').run(
            googleId,
            nextAvatar,
            user.id,
          );
          user = qUserById.get(user.id);
        } else {
          const id = crypto.randomUUID();
          const name = normalizeDisplayName(profile.name || email.split('@')[0]) || 'Usuário';
          const username = generateUniqueUsername(email.split('@')[0] || name);
          const avatar = sanitizeAvatar(profile.picture);
          qInsertUser.run(id, email, username, name, avatar, '', null, googleId, 1, Date.now());
          user = qUserById.get(id);
        }

        const sessionToken = createSession(user.id);
        if (saved.pollId) {
          desktopPolls.set(saved.pollId, {
            token: sessionToken,
            user: selfUser(user),
            expiresAt: Date.now() + DESKTOP_POLL_TTL_MS,
          });
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(oauthFinishPage({ ok: true, message: 'Você entrou com o Google! Pode fechar esta aba e voltar para o Discordia.' }));
        } else {
          res.writeHead(302, { location: `${origin}/?auth_token=${encodeURIComponent(sessionToken)}` });
          res.end();
        }
      } catch (err) {
        log('[google-oauth] falha:', err.message);
        finishError('Erro ao autenticar com o Google. Tente novamente.');
      }
      return true;
    }

    // 14. Google OAuth: polling para app desktop Electron
    if (pathname === '/api/auth/google/poll' && req.method === 'GET') {
      const pollId = url.searchParams.get('id') || '';
      const found = desktopPolls.get(pollId);
      if (!found || found.expiresAt < Date.now()) {
        desktopPolls.delete(pollId);
        jsonReply(res, 200, { ready: false });
        return true;
      }
      desktopPolls.delete(pollId);
      jsonReply(res, 200, { ready: true, token: found.token, user: found.user });
      return true;
    }

    return false;
  }

  return {
    googleEnabled,
    authenticateToken,
    authenticateReq,
    requireAuth,
    createSession,
    getUserById: (id) => qUserById.get(id),
    handle,
    close() {
      clearInterval(cleanupTimer);
    },
  };
}
