import { useEffect, useState } from 'react';
import {
  Check,
  Loader2,
  Menu,
  MessageSquare,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { social, type PublicUser } from '../lib/social';
import { useStore } from '../lib/store';
import { Avatar, Button, IconButton, TextInput, cx } from './ui';

type Tab = 'online' | 'all' | 'pending' | 'add';

export function FriendsView({ onOpenNav }: { onOpenNav: () => void }) {
  const friends = useStore(social.store, (s) => s.friends);
  const incoming = useStore(social.store, (s) => s.incomingFriends);
  const outgoing = useStore(social.store, (s) => s.outgoingFriends);
  const onlineUsers = useStore(social.store, (s) => s.onlineUsers);

  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (tab !== 'add') return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        setResults(await social.searchUsers(q));
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, tab]);

  const isOnline = (u: PublicUser) => !!onlineUsers[u.id] || !!u.online;
  const onlineFriends = friends.filter((f) => isOnline(f.user));
  const pendingCount = incoming.length;

  const friendIds = new Set(friends.map((f) => f.user.id));
  const pendingIds = new Set([...incoming, ...outgoing].map((f) => f.user.id));

  const sendDirectRequest = async (target: { userId?: string; username?: string }) => {
    setStatusMsg(null);
    try {
      const res = await social.sendFriendRequest(target);
      setStatusMsg({
        kind: 'ok',
        text: res.status === 'accepted' ? 'Pedido aceito! Agora vocês são amigos.' : 'Pedido de amizade enviado!',
      });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: (err as Error).message });
    }
  };

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-bg">
      {/* Topo */}
      <div className="flex h-13 shrink-0 items-center gap-2 overflow-x-auto border-b border-line bg-panel px-4">
        <button
          onClick={onOpenNav}
          title="Abrir menu"
          className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-fg lg:hidden"
        >
          <Menu size={18} />
        </button>
        <div className="mr-2 flex shrink-0 items-center gap-2 text-sm font-bold">
          <Users size={18} className="text-accent" /> Amigos
        </div>
        <div className="h-5 w-px shrink-0 bg-line" />
        {(
          [
            ['online', `Online (${onlineFriends.length})`],
            ['all', `Todos (${friends.length})`],
            ['pending', 'Pendentes'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => {
              setTab(id);
              setStatusMsg(null);
            }}
            className={cx(
              'flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition',
              tab === id ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
            )}
          >
            {label}
            {id === 'pending' && pendingCount > 0 && (
              <span className="rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white">{pendingCount}</span>
            )}
          </button>
        ))}
        <button
          onClick={() => {
            setTab('add');
            setStatusMsg(null);
          }}
          className={cx(
            'ml-1 flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition',
            tab === 'add' ? 'bg-success/15 text-success' : 'bg-accent text-accent-fg hover:brightness-110',
          )}
        >
          <UserPlus size={14} /> Adicionar amigo
        </button>
      </div>

      {/* Conteúdo */}
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto max-w-2xl space-y-4">
          {tab === 'add' && (
            <div className="rounded-2xl border border-line bg-panel p-5">
              <h3 className="text-base font-bold">Encontrar pessoas</h3>
              <p className="mt-1 text-sm text-muted">
                Busque pelo nome ou <span className="font-mono">@usuário</span> para adicionar como amigo ou mandar mensagem direto.
              </p>
              <form
                className="mt-4 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (query.trim()) void sendDirectRequest({ username: query.trim() });
                }}
              >
                <div className="relative flex-1">
                  <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" />
                  <TextInput
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Digite @usuário ou nome…"
                    className="pl-10"
                  />
                </div>
                <Button type="submit" variant="primary" disabled={!query.trim()}>
                  Enviar pedido
                </Button>
              </form>

              {statusMsg && (
                <div
                  className={cx(
                    'mt-3 rounded-xl px-3.5 py-2.5 text-xs font-medium',
                    statusMsg.kind === 'ok' ? 'bg-success/15 text-success' : 'bg-danger-soft text-danger',
                  )}
                >
                  {statusMsg.text}
                </div>
              )}

              <div className="mt-4 space-y-1.5">
                {searching && (
                  <div className="flex items-center gap-2 py-3 text-xs text-muted">
                    <Loader2 size={14} className="animate-spin" /> Buscando…
                  </div>
                )}
                {!searching && query.trim().length >= 2 && results.length === 0 && (
                  <p className="py-3 text-sm text-faint">Nenhum usuário encontrado com “{query.trim()}”.</p>
                )}
                {results.map((u) => {
                  const alreadyFriend = friendIds.has(u.id);
                  const alreadyPending = pendingIds.has(u.id);
                  return (
                    <div
                      key={u.id}
                      className="flex items-center gap-3 rounded-xl border border-line bg-panel-2/60 px-3 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => social.openProfileCard(u.id, u)}
                        title={`Ver perfil de ${u.name}`}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left transition hover:opacity-85"
                      >
                        <div className="relative shrink-0">
                          <Avatar name={u.name} src={u.avatar} size={38} />
                          <span
                            className={cx(
                              'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-panel',
                              isOnline(u) ? 'bg-success' : 'bg-faint',
                            )}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold">{u.name}</div>
                          <div className="truncate text-xs text-muted">@{u.username}</div>
                        </div>
                      </button>
                      <Button
                        variant="secondary"
                        className="h-8 px-3 text-xs"
                        onClick={() => void social.openDmWithUser({ userId: u.id })}
                      >
                        <MessageSquare size={14} /> Mensagem
                      </Button>
                      {alreadyFriend ? (
                        <span className="inline-flex items-center gap-1 px-2 text-xs font-semibold text-success">
                          <UserCheck size={14} /> Amigo
                        </span>
                      ) : alreadyPending ? (
                        <span className="px-2 text-xs text-muted">Pendente</span>
                      ) : (
                        <Button
                          variant="primary"
                          className="h-8 px-3 text-xs"
                          onClick={() => void sendDirectRequest({ userId: u.id })}
                        >
                          <UserPlus size={14} /> Adicionar
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {(tab === 'online' || tab === 'all') && (
            <>
              {(tab === 'online' ? onlineFriends : friends).length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line bg-panel/60 p-10 text-center">
                  <Users size={28} className="mx-auto text-faint" />
                  <p className="mt-3 text-sm font-medium text-muted">
                    {tab === 'online' ? 'Nenhum amigo online agora.' : 'Você ainda não adicionou amigos.'}
                  </p>
                  <Button variant="primary" className="mt-4" onClick={() => setTab('add')}>
                    <UserPlus size={15} /> Encontrar pessoas
                  </Button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {(tab === 'online' ? onlineFriends : friends).map((f) => {
                    const online = isOnline(f.user);
                    return (
                      <div
                        key={f.id}
                        className="flex items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3 transition hover:border-accent/40"
                      >
                        <button
                          type="button"
                          onClick={() => social.openProfileCard(f.user.id, f.user)}
                          title={`Ver perfil de ${f.user.name}`}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left transition hover:opacity-85"
                        >
                          <div className="relative shrink-0">
                            <Avatar name={f.user.name} src={f.user.avatar} size={40} />
                            <span
                              className={cx(
                                'absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-panel',
                                online ? 'bg-success' : 'bg-faint',
                              )}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold">{f.user.name}</div>
                            <div className="truncate text-xs text-muted">
                              @{f.user.username} · {online ? 'Online' : 'Offline'}
                            </div>
                          </div>
                        </button>
                        <IconButton
                          label="Enviar mensagem"
                          onClick={() => void social.openDmWithUser({ userId: f.user.id })}
                          className="size-9"
                        >
                          <MessageSquare size={17} />
                        </IconButton>
                        <IconButton
                          label="Remover amigo"
                          danger
                          onClick={() => void social.removeFriend(f.id)}
                          className="size-9"
                        >
                          <UserMinus size={17} />
                        </IconButton>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'pending' && (
            <div className="space-y-5">
              {incoming.length === 0 && outgoing.length === 0 && (
                <div className="rounded-2xl border border-dashed border-line bg-panel/60 p-10 text-center text-sm text-muted">
                  Nenhum pedido de amizade pendente.
                </div>
              )}

              {incoming.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold tracking-wide text-muted uppercase">
                    Pedidos recebidos — {incoming.length}
                  </div>
                  {incoming.map((f) => (
                    <div key={f.id} className="flex items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3">
                      <button
                        type="button"
                        onClick={() => social.openProfileCard(f.user.id, f.user)}
                        title={`Ver perfil de ${f.user.name}`}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left transition hover:opacity-85"
                      >
                        <Avatar name={f.user.name} src={f.user.avatar} size={38} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold">{f.user.name}</div>
                          <div className="truncate text-xs text-muted">@{f.user.username}</div>
                        </div>
                      </button>
                      <Button variant="primary" className="h-8 px-3 text-xs" onClick={() => void social.acceptFriend(f.id)}>
                        <Check size={14} /> Aceitar
                      </Button>
                      <IconButton label="Recusar" danger onClick={() => void social.removeFriend(f.id)} className="size-8">
                        <X size={15} />
                      </IconButton>
                    </div>
                  ))}
                </div>
              )}

              {outgoing.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold tracking-wide text-muted uppercase">
                    Pedidos enviados — {outgoing.length}
                  </div>
                  {outgoing.map((f) => (
                    <div key={f.id} className="flex items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3">
                      <button
                        type="button"
                        onClick={() => social.openProfileCard(f.user.id, f.user)}
                        title={`Ver perfil de ${f.user.name}`}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left transition hover:opacity-85"
                      >
                        <Avatar name={f.user.name} src={f.user.avatar} size={38} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold">{f.user.name}</div>
                          <div className="truncate text-xs text-muted">@{f.user.username} · Aguardando resposta</div>
                        </div>
                      </button>
                      <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => void social.removeFriend(f.id)}>
                        Cancelar
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
