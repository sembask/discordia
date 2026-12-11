import { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Crown,
  Loader2,
  MessageSquare,
  Pencil,
  Phone,
  SendHorizontal,
  Shield,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { auth } from '../lib/auth';
import { social, type ProfileCardTarget, type UserProfileDetails } from '../lib/social';
import { useStore } from '../lib/store';
import { Avatar, Button, cx } from './ui';

function fallbackGradient(seed: string, color?: string) {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) {
    return `linear-gradient(135deg, ${color}, color-mix(in oklab, ${color} 68%, #000))`;
  }
  let h = 0;
  for (const ch of seed || 'discordia') h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `linear-gradient(135deg, hsl(${h} 72% 52%), hsl(${(h + 45) % 360} 68% 36%))`;
}

function formatMemberSince(ts?: number) {
  if (!ts) return null;
  return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function UserProfileCard({
  target,
  onClose,
  onEditSelf,
}: {
  target: ProfileCardTarget;
  onClose: () => void;
  onEditSelf: () => void;
}) {
  const me = useStore(auth.store, (s) => s.user);
  const onlineUsers = useStore(social.store, (s) => s.onlineUsers);

  const [details, setDetails] = useState<UserProfileDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [quickText, setQuickText] = useState('');
  const [sending, setSending] = useState(false);
  const [friendBusy, setFriendBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  const isSelf = me?.id === target.userId;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoom) setZoom(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, zoom]);

  const reload = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await social.fetchUserProfile(target.userId);
      setDetails(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setDetails(null);
    void reload();
  }, [target.userId]);

  const user = isSelf && me ? { ...details?.user, ...me, online: true } : (details?.user ?? target.hint);
  const online = isSelf || (user ? !!onlineUsers[user.id] || !!user.online : false);
  const friendship = details?.friendship ?? null;
  const mutualServers = details?.mutualServers ?? [];
  const memberSince = formatMemberSince(user?.createdAt);

  const openDm = async () => {
    if (!user || isSelf) return;
    onClose();
    await social.openDmWithUser({ userId: user.id });
  };

  const startCall = async () => {
    if (!user || isSelf) return;
    onClose();
    const thread = await social.openDmWithUser({ userId: user.id });
    await social.joinDmCall(thread);
  };

  const sendQuickDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isSelf || !quickText.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const thread = await social.openDmWithUser({ userId: user.id });
      await social.sendDmMessage(thread.id, { text: quickText.trim() });
      setQuickText('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleFriendAction = async (action: 'add' | 'accept' | 'remove') => {
    if (!user || friendBusy) return;
    setFriendBusy(true);
    setError(null);
    try {
      if (action === 'add') await social.sendFriendRequest({ userId: user.id });
      else if (action === 'accept' && friendship) await social.acceptFriend(friendship.id);
      else if (action === 'remove' && friendship) await social.removeFriend(friendship.id);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setFriendBusy(false);
    }
  };

  return (
    <div
      className="animate-fade fixed inset-0 z-50 grid place-items-center bg-black/55 p-4 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="animate-pop relative w-full max-w-[360px] overflow-hidden rounded-3xl border border-line bg-panel shadow-soft"
      >
        {/* Banner (imagem, GIF animado ou cor/degradê) */}
        <div
          className="relative h-32 w-full overflow-hidden"
          style={
            user?.banner
              ? undefined
              : { background: fallbackGradient(user?.name || user?.username || target.userId, user?.bannerColor) }
          }
        >
          {user?.banner && (
            <img
              src={user.banner}
              alt="Banner de perfil"
              onClick={() => setZoom(user.banner!)}
              className="h-full w-full cursor-zoom-in object-cover"
            />
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/30 to-transparent" />
          <button
            onClick={onClose}
            title="Fechar"
            aria-label="Fechar"
            className="absolute top-3 right-3 grid size-8 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/70"
          >
            <X size={16} />
          </button>
        </div>

        {/* Avatar sobreposto + ações no topo */}
        <div className="px-5 pb-5">
          <div className="flex items-end justify-between gap-2">
            <div className="relative -mt-11 shrink-0">
              <button
                type="button"
                disabled={!user?.avatar}
                onClick={() => user?.avatar && setZoom(user.avatar)}
                className={cx('block rounded-full ring-[6px] ring-panel', user?.avatar && 'cursor-zoom-in')}
              >
                <Avatar name={user?.name || '?'} src={user?.avatar} size={84} />
              </button>
              <span
                title={online ? 'Online' : 'Offline'}
                className={cx(
                  'absolute right-0.5 bottom-0.5 size-5 rounded-full border-[4px] border-panel',
                  online ? 'bg-success' : 'bg-faint',
                )}
              />
            </div>

            <div className="flex items-center gap-1.5 pt-2">
              {isSelf ? (
                <Button
                  variant="secondary"
                  className="h-8 px-3 text-xs"
                  onClick={() => {
                    onClose();
                    onEditSelf();
                  }}
                >
                  <Pencil size={13} /> Editar perfil
                </Button>
              ) : (
                <>
                  {!loading && !friendship && (
                    <Button
                      variant="primary"
                      className="h-8 px-3 text-xs"
                      disabled={friendBusy}
                      onClick={() => void handleFriendAction('add')}
                    >
                      <UserPlus size={13} /> Adicionar
                    </Button>
                  )}
                  {friendship?.direction === 'incoming' && (
                    <Button
                      variant="primary"
                      className="h-8 px-3 text-xs"
                      disabled={friendBusy}
                      onClick={() => void handleFriendAction('accept')}
                    >
                      <Check size={13} /> Aceitar
                    </Button>
                  )}
                  {friendship?.direction === 'outgoing' && (
                    <Button
                      variant="secondary"
                      className="h-8 px-2.5 text-xs"
                      disabled={friendBusy}
                      onClick={() => void handleFriendAction('remove')}
                      title="Cancelar pedido"
                    >
                      <Clock size={13} /> Pendente
                    </Button>
                  )}
                  {friendship?.direction === 'accepted' && (
                    <Button
                      variant="secondary"
                      className="h-8 px-2.5 text-xs text-success"
                      disabled={friendBusy}
                      onClick={() => void handleFriendAction('remove')}
                      title="Remover amigo"
                    >
                      <UserCheck size={13} /> Amigos
                    </Button>
                  )}
                  {friendship?.direction === 'incoming' && (
                    <button
                      onClick={() => void handleFriendAction('remove')}
                      disabled={friendBusy}
                      title="Recusar pedido"
                      className="grid size-8 place-items-center rounded-xl bg-danger-soft text-danger transition hover:bg-danger hover:text-white"
                    >
                      <UserMinus size={14} />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Nome, @usuário e cargo */}
          <div className="mt-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-lg leading-tight font-extrabold">{user?.name || 'Carregando…'}</h3>
              {target.role === 'owner' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-semibold text-warning">
                  <Crown size={11} /> Dono
                </span>
              )}
              {target.role === 'admin' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                  <Shield size={11} /> Admin
                </span>
              )}
            </div>
            {user?.username && (
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                <span className="selectable">@{user.username}</span>
                <span>·</span>
                <span className={online ? 'font-medium text-success' : 'text-faint'}>{online ? 'Online' : 'Offline'}</span>
              </div>
            )}
          </div>

          {error && <div className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-xs font-medium text-danger">{error}</div>}

          {/* Bloco estilo Discord: Sobre mim / Membro desde / Servidores em comum */}
          <div className="mt-4 space-y-3 rounded-2xl border border-line bg-panel-2/70 p-3.5">
            {loading && !details && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Loader2 size={14} className="animate-spin text-accent" /> Carregando perfil…
              </div>
            )}

            {user?.bio && (
              <div>
                <div className="text-[10px] font-bold tracking-wider text-muted uppercase">Sobre mim</div>
                <p className="selectable mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap text-fg/90">{user.bio}</p>
              </div>
            )}

            {memberSince && (
              <div>
                <div className="text-[10px] font-bold tracking-wider text-muted uppercase">Membro do Discordia desde</div>
                <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-fg/85">
                  <Calendar size={13} className="text-muted" /> {memberSince}
                </div>
              </div>
            )}

            {!isSelf && mutualServers.length > 0 && (
              <div>
                <div className="text-[10px] font-bold tracking-wider text-muted uppercase">
                  Servidores em comum — {mutualServers.length}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {mutualServers.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => {
                        onClose();
                        social.selectServer(s.id);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1 text-xs font-medium transition hover:border-accent hover:text-accent"
                    >
                      <Avatar name={s.name} src={s.icon} size={16} className="rounded" />
                      <span className="max-w-[130px] truncate">{s.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!loading && !user?.bio && !memberSince && mutualServers.length === 0 && (
              <p className="text-xs text-faint">Nenhuma informação adicional no perfil.</p>
            )}
          </div>

          {/* Ações rápidas para outros usuários */}
          {!isSelf && user && (
            <div className="mt-4 space-y-2.5">
              <form onSubmit={sendQuickDm} className="flex items-center gap-1.5 rounded-xl border border-line bg-panel-2 p-1 focus-within:border-accent">
                <input
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  maxLength={2000}
                  placeholder={`Mensagem para @${user.username}`}
                  className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 text-sm text-fg outline-none placeholder:text-faint"
                />
                <button
                  type="submit"
                  disabled={!quickText.trim() || sending}
                  title="Enviar mensagem direta"
                  className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-white transition hover:brightness-110 disabled:opacity-30"
                >
                  {sending ? <Loader2 size={14} className="animate-spin" /> : <SendHorizontal size={14} />}
                </button>
              </form>

              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" className="h-9 text-xs" onClick={() => void openDm()}>
                  <MessageSquare size={14} /> Abrir DM
                </Button>
                <Button variant="secondary" className="h-9 text-xs" onClick={() => void startCall()}>
                  <Phone size={14} /> Ligar
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {zoom && (
        <div
          className="animate-fade fixed inset-0 z-[60] grid cursor-zoom-out place-items-center bg-black/85 p-6"
          onClick={() => setZoom(null)}
        >
          <img src={zoom} alt="" className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl" />
        </div>
      )}
    </div>
  );
}
