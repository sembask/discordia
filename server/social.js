// Recursos sociais do Discordia: servidores, canais de texto e voz,
// mensagens persistidas, convites, amigos e conversas diretas (DMs).

import crypto from 'node:crypto';
import { ApiError, sanitizeAvatar } from './auth.js';
import { publicUser } from './db.js';

const MAX_SERVERS_PER_USER = 50;
const MAX_CHANNELS_PER_SERVER = 50;
const MAX_MESSAGE_TEXT = 2000;
const MAX_IMAGE_CHARS = 4_000_000;
const IMAGE_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function cleanText(raw, max) {
  return String(raw ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
}

function cleanChannelName(raw, type) {
  const base = cleanText(raw, 40);
  if (!base) return '';
  if (type === 'text') {
    return base
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-_]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);
  }
  return base.slice(0, 32);
}

function randomInviteCode() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function sanitizeMessageImage(raw) {
  if (raw == null || raw === '') return null;
  return typeof raw === 'string' && raw.length <= MAX_IMAGE_CHARS && IMAGE_RE.test(raw) ? raw : null;
}

function parseFileJson(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function createSocial({
  db,
  auth,
  isUserOnline,
  getVoicePeersForChannel,
  notifyUsers,
  claimUserFile,
  isFileLive,
}) {
  const qUserById = db.prepare('SELECT * FROM users WHERE id = ?');
  const qUserByUsername = db.prepare('SELECT * FROM users WHERE username = ?');
  const qServerById = db.prepare('SELECT * FROM servers WHERE id = ?');
  const qServerByInvite = db.prepare('SELECT * FROM servers WHERE invite_code = ?');
  const qMembership = db.prepare('SELECT * FROM server_members WHERE server_id = ? AND user_id = ?');
  const qServerMemberIds = db.prepare('SELECT user_id FROM server_members WHERE server_id = ?');
  const qChannelById = db.prepare('SELECT * FROM channels WHERE id = ?');
  const qServerChannels = db.prepare('SELECT * FROM channels WHERE server_id = ? ORDER BY position ASC, created_at ASC');

  function memberIdsOfServer(serverId) {
    return qServerMemberIds.all(serverId).map((r) => r.user_id);
  }

  function isMember(serverId, userId) {
    return !!qMembership.get(serverId, userId);
  }

  function requireMember(serverId, userId) {
    const m = qMembership.get(serverId, userId);
    if (!m) throw new ApiError(403, 'Você não faz parte deste servidor.');
    return m;
  }

  function serializeChannel(c) {
    return {
      id: c.id,
      serverId: c.server_id,
      name: c.name,
      type: c.type,
      position: c.position,
      roomId: c.type === 'voice' ? `v-${c.id}` : null,
      voicePeers: c.type === 'voice' ? getVoicePeersForChannel(c.id) : [],
    };
  }

  function serializeServer(s, myRole = 'member') {
    const channels = qServerChannels.all(s.id).map(serializeChannel);
    const memberCount = db.prepare('SELECT COUNT(*) AS n FROM server_members WHERE server_id = ?').get(s.id).n;
    return {
      id: s.id,
      name: s.name,
      icon: s.icon || null,
      ownerId: s.owner_id,
      inviteCode: s.invite_code,
      role: myRole,
      memberCount,
      channels,
      createdAt: s.created_at,
    };
  }

  function serializeMessage(row, fileField = 'file_json') {
    let file = parseFileJson(row[fileField]);
    if (file && !file.expired && isFileLive && !isFileLive(file.id)) {
      file = { ...file, expired: true };
    }
    return {
      id: row.id,
      channelId: row.channel_id ?? undefined,
      threadId: row.thread_id ?? undefined,
      authorId: row.author_id,
      author: {
        id: row.author_id,
        username: row.author_username,
        name: row.author_name,
        avatar: row.author_avatar || null,
      },
      text: row.text,
      image: row.image || null,
      file,
      createdAt: row.created_at,
      editedAt: row.edited_at || null,
    };
  }

  function listUserServers(userId) {
    const rows = db
      .prepare(
        `SELECT s.*, m.role AS my_role
         FROM servers s
         JOIN server_members m ON m.server_id = s.id
         WHERE m.user_id = ?
         ORDER BY m.joined_at ASC`,
      )
      .all(userId);
    return rows.map((r) => serializeServer(r, r.my_role));
  }

  function listServerMembers(serverId) {
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.name, u.avatar, u.bio, m.role, m.joined_at
         FROM server_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.server_id = ?
         ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.name COLLATE NOCASE ASC`,
      )
      .all(serverId);
    return rows.map((r) => ({
      ...publicUser(r),
      role: r.role,
      joinedAt: r.joined_at,
      online: isUserOnline(r.id),
    }));
  }

  function listFriends(userId) {
    const rows = db
      .prepare(
        `SELECT f.*,
                u.id AS other_id, u.username AS other_username, u.name AS other_name, u.avatar AS other_avatar, u.bio AS other_bio
         FROM friendships f
         JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
         WHERE f.requester_id = ? OR f.addressee_id = ?
         ORDER BY f.updated_at DESC`,
      )
      .all(userId, userId, userId);

    const friends = [];
    const incoming = [];
    const outgoing = [];
    for (const r of rows) {
      const item = {
        id: r.id,
        status: r.status,
        createdAt: r.created_at,
        user: {
          id: r.other_id,
          username: r.other_username,
          name: r.other_name,
          avatar: r.other_avatar || null,
          bio: r.other_bio || '',
          online: isUserOnline(r.other_id),
        },
      };
      if (r.status === 'accepted') friends.push(item);
      else if (r.addressee_id === userId) incoming.push(item);
      else outgoing.push(item);
    }
    return { friends, incoming, outgoing };
  }

  function getOrCreateDmThread(userId, otherUserId) {
    if (userId === otherUserId) throw new ApiError(400, 'Você não pode abrir conversa consigo mesmo.');
    const other = qUserById.get(otherUserId);
    if (!other) throw new ApiError(404, 'Usuário não encontrado.');
    const [a, b] = userId < otherUserId ? [userId, otherUserId] : [otherUserId, userId];
    let thread = db.prepare('SELECT * FROM dm_threads WHERE user_a = ? AND user_b = ?').get(a, b);
    if (!thread) {
      const id = crypto.randomUUID();
      const now = Date.now();
      db.prepare('INSERT INTO dm_threads (id, user_a, user_b, created_at, last_message_at) VALUES (?, ?, ?, ?, ?)').run(
        id,
        a,
        b,
        now,
        now,
      );
      thread = db.prepare('SELECT * FROM dm_threads WHERE id = ?').get(id);
    }
    return { thread, other };
  }

  function serializeDmThread(t, viewerId) {
    const otherId = t.user_a === viewerId ? t.user_b : t.user_a;
    const other = qUserById.get(otherId);
    const last = db
      .prepare('SELECT text, image, file_json, author_id, created_at FROM dm_messages WHERE thread_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(t.id);
    return {
      id: t.id,
      roomId: `dm-${t.id}`,
      lastMessageAt: t.last_message_at,
      lastMessage: last
        ? {
            text: last.text || (last.image ? '📷 Imagem' : last.file_json ? '📎 Arquivo' : ''),
            authorId: last.author_id,
            createdAt: last.created_at,
          }
        : null,
      user: other
        ? {
            ...publicUser(other),
            online: isUserOnline(other.id),
          }
        : null,
    };
  }

  function listDms(userId) {
    const rows = db
      .prepare('SELECT * FROM dm_threads WHERE user_a = ? OR user_b = ? ORDER BY last_message_at DESC')
      .all(userId, userId);
    return rows.map((t) => serializeDmThread(t, userId)).filter((t) => t.user);
  }

  function relatedUserIds(userId) {
    const set = new Set();
    // Colegas de servidor
    const peers = db
      .prepare(
        `SELECT DISTINCT m2.user_id
         FROM server_members m1
         JOIN server_members m2 ON m2.server_id = m1.server_id
         WHERE m1.user_id = ? AND m2.user_id != ?`,
      )
      .all(userId, userId);
    for (const r of peers) set.add(r.user_id);
    // Amigos / pendentes
    const fr = db
      .prepare('SELECT requester_id, addressee_id FROM friendships WHERE requester_id = ? OR addressee_id = ?')
      .all(userId, userId);
    for (const r of fr) set.add(r.requester_id === userId ? r.addressee_id : r.requester_id);
    // DMs
    const dms = db.prepare('SELECT user_a, user_b FROM dm_threads WHERE user_a = ? OR user_b = ?').all(userId, userId);
    for (const r of dms) set.add(r.user_a === userId ? r.user_b : r.user_a);
    return [...set];
  }

  function getChannelByVoiceRoom(roomId) {
    if (!roomId || !roomId.startsWith('v-')) return null;
    const channelId = roomId.slice(2);
    const ch = qChannelById.get(channelId);
    return ch && ch.type === 'voice' ? ch : null;
  }

  function canAccessDmRoom(roomId, userId) {
    if (!roomId || !roomId.startsWith('dm-')) return false;
    const threadId = roomId.slice(3);
    const t = db.prepare('SELECT user_a, user_b FROM dm_threads WHERE id = ?').get(threadId);
    return !!t && (t.user_a === userId || t.user_b === userId);
  }

  async function handle(req, res, pathname, url, { readJson, jsonReply }) {
    // ---- Servidores ----
    if (pathname === '/api/servers' && req.method === 'GET') {
      const user = auth.requireAuth(req);
      jsonReply(res, 200, { servers: listUserServers(user.id) });
      return true;
    }

    if (pathname === '/api/servers' && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const count = db.prepare('SELECT COUNT(*) AS n FROM server_members WHERE user_id = ?').get(user.id).n;
      if (count >= MAX_SERVERS_PER_USER) throw new ApiError(400, `Limite de ${MAX_SERVERS_PER_USER} servidores atingido.`);

      const body = await readJson(req, 350_000);
      const name = cleanText(body.name, 64);
      if (!name) throw new ApiError(400, 'Dê um nome ao servidor.');
      const icon = body.icon ? sanitizeAvatar(body.icon) : null;

      const serverId = crypto.randomUUID();
      let inviteCode = randomInviteCode();
      while (qServerByInvite.get(inviteCode)) inviteCode = randomInviteCode();
      const now = Date.now();

      db.prepare('INSERT INTO servers (id, name, icon, owner_id, invite_code, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        serverId,
        name,
        icon,
        user.id,
        inviteCode,
        now,
      );
      db.prepare('INSERT INTO server_members (server_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
        serverId,
        user.id,
        'owner',
        now,
      );

      // Canais iniciais padrão (como no Discord)
      const insertCh = db.prepare('INSERT INTO channels (id, server_id, name, type, position, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      insertCh.run(crypto.randomUUID(), serverId, 'geral', 'text', 0, now);
      insertCh.run(crypto.randomUUID(), serverId, 'midia', 'text', 1, now + 1);
      insertCh.run(crypto.randomUUID(), serverId, 'Sala de Voz', 'voice', 2, now + 2);

      const server = serializeServer(qServerById.get(serverId), 'owner');
      jsonReply(res, 201, { server });
      return true;
    }

    let m;

    // Editar servidor
    if ((m = /^\/api\/servers\/([a-f0-9-]{36})$/.exec(pathname)) && req.method === 'PATCH') {
      const user = auth.requireAuth(req);
      const serverId = m[1];
      const member = requireMember(serverId, user.id);
      if (member.role !== 'owner' && member.role !== 'admin') throw new ApiError(403, 'Sem permissão para editar este servidor.');
      const current = qServerById.get(serverId);
      if (!current) throw new ApiError(404, 'Servidor não encontrado.');
      const body = await readJson(req, 350_000);
      const nextName = 'name' in body ? cleanText(body.name, 64) : current.name;
      if (!nextName) throw new ApiError(400, 'O nome do servidor não pode ficar vazio.');
      let nextIcon = current.icon;
      if ('icon' in body) nextIcon = body.icon ? sanitizeAvatar(body.icon) : null;

      db.prepare('UPDATE servers SET name = ?, icon = ? WHERE id = ?').run(nextName, nextIcon, serverId);
      const updated = serializeServer(qServerById.get(serverId), member.role);
      notifyUsers(memberIdsOfServer(serverId), { t: 'server-updated', serverId });
      jsonReply(res, 200, { server: updated });
      return true;
    }

    // Apagar servidor
    if ((m = /^\/api\/servers\/([a-f0-9-]{36})$/.exec(pathname)) && req.method === 'DELETE') {
      const user = auth.requireAuth(req);
      const serverId = m[1];
      const current = qServerById.get(serverId);
      if (!current) throw new ApiError(404, 'Servidor não encontrado.');
      if (current.owner_id !== user.id) throw new ApiError(403, 'Apenas o dono pode apagar o servidor.');
      const members = memberIdsOfServer(serverId);
      db.prepare('DELETE FROM servers WHERE id = ?').run(serverId);
      notifyUsers(members, { t: 'server-deleted', serverId });
      jsonReply(res, 200, { ok: true });
      return true;
    }

    // Sair do servidor
    if ((m = /^\/api\/servers\/([a-f0-9-]{36})\/leave$/.exec(pathname)) && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const serverId = m[1];
      const current = qServerById.get(serverId);
      if (!current) throw new ApiError(404, 'Servidor não encontrado.');
      if (current.owner_id === user.id) {
        throw new ApiError(400, 'O dono não pode sair sem apagar o servidor.');
      }
      db.prepare('DELETE FROM server_members WHERE server_id = ? AND user_id = ?').run(serverId, user.id);
      notifyUsers(memberIdsOfServer(serverId), { t: 'server-updated', serverId });
      jsonReply(res, 200, { ok: true });
      return true;
    }

    // Regenerar convite
    if ((m = /^\/api\/servers\/([a-f0-9-]{36})\/invite\/regenerate$/.exec(pathname)) && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const serverId = m[1];
      const member = requireMember(serverId, user.id);
      if (member.role !== 'owner' && member.role !== 'admin') throw new ApiError(403, 'Sem permissão.');
      let inviteCode = randomInviteCode();
      while (qServerByInvite.get(inviteCode)) inviteCode = randomInviteCode();
      db.prepare('UPDATE servers SET invite_code = ? WHERE id = ?').run(inviteCode, serverId);
      notifyUsers(memberIdsOfServer(serverId), { t: 'server-updated', serverId });
      jsonReply(res, 200, { inviteCode });
      return true;
    }

    // Membros do servidor
    if ((m = /^\/api\/servers\/([a-f0-9-]{36})\/members$/.exec(pathname)) && req.method === 'GET') {
      const user = auth.requireAuth(req);
      const serverId = m[1];
      requireMember(serverId, user.id);
      jsonReply(res, 200, { members: listServerMembers(serverId) });
      return true;
    }

    // Prévia de convite (pública)
    if ((m = /^\/api\/invites\/([a-z0-9_-]{4,32})$/i.exec(pathname)) && req.method === 'GET') {
      const code = m[1].toLowerCase();
      const s = qServerByInvite.get(code);
      if (!s) throw new ApiError(404, 'Convite inválido ou expirado.');
      const memberCount = db.prepare('SELECT COUNT(*) AS n FROM server_members WHERE server_id = ?').get(s.id).n;
      jsonReply(res, 200, {
        invite: {
          code: s.invite_code,
          serverId: s.id,
          name: s.name,
          icon: s.icon || null,
          memberCount,
        },
      });
      return true;
    }

    // Entrar em servidor por convite
    if ((m = /^\/api\/invites\/([a-z0-9_-]{4,32})\/join$/i.exec(pathname)) && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const code = m[1].toLowerCase();
      const s = qServerByInvite.get(code);
      if (!s) throw new ApiError(404, 'Convite inválido ou expirado.');
      const existing = qMembership.get(s.id, user.id);
      if (!existing) {
        const count = db.prepare('SELECT COUNT(*) AS n FROM server_members WHERE user_id = ?').get(user.id).n;
        if (count >= MAX_SERVERS_PER_USER) throw new ApiError(400, `Limite de ${MAX_SERVERS_PER_USER} servidores atingido.`);
        db.prepare('INSERT INTO server_members (server_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
          s.id,
          user.id,
          'member',
          Date.now(),
        );
        notifyUsers(memberIdsOfServer(s.id), { t: 'server-updated', serverId: s.id });
      }
      jsonReply(res, 200, { server: serializeServer(s, existing?.role || 'member') });
      return true;
    }

    // ---- Canais ----
    if ((m = /^\/api\/servers\/([a-f0-9-]{36})\/channels$/.exec(pathname)) && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const serverId = m[1];
      const member = requireMember(serverId, user.id);
      if (member.role !== 'owner' && member.role !== 'admin') {
        throw new ApiError(403, 'Apenas donos e admins podem criar canais.');
      }
      const existingCount = db.prepare('SELECT COUNT(*) AS n FROM channels WHERE server_id = ?').get(serverId).n;
      if (existingCount >= MAX_CHANNELS_PER_SERVER) {
        throw new ApiError(400, `Limite de ${MAX_CHANNELS_PER_SERVER} canais atingido.`);
      }
      const body = await readJson(req, 8192);
      const type = body.type === 'voice' ? 'voice' : 'text';
      const name = cleanChannelName(body.name, type);
      if (!name) throw new ApiError(400, 'Informe um nome válido para o canal.');

      const id = crypto.randomUUID();
      const maxPos = db.prepare('SELECT COALESCE(MAX(position), -1) AS p FROM channels WHERE server_id = ?').get(serverId).p;
      db.prepare('INSERT INTO channels (id, server_id, name, type, position, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        serverId,
        name,
        type,
        maxPos + 1,
        Date.now(),
      );
      const ch = serializeChannel(qChannelById.get(id));
      notifyUsers(memberIdsOfServer(serverId), { t: 'server-updated', serverId });
      jsonReply(res, 201, { channel: ch });
      return true;
    }

    if ((m = /^\/api\/channels\/([a-f0-9-]{36})$/.exec(pathname)) && req.method === 'PATCH') {
      const user = auth.requireAuth(req);
      const ch = qChannelById.get(m[1]);
      if (!ch) throw new ApiError(404, 'Canal não encontrado.');
      const member = requireMember(ch.server_id, user.id);
      if (member.role !== 'owner' && member.role !== 'admin') throw new ApiError(403, 'Sem permissão.');
      const body = await readJson(req, 8192);
      const name = cleanChannelName(body.name, ch.type);
      if (!name) throw new ApiError(400, 'Nome de canal inválido.');
      db.prepare('UPDATE channels SET name = ? WHERE id = ?').run(name, ch.id);
      notifyUsers(memberIdsOfServer(ch.server_id), { t: 'server-updated', serverId: ch.server_id });
      jsonReply(res, 200, { channel: serializeChannel(qChannelById.get(ch.id)) });
      return true;
    }

    if ((m = /^\/api\/channels\/([a-f0-9-]{36})$/.exec(pathname)) && req.method === 'DELETE') {
      const user = auth.requireAuth(req);
      const ch = qChannelById.get(m[1]);
      if (!ch) throw new ApiError(404, 'Canal não encontrado.');
      const member = requireMember(ch.server_id, user.id);
      if (member.role !== 'owner' && member.role !== 'admin') throw new ApiError(403, 'Sem permissão.');
      db.prepare('DELETE FROM channels WHERE id = ?').run(ch.id);
      notifyUsers(memberIdsOfServer(ch.server_id), { t: 'server-updated', serverId: ch.server_id });
      jsonReply(res, 200, { ok: true });
      return true;
    }

    // ---- Mensagens de canal de texto ----
    if ((m = /^\/api\/channels\/([a-f0-9-]{36})\/messages$/.exec(pathname)) && req.method === 'GET') {
      const user = auth.requireAuth(req);
      const ch = qChannelById.get(m[1]);
      if (!ch) throw new ApiError(404, 'Canal não encontrado.');
      requireMember(ch.server_id, user.id);
      const before = Number(url.searchParams.get('before') || 0);
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 50)));
      const rows = before > 0
        ? db
            .prepare(
              `SELECT m.*, u.username AS author_username, u.name AS author_name, u.avatar AS author_avatar
               FROM messages m JOIN users u ON u.id = m.author_id
               WHERE m.channel_id = ? AND m.created_at < ?
               ORDER BY m.created_at DESC LIMIT ?`,
            )
            .all(ch.id, before, limit)
        : db
            .prepare(
              `SELECT m.*, u.username AS author_username, u.name AS author_name, u.avatar AS author_avatar
               FROM messages m JOIN users u ON u.id = m.author_id
               WHERE m.channel_id = ?
               ORDER BY m.created_at DESC LIMIT ?`,
            )
            .all(ch.id, limit);
      jsonReply(res, 200, {
        messages: rows.reverse().map((r) => serializeMessage(r)),
        hasMore: rows.length === limit,
      });
      return true;
    }

    if ((m = /^\/api\/channels\/([a-f0-9-]{36})\/messages$/.exec(pathname)) && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const ch = qChannelById.get(m[1]);
      if (!ch || ch.type !== 'text') throw new ApiError(404, 'Canal de texto não encontrado.');
      requireMember(ch.server_id, user.id);

      const body = await readJson(req, 5 * 1024 * 1024);
      const text = cleanText(body.text, MAX_MESSAGE_TEXT);
      const image = body.image != null ? sanitizeMessageImage(body.image) : null;
      if (body.image != null && !image) throw new ApiError(400, 'Imagem inválida ou grande demais.');

      let file = null;
      if (body.fileId) {
        file = claimUserFile ? claimUserFile(String(body.fileId), user.id) : null;
        if (!file) throw new ApiError(400, 'Esse arquivo não está mais disponível.');
      }
      if (!text && !image && !file) throw new ApiError(400, 'Escreva uma mensagem ou anexe algo.');

      const id = crypto.randomUUID();
      const now = Date.now();
      db.prepare(
        'INSERT INTO messages (id, channel_id, author_id, text, image, file_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(id, ch.id, user.id, text, image, file ? JSON.stringify(file) : null, now);

      const msg = {
        id,
        channelId: ch.id,
        serverId: ch.server_id,
        authorId: user.id,
        author: { id: user.id, username: user.username, name: user.name, avatar: user.avatar || null },
        text,
        image,
        file,
        createdAt: now,
        editedAt: null,
      };
      notifyUsers(memberIdsOfServer(ch.server_id), { t: 'channel-message', serverId: ch.server_id, channelId: ch.id, message: msg });
      jsonReply(res, 201, { message: msg });
      return true;
    }

    if ((m = /^\/api\/messages\/([a-f0-9-]{36})$/.exec(pathname)) && req.method === 'DELETE') {
      const user = auth.requireAuth(req);
      const row = db
        .prepare('SELECT m.*, c.server_id FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.id = ?')
        .get(m[1]);
      if (!row) throw new ApiError(404, 'Mensagem não encontrada.');
      const member = requireMember(row.server_id, user.id);
      if (row.author_id !== user.id && member.role !== 'owner' && member.role !== 'admin') {
        throw new ApiError(403, 'Sem permissão para apagar esta mensagem.');
      }
      db.prepare('DELETE FROM messages WHERE id = ?').run(row.id);
      notifyUsers(memberIdsOfServer(row.server_id), {
        t: 'channel-message-deleted',
        serverId: row.server_id,
        channelId: row.channel_id,
        messageId: row.id,
      });
      jsonReply(res, 200, { ok: true });
      return true;
    }

    // ---- Busca de usuários ----
    if (pathname === '/api/users/search' && req.method === 'GET') {
      const user = auth.requireAuth(req);
      const q = cleanText(url.searchParams.get('q'), 40).replace(/^@+/, '').toLowerCase();
      if (q.length < 2) {
        jsonReply(res, 200, { users: [] });
        return true;
      }
      const like = `%${q}%`;
      const rows = db
        .prepare(
          `SELECT id, username, name, avatar, bio
           FROM users
           WHERE id != ? AND (LOWER(username) LIKE ? OR LOWER(name) LIKE ?)
           ORDER BY CASE WHEN LOWER(username) = ? THEN 0 WHEN LOWER(username) LIKE ? THEN 1 ELSE 2 END, name COLLATE NOCASE ASC
           LIMIT 20`,
        )
        .all(user.id, like, like, q, `${q}%`);
      jsonReply(res, 200, {
        users: rows.map((r) => ({ ...publicUser(r), online: isUserOnline(r.id) })),
      });
      return true;
    }

    // ---- Perfil completo (card estilo Discord) ----
    if ((m = /^\/api\/users\/([a-f0-9-]{36})$/.exec(pathname)) && req.method === 'GET') {
      const viewer = auth.requireAuth(req);
      const target = qUserById.get(m[1]);
      if (!target) throw new ApiError(404, 'Usuário não encontrado.');

      let friendship = null;
      if (target.id !== viewer.id) {
        const f = db
          .prepare(
            'SELECT * FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)',
          )
          .get(viewer.id, target.id, target.id, viewer.id);
        if (f) {
          friendship = {
            id: f.id,
            status: f.status,
            direction: f.status === 'accepted' ? 'accepted' : f.requester_id === viewer.id ? 'outgoing' : 'incoming',
          };
        }
      }

      const mutualServers =
        target.id === viewer.id
          ? []
          : db
              .prepare(
                `SELECT s.id, s.name, s.icon
                 FROM server_members m1
                 JOIN server_members m2 ON m2.server_id = m1.server_id
                 JOIN servers s ON s.id = m1.server_id
                 WHERE m1.user_id = ? AND m2.user_id = ?
                 ORDER BY s.name COLLATE NOCASE ASC`,
              )
              .all(viewer.id, target.id)
              .map((s) => ({ id: s.id, name: s.name, icon: s.icon || null }));

      jsonReply(res, 200, {
        user: { ...publicUser(target, { includeBanner: true }), online: isUserOnline(target.id) },
        friendship,
        mutualServers,
      });
      return true;
    }

    // ---- Amigos ----
    if (pathname === '/api/friends' && req.method === 'GET') {
      const user = auth.requireAuth(req);
      jsonReply(res, 200, listFriends(user.id));
      return true;
    }

    if (pathname === '/api/friends/request' && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const body = await readJson(req, 8192);
      let target = null;
      if (body.userId) target = qUserById.get(String(body.userId));
      else if (body.username) target = qUserByUsername.get(String(body.username).trim().toLowerCase().replace(/^@+/, ''));
      if (!target) throw new ApiError(404, 'Usuário não encontrado.');
      if (target.id === user.id) throw new ApiError(400, 'Você não pode adicionar a si mesmo.');

      const existing = db
        .prepare(
          'SELECT * FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)',
        )
        .get(user.id, target.id, target.id, user.id);

      const now = Date.now();
      if (existing) {
        if (existing.status === 'accepted') throw new ApiError(409, 'Vocês já são amigos.');
        // Se o outro já mandou pedido pra mim, aceita direto!
        if (existing.requester_id === target.id) {
          db.prepare('UPDATE friendships SET status = ?, updated_at = ? WHERE id = ?').run('accepted', now, existing.id);
          notifyUsers([user.id, target.id], { t: 'friends-updated' });
          jsonReply(res, 200, { status: 'accepted', id: existing.id });
          return true;
        }
        throw new ApiError(409, 'Pedido de amizade já enviado.');
      }

      const id = crypto.randomUUID();
      db.prepare('INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        user.id,
        target.id,
        'pending',
        now,
        now,
      );
      notifyUsers([user.id, target.id], { t: 'friends-updated' });
      jsonReply(res, 201, { status: 'pending', id });
      return true;
    }

    if ((m = /^\/api\/friends\/([a-f0-9-]{36})\/accept$/.exec(pathname)) && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const f = db.prepare('SELECT * FROM friendships WHERE id = ?').get(m[1]);
      if (!f || f.addressee_id !== user.id || f.status !== 'pending') {
        throw new ApiError(404, 'Pedido de amizade não encontrado.');
      }
      db.prepare('UPDATE friendships SET status = ?, updated_at = ? WHERE id = ?').run('accepted', Date.now(), f.id);
      notifyUsers([f.requester_id, f.addressee_id], { t: 'friends-updated' });
      jsonReply(res, 200, { ok: true });
      return true;
    }

    if ((m = /^\/api\/friends\/([a-f0-9-]{36})$/.exec(pathname)) && req.method === 'DELETE') {
      const user = auth.requireAuth(req);
      const f = db.prepare('SELECT * FROM friendships WHERE id = ?').get(m[1]);
      if (!f || (f.requester_id !== user.id && f.addressee_id !== user.id)) {
        throw new ApiError(404, 'Amizade não encontrada.');
      }
      db.prepare('DELETE FROM friendships WHERE id = ?').run(f.id);
      notifyUsers([f.requester_id, f.addressee_id], { t: 'friends-updated' });
      jsonReply(res, 200, { ok: true });
      return true;
    }

    // ---- DMs ----
    if (pathname === '/api/dms' && req.method === 'GET') {
      const user = auth.requireAuth(req);
      jsonReply(res, 200, { threads: listDms(user.id) });
      return true;
    }

    if (pathname === '/api/dms' && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const body = await readJson(req, 8192);
      let otherId = body.userId ? String(body.userId) : null;
      if (!otherId && body.username) {
        const u = qUserByUsername.get(String(body.username).trim().toLowerCase().replace(/^@+/, ''));
        if (!u) throw new ApiError(404, 'Usuário não encontrado.');
        otherId = u.id;
      }
      if (!otherId) throw new ApiError(400, 'Informe o usuário.');
      const { thread } = getOrCreateDmThread(user.id, otherId);
      jsonReply(res, 200, { thread: serializeDmThread(thread, user.id) });
      return true;
    }

    if ((m = /^\/api\/dms\/([a-f0-9-]{36})\/messages$/.exec(pathname)) && req.method === 'GET') {
      const user = auth.requireAuth(req);
      const thread = db.prepare('SELECT * FROM dm_threads WHERE id = ?').get(m[1]);
      if (!thread || (thread.user_a !== user.id && thread.user_b !== user.id)) {
        throw new ApiError(404, 'Conversa não encontrada.');
      }
      const before = Number(url.searchParams.get('before') || 0);
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 50)));
      const rows = before > 0
        ? db
            .prepare(
              `SELECT m.*, u.username AS author_username, u.name AS author_name, u.avatar AS author_avatar
               FROM dm_messages m JOIN users u ON u.id = m.author_id
               WHERE m.thread_id = ? AND m.created_at < ?
               ORDER BY m.created_at DESC LIMIT ?`,
            )
            .all(thread.id, before, limit)
        : db
            .prepare(
              `SELECT m.*, u.username AS author_username, u.name AS author_name, u.avatar AS author_avatar
               FROM dm_messages m JOIN users u ON u.id = m.author_id
               WHERE m.thread_id = ?
               ORDER BY m.created_at DESC LIMIT ?`,
            )
            .all(thread.id, limit);
      jsonReply(res, 200, {
        messages: rows.reverse().map((r) => serializeMessage(r)),
        hasMore: rows.length === limit,
      });
      return true;
    }

    if ((m = /^\/api\/dms\/([a-f0-9-]{36})\/messages$/.exec(pathname)) && req.method === 'POST') {
      const user = auth.requireAuth(req);
      const thread = db.prepare('SELECT * FROM dm_threads WHERE id = ?').get(m[1]);
      if (!thread || (thread.user_a !== user.id && thread.user_b !== user.id)) {
        throw new ApiError(404, 'Conversa não encontrada.');
      }
      const body = await readJson(req, 5 * 1024 * 1024);
      const text = cleanText(body.text, MAX_MESSAGE_TEXT);
      const image = body.image != null ? sanitizeMessageImage(body.image) : null;
      if (body.image != null && !image) throw new ApiError(400, 'Imagem inválida ou grande demais.');

      let file = null;
      if (body.fileId) {
        file = claimUserFile ? claimUserFile(String(body.fileId), user.id) : null;
        if (!file) throw new ApiError(400, 'Esse arquivo não está mais disponível.');
      }
      if (!text && !image && !file) throw new ApiError(400, 'Escreva uma mensagem ou anexe algo.');

      const id = crypto.randomUUID();
      const now = Date.now();
      db.prepare(
        'INSERT INTO dm_messages (id, thread_id, author_id, text, image, file_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(id, thread.id, user.id, text, image, file ? JSON.stringify(file) : null, now);
      db.prepare('UPDATE dm_threads SET last_message_at = ? WHERE id = ?').run(now, thread.id);

      const msg = {
        id,
        threadId: thread.id,
        authorId: user.id,
        author: { id: user.id, username: user.username, name: user.name, avatar: user.avatar || null },
        text,
        image,
        file,
        createdAt: now,
        editedAt: null,
      };
      notifyUsers([thread.user_a, thread.user_b], {
        t: 'dm-message',
        threadId: thread.id,
        message: msg,
      });
      jsonReply(res, 201, { message: msg });
      return true;
    }

    if ((m = /^\/api\/dm-messages\/([a-f0-9-]{36})$/.exec(pathname)) && req.method === 'DELETE') {
      const user = auth.requireAuth(req);
      const row = db
        .prepare('SELECT m.*, t.user_a, t.user_b FROM dm_messages m JOIN dm_threads t ON t.id = m.thread_id WHERE m.id = ?')
        .get(m[1]);
      if (!row || (row.user_a !== user.id && row.user_b !== user.id)) {
        throw new ApiError(404, 'Mensagem não encontrada.');
      }
      if (row.author_id !== user.id) throw new ApiError(403, 'Você só pode apagar suas próprias mensagens.');
      db.prepare('DELETE FROM dm_messages WHERE id = ?').run(row.id);
      notifyUsers([row.user_a, row.user_b], {
        t: 'dm-message-deleted',
        threadId: row.thread_id,
        messageId: row.id,
      });
      jsonReply(res, 200, { ok: true });
      return true;
    }

    return false;
  }

  return {
    handle,
    isMember,
    memberIdsOfServer,
    relatedUserIds,
    getChannelByVoiceRoom,
    canAccessDmRoom,
  };
}
