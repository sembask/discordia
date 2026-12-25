import { useEffect, useState } from 'react';
import {
  Crown,
  Hash,
  HeadphoneOff,
  Headphones,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneOff,
  Plus,
  Settings2,
  Signal,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { auth } from '../lib/auth';
import { call } from '../lib/call';
import { hotkeys } from '../lib/hotkeys';
import { bot } from '../lib/bot';
import { music } from '../lib/music';
import { settings } from '../lib/settings';
import { social, type ServerMember, type ServerSummary } from '../lib/social';
import { useStore } from '../lib/store';
import { FriendsView } from './FriendsView';
import { Home } from './Home';
import { MusicPlayerHost } from './MusicPlayerHost';
import { PeerVolume } from './PeerVolume';
import { PersistentChat } from './PersistentChat';
import { RightPanel, type PanelTab } from './RightPanel';
import { ScreenPicker } from './ScreenPicker';
import {
  AccountModal,
  CreateChannelModal,
  CreateOrJoinServerModal,
  InviteModal,
  NewDmModal,
  ServerSettingsModal,
} from './ServerModals';
import { Stage } from './Stage';
import { VoicePopover } from './UserPopovers';
import { UserProfileCard } from './UserProfileCard';
import { Avatar, Button, IconButton, cx } from './ui';

const wide = () => window.matchMedia('(min-width: 1024px)').matches;

export function Workspace({ onSettings }: { onSettings: () => void }) {
  const user = useStore(auth.store, (s) => s.user);
  const pendingInvite = useStore(auth.store, (s) => s.pendingInvite);
  const view = useStore(social.store, (s) => s.view);
  const servers = useStore(social.store, (s) => s.servers);
  const membersByServer = useStore(social.store, (s) => s.membersByServer);
  const dms = useStore(social.store, (s) => s.dms);
  const incomingFriends = useStore(social.store, (s) => s.incomingFriends);
  const onlineUsers = useStore(social.store, (s) => s.onlineUsers);
  const unreadChannels = useStore(social.store, (s) => s.unreadChannels);
  const unreadDms = useStore(social.store, (s) => s.unreadDms);
  const incomingCall = useStore(social.store, (s) => s.incomingCall);
  const profileCard = useStore(social.store, (s) => s.profileCard);

  const callStatus = useStore(call.store, (s) => s.status);
  const callRoom = useStore(call.store, (s) => s.room);
  const callLabel = useStore(call.store, (s) => s.roomLabel);
  const callError = useStore(call.store, (s) => s.error);
  const muted = useStore(call.store, (s) => s.muted);
  const deafened = useStore(call.store, (s) => s.deafened);
  const callPeers = useStore(call.store, (s) => s.peers);
  const userVolumes = useStore(settings, (s) => s.userVolumes);
  const inCall = callStatus !== 'idle';

  const [navOpen, setNavOpen] = useState(false);
  const [showMembers, setShowMembers] = useState(() => wide());
  const [serverModal, setServerModal] = useState<{ open: boolean; code?: string }>({ open: false });
  const [inviteModal, setInviteModal] = useState<ServerSummary | null>(null);
  const [channelModal, setChannelModal] = useState<{ serverId: string; type: 'text' | 'voice' } | null>(null);
  const [serverSettings, setServerSettings] = useState<ServerSummary | null>(null);
  const [newDmOpen, setNewDmOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [voicePopover, setVoicePopover] = useState(false);
  const [volumeFor, setVolumeFor] = useState<string | null>(null);

  // Estado da view de chamada de voz (Stage + painel direito chat/música + picker de tela)
  const [panel, setPanel] = useState<PanelTab | null>(() => (wide() ? 'chat' : null));
  const [picker, setPicker] = useState(false);

  useEffect(() => {
    if (user?.id) social.start(user.id);
    return () => {
      social.stop();
    };
  }, [user?.id]);

  // Se chegou com ?convite=..., abre modal para aceitar o convite do servidor.
  useEffect(() => {
    if (pendingInvite) {
      setServerModal({ open: true, code: pendingInvite });
    }
  }, [pendingInvite]);

  // Atalhos globais de voz enquanto estiver em chamada.
  useEffect(() => {
    if (!inCall) return;
    const offs = [
      hotkeys.on('toggleMute', () => call.toggleMute()),
      hotkeys.on('toggleDeafen', () => call.toggleDeafen()),
      hotkeys.on('pushToTalk', (phase) => call.setPushToTalk(phase === 'down')),
      hotkeys.on('pushToMute', (phase) => call.setPushToMute(phase === 'down')),
      hotkeys.on('toggleScreen', () => {
        if (call.store.get().localScreen) call.stopScreen();
        else setPicker((open) => !open);
      }),
      hotkeys.on('toggleChat', () => setPanel((cur) => (cur === 'chat' ? null : 'chat'))),
      hotkeys.on('musicPlayPause', () => music.togglePlay()),
      hotkeys.on('musicSkip', () => music.op('skip')),
      hotkeys.on('botListen', () => bot.press()),
    ];
    return () => {
      for (const off of offs) off();
      call.setPushToTalk(false);
      call.setPushToMute(false);
    };
  }, [inCall]);

  // Se saiu da chamada enquanto estava na tela de voz, volta pra amigos ou último canal.
  useEffect(() => {
    if (!inCall && view.kind === 'voice') {
      social.openFriends();
    }
  }, [inCall, view.kind]);

  // Se entrou numa sala rápida estando na tela quickroom, vai automaticamente pra tela de voz!
  useEffect(() => {
    if (inCall && view.kind === 'quickroom') {
      social.openVoiceView();
    }
  }, [inCall, view.kind]);

  // Servidor selecionado (se estiver vendo canal ou voz de um servidor).
  const activeServerId =
    view.kind === 'channel'
      ? view.serverId
      : view.kind === 'voice' && callRoom?.startsWith('v-')
        ? (servers.find((s) => s.channels.some((c) => c.roomId === callRoom))?.id ?? null)
        : null;
  const activeServer = activeServerId ? (servers.find((s) => s.id === activeServerId) ?? null) : null;
  const activeChannel =
    view.kind === 'channel' && activeServer ? activeServer.channels.find((c) => c.id === view.channelId) : undefined;
  const activeDm = view.kind === 'dm' ? dms.find((d) => d.id === view.threadId) : undefined;
  const activeMembers = activeServer ? (membersByServer[activeServer.id] ?? []) : [];

  const totalDmUnread =
    Object.values(unreadDms).reduce((a, b) => a + b, 0) + incomingFriends.length;

  const unreadOfServer = (s: ServerSummary) =>
    s.channels.reduce((sum, ch) => sum + (unreadChannels[ch.id] ?? 0), 0);

  const hasVoiceInServer = (s: ServerSummary) => s.channels.some((c) => c.voicePeers.length > 0);

  const closeMobileNav = () => setNavOpen(false);
  const togglePanel = (tab: PanelTab) => setPanel((cur) => (cur === tab ? null : tab));

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {/* Navegação esquerda: rail de servidores + lista de canais/DMs. No celular abre como gaveta. */}
      <div className={navOpen ? 'absolute inset-0 z-30 flex lg:static lg:z-auto' : 'hidden lg:flex'}>
        {/* 1. Rail de servidores */}
        <nav className="flex w-[68px] shrink-0 flex-col items-center gap-2 border-r border-line bg-bg py-3">
          {/* DMs & Amigos */}
          <button
            onClick={() => {
              social.openFriends();
              closeMobileNav();
            }}
            title="Mensagens Diretas e Amigos"
            className={cx(
              'relative grid size-11 place-items-center rounded-2xl transition-all',
              !activeServer && view.kind !== 'quickroom'
                ? 'bg-accent text-accent-fg shadow-[0_8px_20px_-8px_var(--accent)]'
                : 'bg-panel text-muted hover:rounded-xl hover:bg-accent-soft hover:text-accent',
            )}
          >
            <MessageSquare size={20} />
            {totalDmUnread > 0 && (
              <span className="absolute -top-1 -right-1 grid min-w-5 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
                {totalDmUnread > 9 ? '9+' : totalDmUnread}
              </span>
            )}
          </button>

          <div className="h-px w-8 bg-line" />

          {/* Lista de servidores */}
          <div className="flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto px-1 py-0.5">
            {servers.map((s) => {
              const selected = activeServer?.id === s.id;
              const unread = unreadOfServer(s);
              const liveVoice = hasVoiceInServer(s);
              return (
                <button
                  key={s.id}
                  onClick={() => {
                    social.selectServer(s.id);
                    closeMobileNav();
                  }}
                  title={s.name}
                  className={cx(
                    'group relative grid size-11 shrink-0 place-items-center transition-all',
                    selected ? 'rounded-xl ring-2 ring-accent ring-offset-2 ring-offset-bg' : 'rounded-2xl hover:rounded-xl',
                  )}
                >
                  <Avatar name={s.name} src={s.icon} size={44} className={selected ? 'rounded-xl' : 'rounded-2xl group-hover:rounded-xl'} />
                  {unread > 0 && (
                    <span className="absolute -top-1 -right-1 grid min-w-5 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
                      {unread > 9 ? '9+' : unread}
                    </span>
                  )}
                  {liveVoice && !unread && (
                    <span className="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full border-2 border-bg bg-success text-white">
                      <Volume2 size={9} />
                    </span>
                  )}
                </button>
              );
            })}

            <button
              onClick={() => setServerModal({ open: true })}
              title="Criar ou entrar em servidor"
              className="grid size-11 shrink-0 place-items-center rounded-2xl border border-dashed border-line bg-panel text-muted transition hover:rounded-xl hover:border-accent hover:text-accent"
            >
              <Plus size={20} />
            </button>
          </div>

          {/* Sala rápida por código */}
          <button
            onClick={() => {
              social.openQuickRoom();
              closeMobileNav();
            }}
            title="Sala rápida por código (modo clássico)"
            className={cx(
              'grid size-10 shrink-0 place-items-center rounded-xl transition',
              view.kind === 'quickroom' ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
            )}
          >
            <Zap size={18} />
          </button>
        </nav>

        {/* 2. Coluna de canais ou DMs */}
        <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-panel">
          {activeServer ? (
            <>
              <div className="flex h-13 shrink-0 items-center justify-between gap-1 border-b border-line px-3.5">
                <span className="truncate text-sm font-bold">{activeServer.name}</span>
                <div className="flex items-center gap-0.5">
                  <IconButton label="Convidar pessoas" onClick={() => setInviteModal(activeServer)} className="size-8">
                    <UserPlus size={15} />
                  </IconButton>
                  <IconButton label="Configurações do servidor" onClick={() => setServerSettings(activeServer)} className="size-8">
                    <Settings2 size={15} />
                  </IconButton>
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-2.5">
                {/* Canais de texto */}
                <div>
                  <div className="mb-1 flex items-center justify-between px-2 text-[11px] font-semibold tracking-wide text-muted uppercase">
                    <span>Canais de texto</span>
                    {(activeServer.role === 'owner' || activeServer.role === 'admin') && (
                      <button
                        onClick={() => setChannelModal({ serverId: activeServer.id, type: 'text' })}
                        title="Criar canal de texto"
                        className="rounded p-0.5 hover:bg-hover hover:text-fg"
                      >
                        <Plus size={14} />
                      </button>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    {activeServer.channels
                      .filter((c) => c.type === 'text')
                      .map((ch) => {
                        const selected = view.kind === 'channel' && view.channelId === ch.id;
                        const unread = unreadChannels[ch.id] ?? 0;
                        const canAdmin = activeServer.role === 'owner' || activeServer.role === 'admin';
                        return (
                          <div
                            key={ch.id}
                            className={cx(
                              'group flex items-center gap-1 rounded-xl pr-1 transition',
                              selected ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
                            )}
                          >
                            <button
                              onClick={() => {
                                void social.openChannel(activeServer.id, ch.id);
                                closeMobileNav();
                              }}
                              className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-sm font-medium"
                            >
                              <Hash size={15} className="shrink-0 opacity-70" />
                              <span className={cx('truncate', unread > 0 && 'font-bold text-fg')}>{ch.name}</span>
                            </button>
                            {unread > 0 && (
                              <span className="rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {unread > 9 ? '9+' : unread}
                              </span>
                            )}
                            {canAdmin && activeServer.channels.filter((x) => x.type === 'text').length > 1 && (
                              <button
                                onClick={() => void social.deleteChannel(ch.id)}
                                title="Apagar canal"
                                className="hidden rounded-lg p-1 text-faint hover:text-danger group-hover:block"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>

                {/* Canais de voz */}
                <div>
                  <div className="mb-1 flex items-center justify-between px-2 text-[11px] font-semibold tracking-wide text-muted uppercase">
                    <span>Canais de voz</span>
                    {(activeServer.role === 'owner' || activeServer.role === 'admin') && (
                      <button
                        onClick={() => setChannelModal({ serverId: activeServer.id, type: 'voice' })}
                        title="Criar canal de voz"
                        className="rounded p-0.5 hover:bg-hover hover:text-fg"
                      >
                        <Plus size={14} />
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {activeServer.channels
                      .filter((c) => c.type === 'voice')
                      .map((ch) => {
                        const connectedHere = inCall && callRoom === ch.roomId;
                        const canAdmin = activeServer.role === 'owner' || activeServer.role === 'admin';
                        return (
                          <div key={ch.id}>
                            <div
                              className={cx(
                                'group flex items-center gap-1 rounded-xl pr-1 transition',
                                connectedHere
                                  ? 'bg-success/15 text-success'
                                  : 'text-muted hover:bg-hover hover:text-fg',
                              )}
                            >
                              <button
                                onClick={() => {
                                  void social.joinVoiceChannel(activeServer, ch);
                                  closeMobileNav();
                                }}
                                className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-sm font-medium"
                              >
                                <Volume2 size={15} className="shrink-0" />
                                <span className="truncate">{ch.name}</span>
                              </button>
                              {ch.voicePeers.length > 0 && (
                                <span className="px-1 text-[11px] text-faint">{ch.voicePeers.length}</span>
                              )}
                              {canAdmin && (
                                <button
                                  onClick={() => void social.deleteChannel(ch.id)}
                                  title="Apagar canal"
                                  className="hidden rounded-lg p-1 text-faint hover:text-danger group-hover:block"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                            {ch.voicePeers.length > 0 && (
                              <div className="mt-0.5 space-y-0.5 pl-6">
                                {ch.voicePeers.map((vp) => {
                                  // Só dá pra ajustar o volume de quem está na mesma chamada que eu (e não o meu).
                                  const adjustable = connectedHere && !!callPeers[vp.id];
                                  const volOpen = adjustable && volumeFor === vp.id;
                                  const vol = userVolumes[vp.name] ?? 1;
                                  return (
                                    <div key={vp.id}>
                                      <div className={cx('group/vp flex items-center rounded-lg transition', (vp.userId || adjustable) && 'hover:bg-hover', volOpen && 'bg-hover')}>
                                        <button
                                          type="button"
                                          disabled={!vp.userId}
                                          onClick={() => vp.userId && social.openProfileCard(vp.userId)}
                                          title={vp.userId ? `Ver perfil de ${vp.name}` : vp.name}
                                          className={cx(
                                            'flex min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left text-xs text-muted transition',
                                            vp.userId && 'hover:text-fg',
                                          )}
                                        >
                                          <Avatar name={vp.name} src={vp.avatar} size={20} />
                                          <span className="min-w-0 flex-1 truncate font-medium text-fg/85">{vp.name}</span>
                                          {vp.screen && <MonitorUp size={12} className="text-accent" />}
                                          {vp.deafened ? (
                                            <HeadphoneOff size={12} className="text-danger" />
                                          ) : vp.muted ? (
                                            <MicOff size={12} className="text-danger" />
                                          ) : null}
                                        </button>
                                        {adjustable && (
                                          <button
                                            type="button"
                                            onClick={() => setVolumeFor(volOpen ? null : vp.id)}
                                            title={`Volume de ${vp.name} (${Math.round(vol * 100)}%)`}
                                            className={cx(
                                              'mr-0.5 flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-semibold transition hover:text-accent',
                                              volOpen ? 'text-accent' : vol === 0 ? 'text-danger' : 'text-faint',
                                            )}
                                          >
                                            {vol !== 1 && <span className="tabular-nums">{Math.round(vol * 100)}%</span>}
                                            {vol === 0 ? <VolumeX size={13} /> : <Volume2 size={13} />}
                                          </button>
                                        )}
                                      </div>
                                      {volOpen && (
                                        <div className="animate-pop mt-0.5 mb-1 rounded-lg border border-line bg-panel-2 px-2.5 py-2">
                                          <PeerVolume peerId={vp.id} name={vp.name} />
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="flex h-13 shrink-0 items-center justify-between border-b border-line px-3.5">
                <span className="text-sm font-bold">Conversas</span>
                <IconButton label="Nova mensagem direta" onClick={() => setNewDmOpen(true)} className="size-8">
                  <Plus size={16} />
                </IconButton>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                <button
                  onClick={() => {
                    social.openFriends();
                    closeMobileNav();
                  }}
                  className={cx(
                    'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition',
                    view.kind === 'friends' ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
                  )}
                >
                  <Users size={17} />
                  <span className="flex-1 text-left">Amigos</span>
                  {incomingFriends.length > 0 && (
                    <span className="rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {incomingFriends.length}
                    </span>
                  )}
                </button>

                <div className="mt-4 mb-1.5 flex items-center justify-between px-2 text-[11px] font-semibold tracking-wide text-muted uppercase">
                  <span>Mensagens diretas</span>
                  <button
                    onClick={() => setNewDmOpen(true)}
                    title="Nova conversa"
                    className="rounded p-0.5 hover:bg-hover hover:text-fg"
                  >
                    <Plus size={14} />
                  </button>
                </div>

                {dms.length === 0 ? (
                  <p className="px-2.5 py-3 text-xs text-faint">
                    Nenhuma conversa ainda. Clique em <span className="font-semibold text-muted">+</span> pra chamar alguém!
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {dms.map((dm) => {
                      const selected = view.kind === 'dm' && view.threadId === dm.id;
                      const online = !!onlineUsers[dm.user.id] || !!dm.user.online;
                      const unread = unreadDms[dm.id] ?? 0;
                      return (
                        <div
                          key={dm.id}
                          className={cx(
                            'flex w-full items-center gap-2 rounded-xl px-2 py-1.5 transition',
                            selected ? 'bg-accent-soft text-accent' : 'hover:bg-hover',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => social.openProfileCard(dm.user.id, dm.user)}
                            title={`Ver perfil de ${dm.user.name}`}
                            className="relative shrink-0 rounded-full transition hover:opacity-85"
                          >
                            <Avatar name={dm.user.name} src={dm.user.avatar} size={32} />
                            <span
                              className={cx(
                                'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-panel',
                                online ? 'bg-success' : 'bg-faint',
                              )}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void social.openDmByThread(dm.id);
                              closeMobileNav();
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left"
                          >
                            <div className="min-w-0 flex-1">
                              <div className={cx('truncate text-sm', unread > 0 ? 'font-bold text-fg' : 'font-medium')}>
                                {dm.user.name}
                              </div>
                              {dm.lastMessage && (
                                <div className="truncate text-[11px] text-faint">{dm.lastMessage.text}</div>
                              )}
                            </div>
                            {unread > 0 && (
                              <span className="rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {unread > 9 ? '9+' : unread}
                              </span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Barra de chamada ativa (permite navegar em canais/DMs sem sair da voz!) */}
          {inCall && (
            <div className="border-t border-line bg-success/10 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  onClick={() => {
                    social.openVoiceView();
                    closeMobileNav();
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-success">
                    {callStatus === 'connected' ? <Signal size={13} /> : <WifiOff size={13} className="text-warning" />}
                    {callStatus === 'connected' ? 'Voz conectada' : 'Conectando…'}
                  </div>
                  <div className="truncate text-xs text-muted">{callLabel || callRoom}</div>
                </button>
                <IconButton label="Sair da voz" danger onClick={() => call.leave()} className="size-8 shrink-0">
                  <PhoneOff size={15} />
                </IconButton>
              </div>
            </div>
          )}

          {/* Rodapé do usuário */}
          <div className="relative border-t border-line bg-panel-2/60 p-2">
            {voicePopover && <VoicePopover onClose={() => setVoicePopover(false)} onMore={onSettings} />}
            <div className="flex items-center gap-1">
              <button
                onClick={() => user && social.openProfileCard(user.id, user)}
                title="Ver meu card de perfil"
                className="flex min-w-0 flex-1 items-center gap-2 rounded-xl p-1 text-left transition hover:bg-hover"
              >
                <div className="relative shrink-0">
                  <Avatar name={user?.name ?? '?'} src={user?.avatar} size={32} />
                  <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-panel bg-success" />
                </div>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{user?.name}</span>
                  <span className="block truncate text-[11px] text-muted">@{user?.username}</span>
                </span>
              </button>
              {inCall && (
                <>
                  <IconButton label={muted ? 'Desmutar' : 'Mutar'} danger={muted} onClick={() => call.toggleMute()} className="size-8">
                    {muted ? <MicOff size={15} /> : <Mic size={15} />}
                  </IconButton>
                  <IconButton
                    label={deafened ? 'Voltar a ouvir' : 'Ensurdecer'}
                    danger={deafened}
                    onClick={() => call.toggleDeafen()}
                    className="size-8"
                  >
                    {deafened ? <HeadphoneOff size={15} /> : <Headphones size={15} />}
                  </IconButton>
                </>
              )}
              <IconButton
                label="Editar perfil e banner"
                onClick={() => setAccountOpen(true)}
                className="size-8"
              >
                <Settings2 size={15} />
              </IconButton>
              <IconButton
                label="Ajustes de voz"
                active={voicePopover}
                onClick={() => setVoicePopover((v) => !v)}
                className="size-8"
              >
                <SlidersHorizontal size={15} />
              </IconButton>
            </div>
          </div>
        </aside>

        {navOpen && <div className="flex-1 bg-black/40 lg:hidden" onClick={closeMobileNav} />}
      </div>

      {/* 3. Área principal */}
      {view.kind === 'friends' && <FriendsView onOpenNav={() => setNavOpen(true)} />}

      {view.kind === 'quickroom' && <Home onSettings={onSettings} />}

      {view.kind === 'dm' && activeDm && (
        <PersistentChat kind="dm" dm={activeDm} onOpenNav={() => setNavOpen(true)} />
      )}

      {view.kind === 'channel' && activeServer && activeChannel && (
        <>
          <PersistentChat
            kind="channel"
            server={activeServer}
            channel={activeChannel}
            showMembers={showMembers}
            onToggleMembers={() => setShowMembers((v) => !v)}
            onOpenNav={() => setNavOpen(true)}
          />
          {showMembers && <MembersColumn members={activeMembers} onlineUsers={onlineUsers} myId={user?.id ?? ''} />}
        </>
      )}

      {view.kind === 'voice' && inCall && (
        <div className="relative flex min-w-0 flex-1">
          <Stage
            panel={panel}
            onPanel={togglePanel}
            onShare={() => setPicker(true)}
            onPeople={() => setNavOpen(true)}
          />
          {panel && <RightPanel tab={panel} onTab={setPanel} onClose={() => setPanel(null)} />}
        </div>
      )}

      {/* Player de música da sala permanece montado enquanto estiver na voz */}
      {inCall && <MusicPlayerHost />}
      {picker && <ScreenPicker onClose={() => setPicker(false)} />}

      {/* Banner de chamada de DM recebida */}
      {incomingCall && (
        <div className="animate-pop absolute top-4 right-4 z-50 flex items-center gap-3 rounded-2xl border border-accent/40 bg-elev p-3.5 shadow-soft">
          <Avatar name={incomingCall.from.name} src={incomingCall.from.avatar} size={40} />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold">{incomingCall.from.name}</div>
            <div className="text-xs text-muted">Chamando pra voz…</div>
          </div>
          <Button variant="primary" className="h-9 px-3 text-xs" onClick={() => void social.acceptIncomingCall()}>
            <Phone size={14} /> Atender
          </Button>
          <IconButton label="Recusar" danger onClick={() => social.dismissIncomingCall()} className="size-9">
            <X size={16} />
          </IconButton>
        </div>
      )}

      {callError && (
        <div className="animate-pop absolute bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-danger px-4 py-2.5 text-sm font-medium text-white shadow-soft">
          {callError}
          <button onClick={() => call.clearError()} title="Fechar">
            <X size={15} />
          </button>
        </div>
      )}

      {/* Modais */}
      {serverModal.open && (
        <CreateOrJoinServerModal
          initialCode={serverModal.code ?? ''}
          onClose={() => {
            setServerModal({ open: false });
            auth.clearPendingInvite();
          }}
        />
      )}
      {inviteModal && <InviteModal server={inviteModal} onClose={() => setInviteModal(null)} />}
      {channelModal && (
        <CreateChannelModal
          serverId={channelModal.serverId}
          defaultType={channelModal.type}
          onClose={() => setChannelModal(null)}
        />
      )}
      {serverSettings && <ServerSettingsModal server={serverSettings} onClose={() => setServerSettings(null)} />}
      {newDmOpen && <NewDmModal onClose={() => setNewDmOpen(false)} />}
      {accountOpen && <AccountModal onClose={() => setAccountOpen(false)} />}
      {profileCard && (
        <UserProfileCard
          target={profileCard}
          onClose={() => social.closeProfileCard()}
          onEditSelf={() => setAccountOpen(true)}
        />
      )}
    </div>
  );
}

function MembersColumn({
  members,
  onlineUsers,
  myId,
}: {
  members: ServerMember[];
  onlineUsers: Record<string, true>;
  myId: string;
}) {
  const isOnline = (m: ServerMember) => m.id === myId || !!onlineUsers[m.id] || m.online;
  const online = members.filter(isOnline);
  const offline = members.filter((m) => !isOnline(m));

  const Row = ({ m, off }: { m: ServerMember; off?: boolean }) => (
    <button
      onClick={() => social.openProfileCard(m.id, m, m.role)}
      title={`Ver perfil de ${m.name}`}
      className={cx(
        'flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition hover:bg-hover',
        off && 'opacity-55',
      )}
    >
      <div className="relative shrink-0">
        <Avatar name={m.name} src={m.avatar} size={30} />
        <span
          className={cx(
            'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-panel',
            off ? 'bg-faint' : 'bg-success',
          )}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 truncate text-sm font-medium">
          <span className="truncate">{m.name}</span>
          {m.role === 'owner' && <Crown size={12} className="shrink-0 text-warning" />}
        </div>
        <div className="truncate text-[11px] text-faint">@{m.username}</div>
      </div>
    </button>
  );

  return (
    <aside className="absolute inset-y-0 right-0 z-20 flex w-60 shrink-0 flex-col border-l border-line bg-panel p-3 shadow-soft lg:static lg:z-auto lg:shadow-none">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <div>
          <div className="mb-1.5 px-2 text-[11px] font-semibold tracking-wide text-muted uppercase">
            Online — {online.length}
          </div>
          <div className="space-y-0.5">
            {online.map((m) => (
              <Row key={m.id} m={m} />
            ))}
          </div>
        </div>
        {offline.length > 0 && (
          <div>
            <div className="mb-1.5 px-2 text-[11px] font-semibold tracking-wide text-muted uppercase">
              Offline — {offline.length}
            </div>
            <div className="space-y-0.5">
              {offline.map((m) => (
                <Row key={m.id} m={m} off />
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
