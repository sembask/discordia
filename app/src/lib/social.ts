// Estado social em tempo real: servidores, canais de texto/voz, DMs, amigos e presença.

import { apiFetch, getToken, wsOrigin } from './api';
import { audio } from './audio';
import { call, type ChatFile } from './call';
import { settings } from './settings';
import { createStore } from './store';

export interface PublicUser {
  id: string;
  username: string;
  name: string;
  avatar: string | null;
  banner?: string | null;
  bannerColor?: string;
  bio?: string;
  createdAt?: number;
  online?: boolean;
}

export interface UserProfileDetails {
  user: PublicUser;
  friendship: { id: string; status: 'pending' | 'accepted'; direction: 'accepted' | 'incoming' | 'outgoing' } | null;
  mutualServers: { id: string; name: string; icon: string | null }[];
}

export interface ProfileCardTarget {
  userId: string;
  hint?: PublicUser;
  role?: 'owner' | 'admin' | 'member' | null;
}

export interface VoicePeerSummary {
  id: string;
  userId: string | null;
  name: string;
  avatar: string | null;
  muted: boolean;
  deafened: boolean;
  screen: boolean;
}

export interface ServerChannel {
  id: string;
  serverId: string;
  name: string;
  type: 'text' | 'voice';
  position: number;
  roomId: string | null;
  voicePeers: VoicePeerSummary[];
}

export interface ServerSummary {
  id: string;
  name: string;
  icon: string | null;
  ownerId: string;
  inviteCode: string;
  role: 'owner' | 'admin' | 'member';
  memberCount: number;
  channels: ServerChannel[];
  createdAt: number;
}

export interface ServerMember extends PublicUser {
  role: 'owner' | 'admin' | 'member';
  joinedAt: number;
  online: boolean;
}

export interface PersistentMessage {
  id: string;
  channelId?: string;
  threadId?: string;
  authorId: string;
  author: PublicUser;
  text: string;
  image: string | null;
  file: ChatFile | null;
  createdAt: number;
  editedAt: number | null;
}

export interface DmThread {
  id: string;
  roomId: string;
  lastMessageAt: number;
  lastMessage: { text: string; authorId: string; createdAt: number } | null;
  user: PublicUser;
}

export interface FriendEntry {
  id: string;
  status: 'pending' | 'accepted';
  createdAt: number;
  user: PublicUser;
}

export interface IncomingDmCall {
  threadId: string;
  roomId: string;
  from: PublicUser;
}

export type WorkspaceView =
  | { kind: 'friends' }
  | { kind: 'dm'; threadId: string }
  | { kind: 'channel'; serverId: string; channelId: string }
  | { kind: 'voice' }
  | { kind: 'quickroom' };

export interface SocialState {
  connected: boolean;
  loading: boolean;
  view: WorkspaceView;
  servers: ServerSummary[];
  membersByServer: Record<string, ServerMember[]>;
  dms: DmThread[];
  friends: FriendEntry[];
  incomingFriends: FriendEntry[];
  outgoingFriends: FriendEntry[];
  onlineUsers: Record<string, true>;
  channelMessages: Record<string, PersistentMessage[]>;
  channelHasMore: Record<string, boolean>;
  dmMessages: Record<string, PersistentMessage[]>;
  dmHasMore: Record<string, boolean>;
  unreadChannels: Record<string, number>;
  unreadDms: Record<string, number>;
  incomingCall: IncomingDmCall | null;
  profileCard: ProfileCardTarget | null;
}

function initialSocialState(): SocialState {
  return {
    connected: false,
    loading: false,
    view: { kind: 'friends' },
    servers: [],
    membersByServer: {},
    dms: [],
    friends: [],
    incomingFriends: [],
    outgoingFriends: [],
    onlineUsers: {},
    channelMessages: {},
    channelHasMore: {},
    dmMessages: {},
    dmHasMore: {},
    unreadChannels: {},
    unreadDms: {},
    incomingCall: null,
    profileCard: null,
  };
}

class SocialController {
  readonly store = createStore<SocialState>(initialSocialState());

  private ws: WebSocket | null = null;
  private retryTimer: number | null = null;
  private retry = 0;
  private activeUserId: string | null = null;
  private ringTimer: number | null = null;

  start(userId: string) {
    if (this.activeUserId === userId && this.ws) return;
    this.stop();
    this.activeUserId = userId;
    void this.refreshAll();
    this.connectWs();
  }

  stop() {
    this.activeUserId = null;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.ringTimer !== null) clearTimeout(this.ringTimer);
    this.ringTimer = null;
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.store.set(initialSocialState());
  }

  private connectWs() {
    const token = getToken();
    if (!token || !this.activeUserId) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsOrigin());
    } catch {
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      ws.send(JSON.stringify({ t: 'auth', token }));
    };
    ws.onmessage = (ev) => {
      try {
        this.onWsMessage(JSON.parse(String(ev.data)));
      } catch {
        // ignora
      }
    };
    ws.onclose = () => {
      this.ws = null;
      this.store.set({ connected: false });
      if (!this.activeUserId) return;
      const delay = Math.min(10_000, 1000 * 2 ** this.retry++);
      this.retryTimer = window.setTimeout(() => this.connectWs(), delay);
    };
  }

  private onWsMessage(msg: any) {
    switch (msg.t) {
      case 'auth-ok': {
        const online: Record<string, true> = {};
        for (const id of (msg.onlineUserIds ?? []) as string[]) online[id] = true;
        if (this.activeUserId) online[this.activeUserId] = true;
        this.store.set({ connected: true, onlineUsers: online });
        return;
      }
      case 'presence': {
        const uid = String(msg.userId);
        this.store.set((s) => {
          const onlineUsers = { ...s.onlineUsers };
          if (msg.online) onlineUsers[uid] = true;
          else delete onlineUsers[uid];
          const membersByServer: Record<string, ServerMember[]> = {};
          for (const [sid, list] of Object.entries(s.membersByServer)) {
            membersByServer[sid] = list.map((m) => (m.id === uid ? { ...m, online: !!msg.online } : m));
          }
          return {
            onlineUsers,
            membersByServer,
            dms: s.dms.map((d) => (d.user.id === uid ? { ...d, user: { ...d.user, online: !!msg.online } } : d)),
            friends: s.friends.map((f) => (f.user.id === uid ? { ...f, user: { ...f.user, online: !!msg.online } } : f)),
          };
        });
        return;
      }
      case 'voice-presence': {
        const { serverId, channelId, peers } = msg as { serverId: string; channelId: string; peers: VoicePeerSummary[] };
        this.store.set((s) => ({
          servers: s.servers.map((srv) =>
            srv.id !== serverId
              ? srv
              : {
                  ...srv,
                  channels: srv.channels.map((ch) => (ch.id === channelId ? { ...ch, voicePeers: peers } : ch)),
                },
          ),
        }));
        return;
      }
      case 'channel-message': {
        const m = msg.message as PersistentMessage;
        const channelId = String(msg.channelId);
        const s = this.store.get();
        const viewing = s.view.kind === 'channel' && s.view.channelId === channelId;
        const mine = m.authorId === this.activeUserId;
        this.store.set((cur) => {
          const existing = cur.channelMessages[channelId];
          const nextMsgs = existing
            ? existing.some((x) => x.id === m.id)
              ? existing
              : [...existing, m]
            : undefined;
          const unreadChannels = { ...cur.unreadChannels };
          if (!viewing && !mine) unreadChannels[channelId] = (unreadChannels[channelId] ?? 0) + 1;
          return {
            ...(nextMsgs ? { channelMessages: { ...cur.channelMessages, [channelId]: nextMsgs } } : {}),
            unreadChannels,
          };
        });
        if (!mine && !viewing && settings.get().sounds) audio.chime('message');
        return;
      }
      case 'channel-message-deleted': {
        const { channelId, messageId } = msg as { channelId: string; messageId: string };
        this.store.set((cur) => {
          const list = cur.channelMessages[channelId];
          if (!list) return {};
          return { channelMessages: { ...cur.channelMessages, [channelId]: list.filter((m) => m.id !== messageId) } };
        });
        return;
      }
      case 'dm-message': {
        const m = msg.message as PersistentMessage;
        const threadId = String(msg.threadId);
        const s = this.store.get();
        const viewing = s.view.kind === 'dm' && s.view.threadId === threadId;
        const mine = m.authorId === this.activeUserId;
        const hasThread = s.dms.some((d) => d.id === threadId);
        this.store.set((cur) => {
          const existing = cur.dmMessages[threadId];
          const nextMsgs = existing
            ? existing.some((x) => x.id === m.id)
              ? existing
              : [...existing, m]
            : undefined;
          const unreadDms = { ...cur.unreadDms };
          if (!viewing && !mine) unreadDms[threadId] = (unreadDms[threadId] ?? 0) + 1;
          const dms = cur.dms
            .map((d) =>
              d.id === threadId
                ? {
                    ...d,
                    lastMessageAt: m.createdAt,
                    lastMessage: {
                      text: m.text || (m.image ? '📷 Imagem' : m.file ? '📎 Arquivo' : ''),
                      authorId: m.authorId,
                      createdAt: m.createdAt,
                    },
                  }
                : d,
            )
            .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
          return {
            ...(nextMsgs ? { dmMessages: { ...cur.dmMessages, [threadId]: nextMsgs } } : {}),
            unreadDms,
            dms,
          };
        });
        if (!hasThread) void this.refreshDms();
        if (!mine && !viewing && settings.get().sounds) audio.chime('message');
        return;
      }
      case 'dm-message-deleted': {
        const { threadId, messageId } = msg as { threadId: string; messageId: string };
        this.store.set((cur) => {
          const list = cur.dmMessages[threadId];
          if (!list) return {};
          return { dmMessages: { ...cur.dmMessages, [threadId]: list.filter((m) => m.id !== messageId) } };
        });
        return;
      }
      case 'server-updated': {
        void this.refreshServers();
        const sid = String(msg.serverId);
        if (this.store.get().membersByServer[sid]) void this.loadServerMembers(sid);
        return;
      }
      case 'server-deleted': {
        const sid = String(msg.serverId);
        this.store.set((cur) => ({
          servers: cur.servers.filter((s) => s.id !== sid),
          view: cur.view.kind === 'channel' && cur.view.serverId === sid ? { kind: 'friends' } : cur.view,
        }));
        return;
      }
      case 'friends-updated':
        void this.refreshFriends();
        return;
      case 'user-updated': {
        const u = msg.user as PublicUser;
        this.store.set((cur) => {
          const membersByServer: Record<string, ServerMember[]> = {};
          for (const [sid, list] of Object.entries(cur.membersByServer)) {
            membersByServer[sid] = list.map((m) => (m.id === u.id ? { ...m, ...u } : m));
          }
          return {
            membersByServer,
            dms: cur.dms.map((d) => (d.user.id === u.id ? { ...d, user: { ...d.user, ...u } } : d)),
            friends: cur.friends.map((f) => (f.user.id === u.id ? { ...f, user: { ...f.user, ...u } } : f)),
          };
        });
        return;
      }
      case 'dm-call-ring': {
        const incoming: IncomingDmCall = { threadId: msg.threadId, roomId: msg.roomId, from: msg.from };
        if (this.ringTimer !== null) clearTimeout(this.ringTimer);
        this.store.set({ incomingCall: incoming });
        if (settings.get().sounds) audio.chime('join');
        this.ringTimer = window.setTimeout(() => {
          this.store.set({ incomingCall: null });
          this.ringTimer = null;
        }, 30_000);
        return;
      }
      case 'file-expired': {
        const fid = String(msg.id);
        this.store.set((cur) => {
          const mark = (list: PersistentMessage[]) =>
            list.map((m) => (m.file?.id === fid ? { ...m, file: { ...m.file, expired: true } } : m));
          const channelMessages: Record<string, PersistentMessage[]> = {};
          for (const [k, v] of Object.entries(cur.channelMessages)) channelMessages[k] = mark(v);
          const dmMessages: Record<string, PersistentMessage[]> = {};
          for (const [k, v] of Object.entries(cur.dmMessages)) dmMessages[k] = mark(v);
          return { channelMessages, dmMessages };
        });
        return;
      }
    }
  }

  dismissIncomingCall() {
    if (this.ringTimer !== null) clearTimeout(this.ringTimer);
    this.ringTimer = null;
    this.store.set({ incomingCall: null });
  }

  async refreshAll() {
    this.store.set({ loading: true });
    await Promise.all([this.refreshServers(), this.refreshDms(), this.refreshFriends()]);
    this.store.set({ loading: false });
  }

  async refreshServers() {
    try {
      const res = await apiFetch<{ servers: ServerSummary[] }>('/api/servers');
      this.store.set({ servers: res.servers });
    } catch {
      // ignora
    }
  }

  async refreshDms() {
    try {
      const res = await apiFetch<{ threads: DmThread[] }>('/api/dms');
      this.store.set({ dms: res.threads });
    } catch {
      // ignora
    }
  }

  async refreshFriends() {
    try {
      const res = await apiFetch<{ friends: FriendEntry[]; incoming: FriendEntry[]; outgoing: FriendEntry[] }>('/api/friends');
      this.store.set({ friends: res.friends, incomingFriends: res.incoming, outgoingFriends: res.outgoing });
    } catch {
      // ignora
    }
  }

  async loadServerMembers(serverId: string) {
    try {
      const res = await apiFetch<{ members: ServerMember[] }>(`/api/servers/${serverId}/members`);
      this.store.set((s) => ({ membersByServer: { ...s.membersByServer, [serverId]: res.members } }));
    } catch {
      // ignora
    }
  }

  // ---- Navegação ----

  openFriends() {
    this.store.set({ view: { kind: 'friends' } });
    void this.refreshFriends();
  }

  openQuickRoom() {
    this.store.set({ view: { kind: 'quickroom' } });
  }

  openVoiceView() {
    this.store.set({ view: { kind: 'voice' } });
  }

  selectServer(serverId: string) {
    const srv = this.store.get().servers.find((s) => s.id === serverId);
    if (!srv) return;
    const textCh = srv.channels.find((c) => c.type === 'text') ?? srv.channels[0];
    if (textCh && textCh.type === 'text') {
      void this.openChannel(serverId, textCh.id);
    } else if (textCh) {
      void this.joinVoiceChannel(srv, textCh);
    }
    void this.loadServerMembers(serverId);
  }

  async openChannel(serverId: string, channelId: string) {
    this.store.set((s) => {
      const unreadChannels = { ...s.unreadChannels };
      delete unreadChannels[channelId];
      return { view: { kind: 'channel', serverId, channelId }, unreadChannels };
    });
    if (!this.store.get().membersByServer[serverId]) void this.loadServerMembers(serverId);
    if (!this.store.get().channelMessages[channelId]) {
      await this.loadChannelMessages(channelId);
    }
  }

  async loadChannelMessages(channelId: string, before?: number) {
    const qs = before ? `?before=${before}&limit=50` : '?limit=50';
    const res = await apiFetch<{ messages: PersistentMessage[]; hasMore: boolean }>(`/api/channels/${channelId}/messages${qs}`);
    this.store.set((s) => {
      const prev = s.channelMessages[channelId] ?? [];
      const merged = before ? [...res.messages, ...prev] : res.messages;
      return {
        channelMessages: { ...s.channelMessages, [channelId]: merged },
        channelHasMore: { ...s.channelHasMore, [channelId]: res.hasMore },
      };
    });
  }

  async sendChannelMessage(channelId: string, payload: { text?: string; image?: string | null; fileId?: string | null }) {
    const res = await apiFetch<{ message: PersistentMessage }>(`/api/channels/${channelId}/messages`, {
      method: 'POST',
      body: payload,
    });
    this.store.set((s) => {
      const prev = s.channelMessages[channelId] ?? [];
      if (prev.some((m) => m.id === res.message.id)) return {};
      return { channelMessages: { ...s.channelMessages, [channelId]: [...prev, res.message] } };
    });
    return res.message;
  }

  async deleteChannelMessage(messageId: string) {
    await apiFetch(`/api/messages/${messageId}`, { method: 'DELETE' });
  }

  async openDmByThread(threadId: string) {
    this.store.set((s) => {
      const unreadDms = { ...s.unreadDms };
      delete unreadDms[threadId];
      return { view: { kind: 'dm', threadId }, unreadDms };
    });
    if (!this.store.get().dmMessages[threadId]) {
      await this.loadDmMessages(threadId);
    }
  }

  async openDmWithUser(target: { userId?: string; username?: string }) {
    const res = await apiFetch<{ thread: DmThread }>('/api/dms', { method: 'POST', body: target });
    this.store.set((s) => {
      const exists = s.dms.some((d) => d.id === res.thread.id);
      return exists ? {} : { dms: [res.thread, ...s.dms] };
    });
    await this.openDmByThread(res.thread.id);
    return res.thread;
  }

  async loadDmMessages(threadId: string, before?: number) {
    const qs = before ? `?before=${before}&limit=50` : '?limit=50';
    const res = await apiFetch<{ messages: PersistentMessage[]; hasMore: boolean }>(`/api/dms/${threadId}/messages${qs}`);
    this.store.set((s) => {
      const prev = s.dmMessages[threadId] ?? [];
      const merged = before ? [...res.messages, ...prev] : res.messages;
      return {
        dmMessages: { ...s.dmMessages, [threadId]: merged },
        dmHasMore: { ...s.dmHasMore, [threadId]: res.hasMore },
      };
    });
  }

  async sendDmMessage(threadId: string, payload: { text?: string; image?: string | null; fileId?: string | null }) {
    const res = await apiFetch<{ message: PersistentMessage }>(`/api/dms/${threadId}/messages`, {
      method: 'POST',
      body: payload,
    });
    this.store.set((s) => {
      const prev = s.dmMessages[threadId] ?? [];
      if (prev.some((m) => m.id === res.message.id)) return {};
      return { dmMessages: { ...s.dmMessages, [threadId]: [...prev, res.message] } };
    });
    return res.message;
  }

  async deleteDmMessage(messageId: string) {
    await apiFetch(`/api/dm-messages/${messageId}`, { method: 'DELETE' });
  }

  // ---- Servidores e canais CRUD ----

  async createServer(name: string, icon?: string | null) {
    const res = await apiFetch<{ server: ServerSummary }>('/api/servers', { method: 'POST', body: { name, icon: icon ?? null } });
    this.store.set((s) => ({ servers: [...s.servers, res.server] }));
    this.selectServer(res.server.id);
    return res.server;
  }

  async updateServer(serverId: string, patch: { name?: string; icon?: string | null }) {
    const res = await apiFetch<{ server: ServerSummary }>(`/api/servers/${serverId}`, { method: 'PATCH', body: patch });
    this.store.set((s) => ({ servers: s.servers.map((x) => (x.id === serverId ? res.server : x)) }));
    return res.server;
  }

  async deleteServer(serverId: string) {
    await apiFetch(`/api/servers/${serverId}`, { method: 'DELETE' });
    this.store.set((s) => ({
      servers: s.servers.filter((x) => x.id !== serverId),
      view: s.view.kind === 'channel' && s.view.serverId === serverId ? { kind: 'friends' } : s.view,
    }));
  }

  async leaveServer(serverId: string) {
    await apiFetch(`/api/servers/${serverId}/leave`, { method: 'POST' });
    this.store.set((s) => ({
      servers: s.servers.filter((x) => x.id !== serverId),
      view: s.view.kind === 'channel' && s.view.serverId === serverId ? { kind: 'friends' } : s.view,
    }));
  }

  async regenerateInvite(serverId: string) {
    const res = await apiFetch<{ inviteCode: string }>(`/api/servers/${serverId}/invite/regenerate`, { method: 'POST' });
    this.store.set((s) => ({
      servers: s.servers.map((x) => (x.id === serverId ? { ...x, inviteCode: res.inviteCode } : x)),
    }));
    return res.inviteCode;
  }

  async previewInvite(code: string) {
    const clean = code.trim().replace(/^.*convite=/i, '').replace(/[^a-z0-9_-]/gi, '');
    const res = await apiFetch<{ invite: { code: string; serverId: string; name: string; icon: string | null; memberCount: number } }>(
      `/api/invites/${encodeURIComponent(clean)}`,
      { token: null },
    );
    return res.invite;
  }

  async joinServerByInvite(code: string) {
    const clean = code.trim().replace(/^.*convite=/i, '').replace(/[^a-z0-9_-]/gi, '');
    const res = await apiFetch<{ server: ServerSummary }>(`/api/invites/${encodeURIComponent(clean)}/join`, { method: 'POST' });
    await this.refreshServers();
    this.selectServer(res.server.id);
    return res.server;
  }

  async createChannel(serverId: string, name: string, type: 'text' | 'voice') {
    const res = await apiFetch<{ channel: ServerChannel }>(`/api/servers/${serverId}/channels`, {
      method: 'POST',
      body: { name, type },
    });
    await this.refreshServers();
    if (type === 'text') await this.openChannel(serverId, res.channel.id);
    return res.channel;
  }

  async deleteChannel(channelId: string) {
    await apiFetch(`/api/channels/${channelId}`, { method: 'DELETE' });
    await this.refreshServers();
  }

  // ---- Amigos e busca ----

  async searchUsers(q: string) {
    const res = await apiFetch<{ users: PublicUser[] }>(`/api/users/search?q=${encodeURIComponent(q)}`);
    return res.users;
  }

  async sendFriendRequest(target: { userId?: string; username?: string }) {
    const res = await apiFetch<{ status: string; id: string }>('/api/friends/request', { method: 'POST', body: target });
    await this.refreshFriends();
    return res;
  }

  async acceptFriend(id: string) {
    await apiFetch(`/api/friends/${id}/accept`, { method: 'POST' });
    await this.refreshFriends();
  }

  async removeFriend(id: string) {
    await apiFetch(`/api/friends/${id}`, { method: 'DELETE' });
    await this.refreshFriends();
  }

  // ---- Card de perfil ----

  openProfileCard(userId: string, hint?: PublicUser, role?: 'owner' | 'admin' | 'member' | null) {
    this.store.set({ profileCard: { userId, hint, role: role ?? null } });
  }

  closeProfileCard() {
    this.store.set({ profileCard: null });
  }

  async fetchUserProfile(userId: string): Promise<UserProfileDetails> {
    return apiFetch<UserProfileDetails>(`/api/users/${encodeURIComponent(userId)}`);
  }

  // ---- Voz integrada (canais de voz de servidor e chamadas de DM) ----

  async joinVoiceChannel(server: ServerSummary, channel: ServerChannel) {
    if (!channel.roomId) return;
    const token = getToken();
    const name = settings.get().name || 'Você';
    this.store.set({ view: { kind: 'voice' } });
    if (call.store.get().room === channel.roomId && call.store.get().status !== 'idle') return;
    await call.join(wsOrigin(), channel.roomId, name, { token, label: `${server.name} · ${channel.name}` });
  }

  async joinDmCall(thread: DmThread) {
    const token = getToken();
    const name = settings.get().name || 'Você';
    this.dismissIncomingCall();
    this.store.set({ view: { kind: 'voice' } });
    if (call.store.get().room === thread.roomId && call.store.get().status !== 'idle') return;
    await call.join(wsOrigin(), thread.roomId, name, { token, label: `Chamada com ${thread.user.name}` });
  }

  async acceptIncomingCall() {
    const inc = this.store.get().incomingCall;
    if (!inc) return;
    const token = getToken();
    const name = settings.get().name || 'Você';
    this.dismissIncomingCall();
    this.store.set({ view: { kind: 'voice' } });
    await call.join(wsOrigin(), inc.roomId, name, { token, label: `Chamada com ${inc.from.name}` });
  }
}

export const social = new SocialController();
