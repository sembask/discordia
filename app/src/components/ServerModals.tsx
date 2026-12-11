import { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Hash,
  ImagePlus,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  Trash2,
  Volume2,
} from 'lucide-react';
import { serverInviteLink } from '../lib/api';
import { auth } from '../lib/auth';
import { pickImageFile, prepareAvatar, prepareBanner } from '../lib/image';
import { social, type PublicUser, type ServerSummary } from '../lib/social';
import { useStore } from '../lib/store';
import { Avatar, Button, Field, Modal, Segmented, TextInput } from './ui';

export function CreateOrJoinServerModal({
  initialTab = 'create',
  initialCode = '',
  onClose,
}: {
  initialTab?: 'create' | 'join';
  initialCode?: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'create' | 'join'>(initialCode ? 'join' : initialTab);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<string | null>(null);
  const [code, setCode] = useState(initialCode);
  const [preview, setPreview] = useState<{ code: string; name: string; icon: string | null; memberCount: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== 'join') return;
    const clean = code.trim();
    if (clean.length < 4) {
      setPreview(null);
      return;
    }
    const t = window.setTimeout(async () => {
      try {
        setPreview(await social.previewInvite(clean));
        setError(null);
      } catch {
        setPreview(null);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [code, tab]);

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await social.createServer(name.trim(), icon);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await social.joinServerByInvite(code.trim());
      auth.clearPendingInvite();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Servidor" onClose={onClose}>
      <div className="space-y-5 p-6">
        <Segmented
          value={tab}
          onChange={(v) => {
            setTab(v);
            setError(null);
          }}
          options={[
            { value: 'create', label: 'Criar servidor' },
            { value: 'join', label: 'Entrar com convite' },
          ]}
        />

        {tab === 'create' ? (
          <form onSubmit={submitCreate} className="space-y-4">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={async () => {
                  const file = await pickImageFile();
                  if (file) setIcon(await prepareAvatar(file));
                }}
                title="Escolher ícone do servidor"
                className="group relative shrink-0 rounded-2xl"
              >
                <Avatar name={name || 'S'} src={icon} size={60} className="rounded-2xl" />
                <span className="absolute inset-0 grid place-items-center rounded-2xl bg-black/50 text-white opacity-0 transition group-hover:opacity-100">
                  <Camera size={20} />
                </span>
              </button>
              <div className="flex-1">
                <Field label="Nome do servidor">
                  <TextInput
                    autoFocus
                    required
                    maxLength={64}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex.: Galera do Fim de Semana"
                  />
                </Field>
              </div>
            </div>
            <p className="text-xs text-muted">
              Já criamos os canais <span className="font-semibold text-fg">#geral</span>,{' '}
              <span className="font-semibold text-fg">#midia</span> e{' '}
              <span className="font-semibold text-fg">Sala de Voz</span> pra começar.
            </p>
            {error && <div className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger">{error}</div>}
            <Button type="submit" variant="primary" className="w-full" disabled={busy || !name.trim()}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : 'Criar servidor'}
            </Button>
          </form>
        ) : (
          <form onSubmit={submitJoin} className="space-y-4">
            <Field label="Link ou código de convite" hint="Cole o link inteiro ou só o código de 8 letras.">
              <TextInput
                autoFocus
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="ex.: a8k2m9p4 ou https://…/?convite=…"
              />
            </Field>
            {preview && (
              <div className="flex items-center gap-3 rounded-2xl border border-accent/30 bg-accent-soft/50 p-3.5">
                <Avatar name={preview.name} src={preview.icon} size={44} className="rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold">{preview.name}</div>
                  <div className="text-xs text-muted">
                    {preview.memberCount} {preview.memberCount === 1 ? 'membro' : 'membros'}
                  </div>
                </div>
              </div>
            )}
            {error && <div className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger">{error}</div>}
            <Button type="submit" variant="primary" className="w-full" disabled={busy || !code.trim()}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : 'Entrar no servidor'}
            </Button>
          </form>
        )}
      </div>
    </Modal>
  );
}

export function InviteModal({ server, onClose }: { server: ServerSummary; onClose: () => void }) {
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  const [busy, setBusy] = useState(false);
  const link = serverInviteLink(server.inviteCode);
  const canRegen = server.role === 'owner' || server.role === 'admin';

  const copy = async (what: 'link' | 'code') => {
    await navigator.clipboard.writeText(what === 'link' ? link : server.inviteCode);
    setCopied(what);
    setTimeout(() => setCopied(null), 1600);
  };

  return (
    <Modal title={`Convidar para ${server.name}`} onClose={onClose}>
      <div className="space-y-4 p-6">
        <p className="text-sm text-muted">Mande o link ou o código abaixo para seus amigos entrarem no servidor.</p>

        <Field label="Link de convite">
          <div className="flex gap-2">
            <TextInput readOnly value={link} className="font-mono text-xs" />
            <Button variant="primary" onClick={() => void copy('link')} className="shrink-0">
              {copied === 'link' ? <Check size={15} /> : <Link2 size={15} />}
              {copied === 'link' ? 'Copiado!' : 'Copiar'}
            </Button>
          </div>
        </Field>

        <Field label="Código curto">
          <div className="flex gap-2">
            <TextInput readOnly value={server.inviteCode} className="font-mono font-semibold" />
            <Button variant="secondary" onClick={() => void copy('code')} className="shrink-0">
              {copied === 'code' ? <Check size={15} className="text-success" /> : <Copy size={15} />}
              {copied === 'code' ? 'Copiado' : 'Copiar'}
            </Button>
          </div>
        </Field>

        {canRegen && (
          <div className="flex justify-end pt-1">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await social.regenerateInvite(server.id);
                } finally {
                  setBusy(false);
                }
              }}
              className="text-xs"
            >
              <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> Gerar novo código
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function CreateChannelModal({
  serverId,
  defaultType = 'text',
  onClose,
}: {
  serverId: string;
  defaultType?: 'text' | 'voice';
  onClose: () => void;
}) {
  const [type, setType] = useState<'text' | 'voice'>(defaultType);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await social.createChannel(serverId, name.trim(), type);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Criar canal" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-6">
        <Segmented
          value={type}
          onChange={setType}
          options={[
            {
              value: 'text',
              label: (
                <>
                  <Hash size={14} /> Texto
                </>
              ),
            },
            {
              value: 'voice',
              label: (
                <>
                  <Volume2 size={14} /> Voz e Tela
                </>
              ),
            },
          ]}
        />
        <Field label="Nome do canal">
          <TextInput
            autoFocus
            required
            maxLength={32}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={type === 'text' ? 'ex.: jogos-e-memes' : 'ex.: Call do Squad'}
          />
        </Field>
        {error && <div className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger">{error}</div>}
        <Button type="submit" variant="primary" className="w-full" disabled={busy || !name.trim()}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : 'Criar canal'}
        </Button>
      </form>
    </Modal>
  );
}

export function ServerSettingsModal({ server, onClose }: { server: ServerSummary; onClose: () => void }) {
  const [name, setName] = useState(server.name);
  const [icon, setIcon] = useState<string | null>(server.icon);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canEdit = server.role === 'owner' || server.role === 'admin';
  const isOwner = server.role === 'owner';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await social.updateServer(server.id, { name: name.trim(), icon });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Configurações · ${server.name}`} onClose={onClose}>
      <div className="space-y-5 p-6">
        {canEdit && (
          <form onSubmit={save} className="space-y-4">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={async () => {
                  const f = await pickImageFile();
                  if (f) setIcon(await prepareAvatar(f));
                }}
                className="group relative shrink-0 rounded-2xl"
              >
                <Avatar name={name || server.name} src={icon} size={64} className="rounded-2xl" />
                <span className="absolute inset-0 grid place-items-center rounded-2xl bg-black/50 text-white opacity-0 transition group-hover:opacity-100">
                  <Camera size={20} />
                </span>
              </button>
              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="h-8 px-3 text-xs"
                  onClick={async () => {
                    const f = await pickImageFile();
                    if (f) setIcon(await prepareAvatar(f));
                  }}
                >
                  <Camera size={13} /> Trocar ícone
                </Button>
                {icon && (
                  <Button type="button" variant="ghost" className="h-8 px-3 text-xs" onClick={() => setIcon(null)}>
                    <Trash2 size={13} /> Remover
                  </Button>
                )}
              </div>
            </div>
            <Field label="Nome do servidor">
              <TextInput required maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            {error && <div className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger">{error}</div>}
            <Button type="submit" variant="primary" className="w-full" disabled={busy || !name.trim()}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : 'Salvar alterações'}
            </Button>
          </form>
        )}

        <div className="border-t border-line pt-4">
          {isOwner ? (
            confirmDelete ? (
              <div className="space-y-2 rounded-xl border border-danger/30 bg-danger-soft p-3.5">
                <p className="text-xs font-medium text-danger">
                  Tem certeza? Todos os canais e mensagens deste servidor serão apagados permanentemente.
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="danger"
                    className="h-9 flex-1 text-xs"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await social.deleteServer(server.id);
                        onClose();
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Sim, apagar servidor
                  </Button>
                  <Button variant="secondary" className="h-9 text-xs" onClick={() => setConfirmDelete(false)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="danger" className="w-full" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={15} /> Apagar servidor
              </Button>
            )
          ) : (
            <Button
              variant="danger"
              className="w-full"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await social.leaveServer(server.id);
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <LogOut size={15} /> Sair do servidor
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function NewDmModal({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicUser[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const t = window.setTimeout(async () => {
      setSearching(true);
      try {
        setResults(await social.searchUsers(q));
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [query]);

  return (
    <Modal title="Nova mensagem direta" onClose={onClose}>
      <div className="space-y-4 p-6">
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" />
          <TextInput
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar usuário por nome ou @usuário…"
            className="pl-10"
          />
        </div>
        <div className="max-h-72 space-y-1.5 overflow-y-auto">
          {searching && (
            <div className="flex items-center gap-2 py-4 text-xs text-muted">
              <Loader2 size={14} className="animate-spin" /> Buscando…
            </div>
          )}
          {!searching && query.trim().length < 2 && (
            <p className="py-4 text-center text-xs text-faint">Digite pelo menos 2 letras para buscar alguém.</p>
          )}
          {!searching && query.trim().length >= 2 && results.length === 0 && (
            <p className="py-4 text-center text-xs text-faint">Nenhum usuário encontrado.</p>
          )}
          {results.map((u) => (
            <button
              key={u.id}
              onClick={async () => {
                await social.openDmWithUser({ userId: u.id });
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-hover"
            >
              <Avatar name={u.name} src={u.avatar} size={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{u.name}</div>
                <div className="truncate text-xs text-muted">@{u.username}</div>
              </div>
              <MessageSquare size={15} className="text-accent" />
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

const BANNER_SWATCHES = ['#6656f5', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6', '#1f2937'];

function bannerFallbackBg(name: string, color?: string) {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) {
    return `linear-gradient(135deg, ${color}, color-mix(in oklab, ${color} 68%, #000))`;
  }
  let h = 0;
  for (const ch of name || 'discordia') h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `linear-gradient(135deg, hsl(${h} 72% 52%), hsl(${(h + 45) % 360} 68% 36%))`;
}

export function AccountModal({ onClose }: { onClose: () => void }) {
  const user = useStore(auth.store, (s) => s.user);
  const [name, setName] = useState(user?.name ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [avatar, setAvatar] = useState<string | null>(user?.avatar ?? null);
  const [banner, setBanner] = useState<string | null>(user?.banner ?? null);
  const [bannerColor, setBannerColor] = useState(user?.bannerColor ?? '');
  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!user) return null;

  const pickBanner = async () => {
    const f = await pickImageFile();
    if (!f) return;
    setMsg(null);
    try {
      setBanner(await prepareBanner(f));
    } catch (err) {
      setMsg({ kind: 'err', text: (err as Error).message });
    }
  };

  const pickAvatar = async () => {
    const f = await pickImageFile();
    if (!f) return;
    setMsg(null);
    try {
      setAvatar(await prepareAvatar(f));
    } catch (err) {
      setMsg({ kind: 'err', text: (err as Error).message });
    }
  };

  const applyBannerUrl = () => {
    const clean = bannerUrlInput.trim();
    if (!clean.startsWith('https://')) {
      setMsg({ kind: 'err', text: 'Informe um link começando com https:// (ex.: link direto de GIF ou imagem).' });
      return;
    }
    setBanner(clean);
    setBannerUrlInput('');
    setShowUrlInput(false);
    setMsg(null);
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await auth.updateProfile({ name, username, bio, avatar, banner, bannerColor });
      setMsg({ kind: 'ok', text: 'Perfil salvo!' });
    } catch (err) {
      setMsg({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await auth.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setMsg({ kind: 'ok', text: 'Senha atualizada com sucesso!' });
    } catch (err) {
      setMsg({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Minha conta e perfil" onClose={onClose}>
      <div className="space-y-6 p-6">
        {msg && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-medium ${
              msg.kind === 'ok' ? 'bg-success/15 text-success' : 'bg-danger-soft text-danger'
            }`}
          >
            {msg.text}
          </div>
        )}

        <form onSubmit={saveProfile} className="space-y-4">
          {/* Prévia ao vivo do card estilo Discord */}
          <div className="overflow-hidden rounded-2xl border border-line bg-panel-2/60">
            <div
              className="group relative h-28 w-full overflow-hidden"
              style={banner ? undefined : { background: bannerFallbackBg(name || user.name, bannerColor) }}
            >
              {banner && <img src={banner} alt="Banner" className="h-full w-full object-cover" />}
              <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/45 opacity-0 transition group-hover:opacity-100">
                <button
                  type="button"
                  onClick={() => void pickBanner()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-black/70 px-3 py-1.5 text-xs font-semibold text-white hover:bg-black/90"
                >
                  <ImagePlus size={14} /> Trocar banner (imagem ou GIF)
                </button>
                {banner && (
                  <button
                    type="button"
                    onClick={() => setBanner(null)}
                    title="Remover banner"
                    className="grid size-8 place-items-center rounded-xl bg-danger text-white hover:brightness-110"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="px-4 pb-3.5">
              <div className="flex items-end justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void pickAvatar()}
                  title="Trocar foto ou GIF de perfil"
                  className="group relative -mt-9 shrink-0 rounded-full ring-[5px] ring-panel"
                >
                  <Avatar name={name || user.name} src={avatar} size={68} />
                  <span className="absolute inset-0 grid place-items-center rounded-full bg-black/55 text-white opacity-0 transition group-hover:opacity-100">
                    <Camera size={20} />
                  </span>
                </button>
                <div className="flex flex-wrap items-center gap-1.5 pt-2">
                  <Button type="button" variant="secondary" className="h-7 px-2.5 text-[11px]" onClick={() => void pickBanner()}>
                    <ImagePlus size={12} /> Banner / GIF
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => setShowUrlInput((v) => !v)}
                  >
                    <Link2 size={12} /> Link
                  </Button>
                  {banner && (
                    <Button type="button" variant="ghost" className="h-7 px-2 text-[11px] text-danger" onClick={() => setBanner(null)}>
                      <Trash2 size={12} />
                    </Button>
                  )}
                </div>
              </div>

              <div className="mt-2">
                <div className="truncate text-sm font-bold">{name || user.name}</div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>@{username || user.username}</span>
                  <span>·</span>
                  <span className="truncate">{user.email}</span>
                  {user.emailVerified ? (
                    <span className="inline-flex items-center gap-1 text-success">
                      <CheckCircle2 size={12} /> Verificado
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const r = await auth.resendVerification();
                          setMsg({
                            kind: 'ok',
                            text: r.mailConfigured
                              ? 'E-mail de verificação reenviado!'
                              : 'Link gerado nos logs do servidor (e-mail ainda não configurado).',
                          });
                        } catch (err) {
                          setMsg({ kind: 'err', text: (err as Error).message });
                        }
                      }}
                      className="inline-flex items-center gap-1 font-semibold text-warning hover:underline"
                    >
                      <Mail size={12} /> Reenviar verificação
                    </button>
                  )}
                  {avatar && (
                    <button type="button" onClick={() => setAvatar(null)} className="text-danger hover:underline">
                      Remover foto
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {showUrlInput && (
            <div className="flex gap-2">
              <TextInput
                value={bannerUrlInput}
                onChange={(e) => setBannerUrlInput(e.target.value)}
                placeholder="Cole um link https://... de imagem ou GIF animado"
              />
              <Button type="button" variant="secondary" onClick={applyBannerUrl} className="shrink-0">
                Usar
              </Button>
            </div>
          )}

          {/* Cor do banner (usada quando não há imagem/GIF) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold tracking-wide text-muted uppercase">Cor do banner</span>
            <div className="flex items-center gap-1.5">
              {BANNER_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setBannerColor(c)}
                  title={c}
                  className={`size-6 rounded-full border-2 transition ${
                    bannerColor === c ? 'scale-110 border-fg' : 'border-transparent hover:scale-105'
                  }`}
                  style={{ background: c }}
                />
              ))}
              <label
                title="Escolher outra cor"
                className="relative grid size-6 cursor-pointer place-items-center overflow-hidden rounded-full border border-line bg-panel-2 text-[10px] font-bold text-muted"
              >
                +
                <input
                  type="color"
                  value={bannerColor || '#6656f5'}
                  onChange={(e) => setBannerColor(e.target.value)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Nome">
              <TextInput required maxLength={32} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Usuário (@)">
              <TextInput
                required
                maxLength={24}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))}
              />
            </Field>
          </div>
          <Field label="Sobre mim (bio)">
            <TextInput maxLength={160} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Uma frase curta sobre você" />
          </Field>
          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : 'Salvar perfil'}
          </Button>
        </form>

        <form onSubmit={savePassword} className="space-y-3 border-t border-line pt-5">
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <KeyRound size={15} className="text-accent" />
            {user.hasPassword ? 'Alterar senha' : 'Definir uma senha para entrar por e-mail'}
          </div>
          {user.hasPassword && (
            <Field label="Senha atual">
              <TextInput
                required
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>
          )}
          <Field label="Nova senha">
            <TextInput
              required
              minLength={6}
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
            />
          </Field>
          <Button type="submit" variant="secondary" className="w-full" disabled={busy || newPassword.length < 6}>
            {user.hasPassword ? 'Atualizar senha' : 'Definir senha'}
          </Button>
        </form>

        <div className="border-t border-line pt-4">
          <Button
            variant="danger"
            className="w-full"
            onClick={async () => {
              onClose();
              await auth.logout();
            }}
          >
            <LogOut size={15} /> Sair da conta
          </Button>
        </div>
      </div>
    </Modal>
  );
}
