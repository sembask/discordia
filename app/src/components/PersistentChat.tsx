import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Hash,
  Loader2,
  Menu,
  Paperclip,
  Phone,
  SendHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { uploadAuthedFile } from '../lib/api';
import { auth } from '../lib/auth';
import { pickFiles, prepareChatImage } from '../lib/image';
import { social, type DmThread, type PersistentMessage, type ServerChannel, type ServerSummary } from '../lib/social';
import { useStore } from '../lib/store';
import { FileCard, UploadRow, type PendingUpload } from './FileCard';
import { Avatar, IconButton, cx } from './ui';

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;
const INLINE_IMAGE = /^image\/(png|jpeg|webp|gif|avif|bmp)$/;
const GROUP_MS = 5 * 60_000;
let uploadSeq = 0;

function linkify(text: string): ReactNode[] {
  return text.split(URL_RE).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer" className="text-accent underline-offset-2 hover:underline">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

function formatTime(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const hhmm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return hhmm;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hhmm}`;
}

function filesOf(list: DataTransferItemList | FileList | null | undefined): File[] {
  if (!list) return [];
  const out: File[] = [];
  for (const item of Array.from(list as ArrayLike<DataTransferItem | File>)) {
    const file = item instanceof File ? item : item.kind === 'file' ? item.getAsFile() : null;
    if (file) out.push(file);
  }
  return out;
}

function isGrouped(prev: PersistentMessage | undefined, m: PersistentMessage) {
  return !!prev && prev.authorId === m.authorId && m.createdAt - prev.createdAt < GROUP_MS;
}

const EMPTY_MESSAGES: PersistentMessage[] = [];

export function PersistentChat({
  kind,
  server,
  channel,
  dm,
  showMembers,
  onToggleMembers,
  onOpenNav,
}: {
  kind: 'channel' | 'dm';
  server?: ServerSummary;
  channel?: ServerChannel;
  dm?: DmThread;
  showMembers?: boolean;
  onToggleMembers?: () => void;
  onOpenNav: () => void;
}) {
  const me = useStore(auth.store, (s) => s.user);
  const targetId = kind === 'channel' ? (channel?.id ?? '') : (dm?.id ?? '');
  const messages = useStore(social.store, (s) =>
    kind === 'channel' ? (s.channelMessages[targetId] ?? EMPTY_MESSAGES) : (s.dmMessages[targetId] ?? EMPTY_MESSAGES),
  );
  const hasMore = useStore(social.store, (s) =>
    kind === 'channel' ? !!s.channelHasMore[targetId] : !!s.dmHasMore[targetId],
  );
  const onlineUsers = useStore(social.store, (s) => s.onlineUsers);

  const [text, setText] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [busyImg, setBusyImg] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [uploads, setUploads] = useState<PendingUpload[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastIdRef = useRef<string | null>(null);

  useEffect(() => {
    setError(null);
    setText('');
    setImage(null);
    lastIdRef.current = null;
    inputRef.current?.focus();
  }, [kind, targetId]);

  useEffect(() => {
    const last = messages[messages.length - 1]?.id ?? null;
    if (last && last !== lastIdRef.current) {
      lastIdRef.current = last;
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const canModerate = kind === 'channel' && (server?.role === 'owner' || server?.role === 'admin');
  const dmOnline = dm ? !!onlineUsers[dm.user.id] || !!dm.user.online : false;

  const patchUpload = (key: number, patch: Partial<PendingUpload>) =>
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...patch } : u)));

  const uploadFile = (file: File) => {
    const key = ++uploadSeq;
    const job = uploadAuthedFile(file, (progress) => patchUpload(key, { progress }));
    setUploads((list) => [...list, { key, name: file.name, size: file.size, progress: 0, error: null, abort: job.abort }]);
    job.promise.then(
      async (sent) => {
        try {
          if (kind === 'channel') await social.sendChannelMessage(targetId, { text: '', fileId: sent.id });
          else await social.sendDmMessage(targetId, { text: '', fileId: sent.id });
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setUploads((list) => list.filter((u) => u.key !== key));
        }
      },
      (err: Error) => {
        if (err.message === 'cancelado') setUploads((list) => list.filter((u) => u.key !== key));
        else patchUpload(key, { error: err.message });
      },
    );
  };

  const attachImage = async (file: File) => {
    setBusyImg(true);
    setError(null);
    try {
      setImage(await prepareChatImage(file));
      inputRef.current?.focus();
    } catch {
      uploadFile(file);
    } finally {
      setBusyImg(false);
    }
  };

  const attach = (files: File[]) => {
    let taken = !!image || busyImg;
    for (const f of files) {
      if (!taken && INLINE_IMAGE.test(f.type)) {
        taken = true;
        void attachImage(f);
      } else {
        uploadFile(f);
      }
    }
  };

  const send = async () => {
    if ((!text.trim() && !image) || sending || !targetId) return;
    setSending(true);
    setError(null);
    const body = { text: text.trim(), image };
    setText('');
    setImage(null);
    try {
      if (kind === 'channel') await social.sendChannelMessage(targetId, body);
      else await social.sendDmMessage(targetId, body);
    } catch (err) {
      setText(body.text);
      setImage(body.image);
      setError((err as Error).message);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const loadOlder = async () => {
    const oldest = messages[0]?.createdAt;
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      if (kind === 'channel') await social.loadChannelMessages(targetId, oldest);
      else await social.loadDmMessages(targetId, oldest);
    } finally {
      setLoadingOlder(false);
    }
  };

  const removeMsg = async (id: string) => {
    try {
      if (kind === 'channel') await social.deleteChannelMessage(id);
      else await social.deleteDmMessage(id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const placeholder = kind === 'channel' ? `Conversar em #${channel?.name ?? ''}` : `Mensagem para @${dm?.user.username ?? ''}`;

  return (
    <main
      className="relative flex min-w-0 flex-1 flex-col bg-bg"
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        attach(filesOf(e.dataTransfer.files));
      }}
    >
      {/* Cabeçalho */}
      <div className="flex h-13 shrink-0 items-center gap-2.5 border-b border-line bg-panel px-4">
        <button
          onClick={onOpenNav}
          title="Abrir menu"
          className="grid size-8 place-items-center rounded-lg text-muted hover:bg-hover hover:text-fg lg:hidden"
        >
          <Menu size={18} />
        </button>

        {kind === 'channel' && channel ? (
          <>
            <Hash size={19} className="shrink-0 text-muted" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold">{channel.name}</div>
            </div>
            {onToggleMembers && (
              <IconButton label="Membros do servidor" active={showMembers} onClick={onToggleMembers} className="size-8">
                <Users size={16} />
              </IconButton>
            )}
          </>
        ) : dm ? (
          <>
            <button
              type="button"
              onClick={() => social.openProfileCard(dm.user.id, dm.user)}
              title={`Ver perfil de ${dm.user.name}`}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition hover:bg-hover"
            >
              <div className="relative shrink-0">
                <Avatar name={dm.user.name} src={dm.user.avatar} size={28} />
                <span
                  className={cx(
                    'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-panel',
                    dmOnline ? 'bg-success' : 'bg-faint',
                  )}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold">{dm.user.name}</div>
                <div className="truncate text-[11px] text-muted">
                  @{dm.user.username} · {dmOnline ? 'Online' : 'Offline'}
                </div>
              </div>
            </button>
            <IconButton
              label={`Iniciar chamada de voz com ${dm.user.name}`}
              onClick={() => void social.joinDmCall(dm)}
              className="size-8"
            >
              <Phone size={16} />
            </IconButton>
          </>
        ) : null}
      </div>

      {/* Lista de mensagens */}
      <div ref={listRef} className="selectable relative min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {hasMore && (
          <div className="mb-4 flex justify-center">
            <button
              onClick={loadOlder}
              disabled={loadingOlder}
              className="rounded-xl border border-line bg-panel px-4 py-1.5 text-xs font-semibold text-muted transition hover:border-accent hover:text-fg disabled:opacity-50"
            >
              {loadingOlder ? 'Carregando…' : 'Carregar mensagens anteriores'}
            </button>
          </div>
        )}

        {messages.length === 0 && (
          <div className="mx-auto mt-14 max-w-md text-center">
            {kind === 'channel' ? (
              <div className="mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent">
                <Hash size={26} />
              </div>
            ) : dm ? (
              <button
                type="button"
                onClick={() => social.openProfileCard(dm.user.id, dm.user)}
                title={`Ver perfil de ${dm.user.name}`}
                className="mx-auto mb-3 block rounded-full transition hover:opacity-90"
              >
                <Avatar name={dm.user.name} src={dm.user.avatar} size={56} />
              </button>
            ) : null}
            <h3 className="text-lg font-bold">
              {kind === 'channel' ? `Bem-vindo a #${channel?.name}` : dm?.user.name}
            </h3>
            <p className="mt-1 text-sm text-muted">
              {kind === 'channel'
                ? 'Este é o começo do histórico deste canal. Mande a primeira mensagem!'
                : `Início da sua conversa direta com @${dm?.user.username}.`}
            </p>
          </div>
        )}

        {messages.map((m, i) => {
          const grouped = isGrouped(messages[i - 1], m);
          const mine = m.authorId === me?.id;
          const canDelete = mine || canModerate;
          return (
            <div
              key={m.id}
              className={cx(
                'group relative flex gap-3 rounded-xl px-2 transition-colors hover:bg-hover/40',
                grouped ? 'py-0.5' : 'mt-3 py-1',
              )}
            >
              <div className="w-9 shrink-0">
                {!grouped && (
                  <button
                    type="button"
                    onClick={() => social.openProfileCard(m.authorId, m.author)}
                    title={`Ver perfil de ${m.author.name}`}
                    className="cursor-pointer rounded-full transition hover:opacity-85"
                  >
                    <Avatar name={m.author.name} src={m.author.avatar} size={36} />
                  </button>
                )}
              </div>
              <div className="min-w-0 flex-1">
                {!grouped && (
                  <div className="flex items-baseline gap-2">
                    <button
                      type="button"
                      onClick={() => social.openProfileCard(m.authorId, m.author)}
                      className={cx('cursor-pointer text-sm font-semibold hover:underline', mine && 'text-accent')}
                    >
                      {m.author.name}
                    </button>
                    <span className="text-[11px] text-faint">@{m.author.username}</span>
                    <span className="text-[11px] text-faint">{formatTime(m.createdAt)}</span>
                  </div>
                )}
                {m.text && <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-fg/95">{linkify(m.text)}</p>}
                {m.image && (
                  <button onClick={() => setZoom(m.image!)} className="mt-1.5 block cursor-zoom-in" title="Ampliar">
                    <img src={m.image} alt="Imagem" className="max-h-72 max-w-full rounded-xl border border-line object-contain" />
                  </button>
                )}
                {m.file && <FileCard file={m.file} onZoom={setZoom} onLoad={() => {}} />}
              </div>
              {canDelete && (
                <button
                  onClick={() => void removeMsg(m.id)}
                  title="Apagar mensagem"
                  className="absolute -top-2 right-2 hidden size-7 place-items-center rounded-lg border border-line bg-elev text-muted shadow-sm hover:border-danger hover:text-danger group-hover:grid"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Caixa de envio */}
      <div className="border-t border-line bg-panel px-4 py-3">
        {uploads.map((up) => (
          <UploadRow key={up.key} up={up} onDismiss={() => setUploads((list) => list.filter((u) => u.key !== up.key))} />
        ))}
        {(image || busyImg) && (
          <div className="relative mb-2 inline-block">
            {image ? (
              <img src={image} alt="Prévia" className="max-h-32 rounded-xl border border-line" />
            ) : (
              <div className="grid size-20 place-items-center rounded-xl border border-line bg-panel-2 text-muted">
                <Loader2 size={18} className="animate-spin" />
              </div>
            )}
            {image && (
              <button
                onClick={() => setImage(null)}
                title="Remover imagem"
                className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full bg-danger text-white shadow"
              >
                <X size={13} />
              </button>
            )}
          </div>
        )}
        {error && <div className="mb-2 rounded-lg bg-danger-soft px-3 py-2 text-xs font-medium text-danger">{error}</div>}
        <div className="flex items-end gap-1.5 rounded-2xl border border-line bg-panel-2 p-1.5 focus-within:border-accent">
          <button
            onClick={async () => attach(await pickFiles())}
            title="Enviar imagem ou arquivo (Ctrl+V ou arraste aqui)"
            aria-label="Anexar"
            className="grid size-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-hover hover:text-fg"
          >
            <Paperclip size={18} />
          </button>
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            maxLength={2000}
            placeholder={image ? 'Legenda (opcional)' : placeholder}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const pasted = filesOf(e.clipboardData.items);
              if (pasted.length) {
                e.preventDefault();
                attach(pasted);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            className="max-h-36 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 text-sm text-fg outline-none placeholder:text-faint"
          />
          <button
            onClick={() => void send()}
            disabled={(!text.trim() && !image) || busyImg || sending}
            title="Enviar (Enter)"
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-white transition hover:brightness-110 disabled:opacity-30"
          >
            <SendHorizontal size={16} />
          </button>
        </div>
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-accent-soft/90 text-sm font-semibold text-accent">
          Solte pra enviar (imagens e arquivos)
        </div>
      )}

      {zoom && (
        <div className="animate-fade fixed inset-0 z-50 grid cursor-zoom-out place-items-center bg-black/85 p-6" onClick={() => setZoom(null)}>
          <img src={zoom} alt="" className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
        </div>
      )}
    </main>
  );
}
