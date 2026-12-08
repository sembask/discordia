import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  MessageSquare,
  MonitorUp,
  Server,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { auth } from '../lib/auth';
import { isWeb, settings } from '../lib/settings';
import { useStore } from '../lib/store';
import { Button, Field, Segmented, TextInput } from './ui';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden>
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76Z"
      />
    </svg>
  );
}

export function AuthScreen({
  onGuest,
  onSettings,
}: {
  onGuest: () => void;
  onSettings: () => void;
}) {
  const config = useStore(auth.store, (s) => s.config);
  const resetToken = useStore(auth.store, (s) => s.resetToken);
  const notice = useStore(auth.store, (s) => s.notice);
  const pendingInvite = useStore(auth.store, (s) => s.pendingInvite);
  const googlePolling = useStore(auth.store, (s) => s.googlePolling);
  const serverUrl = useStore(settings, (s) => s.serverUrl);

  const [mode, setMode] = useState<Mode>(() => (resetToken ? 'reset' : 'login'));
  const [loginId, setLoginId] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (resetToken) setMode('reset');
  }, [resetToken]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setInfo(null);
    auth.clearNotice();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        await auth.login(loginId, password);
      } else if (mode === 'register') {
        if (password !== confirm) throw new Error('As senhas não conferem.');
        await auth.register({ email, username, name: name || username, password });
      } else if (mode === 'forgot') {
        const res = await auth.forgotPassword(email);
        setInfo(
          res.mailConfigured
            ? 'Se este e-mail estiver cadastrado, enviamos um link para redefinir sua senha. Confira também a caixa de spam.'
            : 'Pedido registrado. O envio de e-mail ainda não foi configurado no servidor (em modo dev o link aparece nos logs do servidor).',
        );
      } else if (mode === 'reset') {
        if (!resetToken) throw new Error('Link de recuperação inválido.');
        if (password !== confirm) throw new Error('As senhas não conferem.');
        await auth.resetPassword(resetToken, password);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-grid relative flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6 sm:p-8">
      <div className="pointer-events-none absolute -top-40 left-1/2 size-[640px] -translate-x-1/2 rounded-full bg-accent/20 blur-[120px]" />

      <div className="relative grid w-full max-w-5xl items-center gap-12 lg:grid-cols-[1.08fr_1fr]">
        <section className="hidden lg:block">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1 text-xs font-semibold text-muted">
            <Sparkles size={13} className="text-accent" /> Servidores, DMs, voz cristalina e tela em 4K
          </span>
          <h1 className="mt-5 text-5xl leading-[1.05] font-extrabold tracking-tight">
            Sua galera.
            <br />
            <span className="bg-gradient-to-r from-accent to-accent-2 bg-clip-text text-transparent">Seu servidor.</span>
          </h1>
          <p className="mt-5 max-w-md text-lg text-muted">
            Crie servidores com canais de texto e voz, mande mensagens diretas pros amigos e compartilhe tela em 4K a 60 fps.
          </p>
          <ul className="mt-8 space-y-3 text-sm">
            <Feature icon={<Users size={18} />} title="Servidores e canais" text="Canais de texto persistidos e canais de voz com link de convite." />
            <Feature icon={<MessageSquare size={18} />} title="Chat direto e amigos" text="Converse em tempo real com qualquer usuário, envie imagens e arquivos." />
            <Feature icon={<AudioLines size={18} />} title="Voz P2P e música sincronizada" text="Opus 48 kHz com supressão de ruído por IA e fila do YouTube." />
            <Feature icon={<MonitorUp size={18} />} title="Tela em até 4K 60 fps" text="Transmissão direta criptografada com AV1, VP9 ou H.264." />
          </ul>
        </section>

        <section className="animate-pop rounded-3xl border border-line bg-panel p-7 shadow-soft">
          {pendingInvite && (
            <div className="mb-4 rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-xs font-medium text-accent">
              Você abriu um convite de servidor (<span className="font-mono font-bold">{pendingInvite}</span>). Entre ou crie sua conta pra aceitar!
            </div>
          )}

          {notice && (
            <div
              className={`mb-4 flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium ${
                notice.kind === 'ok' ? 'bg-success/15 text-success' : 'bg-danger-soft text-danger'
              }`}
            >
              {notice.kind === 'ok' && <CheckCircle2 size={16} className="shrink-0" />}
              <span>{notice.text}</span>
            </div>
          )}

          {(mode === 'login' || mode === 'register') && (
            <div className="mb-5">
              <Segmented
                value={mode}
                onChange={(v) => switchMode(v)}
                options={[
                  { value: 'login', label: 'Entrar' },
                  { value: 'register', label: 'Criar conta' },
                ]}
              />
            </div>
          )}

          {mode === 'forgot' && (
            <div className="mb-5">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-fg"
              >
                <ArrowLeft size={14} /> Voltar para o login
              </button>
              <h2 className="text-xl font-bold">Recuperar senha</h2>
              <p className="mt-1 text-sm text-muted">Digite o e-mail da sua conta pra receber o link de redefinição.</p>
            </div>
          )}

          {mode === 'reset' && (
            <div className="mb-5">
              <h2 className="text-xl font-bold">Criar nova senha</h2>
              <p className="mt-1 text-sm text-muted">Escolha uma nova senha para sua conta do Discordia.</p>
            </div>
          )}

          <form onSubmit={submit} className="space-y-4">
            {mode === 'login' && (
              <>
                <Field label="E-mail ou @usuário">
                  <TextInput
                    autoFocus
                    required
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    placeholder="voce@email.com ou @usuario"
                    autoComplete="username"
                  />
                </Field>
                <Field label="Senha">
                  <TextInput
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                  />
                </Field>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-semibold text-accent hover:underline"
                  >
                    Esqueci minha senha
                  </button>
                </div>
              </>
            )}

            {mode === 'register' && (
              <>
                <Field label="E-mail">
                  <TextInput
                    autoFocus
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@email.com"
                    autoComplete="email"
                  />
                </Field>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Usuário (@)" hint="3–24 letras, números, . ou _">
                    <TextInput
                      required
                      value={username}
                      maxLength={24}
                      onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))}
                      placeholder="seu.nome"
                      autoComplete="username"
                    />
                  </Field>
                  <Field label="Nome de exibição">
                    <TextInput
                      required
                      value={name}
                      maxLength={32}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Como te chamam"
                      autoComplete="name"
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Senha" hint="Mínimo 6 caracteres">
                    <TextInput
                      required
                      minLength={6}
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="new-password"
                    />
                  </Field>
                  <Field label="Confirmar senha">
                    <TextInput
                      required
                      minLength={6}
                      type="password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="new-password"
                    />
                  </Field>
                </div>
              </>
            )}

            {mode === 'forgot' && (
              <Field label="E-mail cadastrado">
                <TextInput
                  autoFocus
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="voce@email.com"
                  autoComplete="email"
                />
              </Field>
            )}

            {mode === 'reset' && (
              <>
                <Field label="Nova senha" hint="Mínimo 6 caracteres">
                  <TextInput
                    autoFocus
                    required
                    minLength={6}
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                  />
                </Field>
                <Field label="Confirmar nova senha">
                  <TextInput
                    required
                    minLength={6}
                    type="password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                  />
                </Field>
              </>
            )}

            {error && <div className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger">{error}</div>}
            {info && (
              <div className="flex items-start gap-2 rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent">
                <Mail size={16} className="mt-0.5 shrink-0" />
                <span>{info}</span>
              </div>
            )}

            <Button type="submit" variant="primary" className="h-11 w-full text-base" disabled={busy}>
              {busy ? (
                <Loader2 size={18} className="animate-spin" />
              ) : mode === 'login' ? (
                <>
                  Entrar <ArrowRight size={17} />
                </>
              ) : mode === 'register' ? (
                <>
                  Criar conta <ArrowRight size={17} />
                </>
              ) : mode === 'forgot' ? (
                <>
                  Enviar link de recuperação <Mail size={16} />
                </>
              ) : (
                <>
                  Salvar nova senha <KeyRound size={16} />
                </>
              )}
            </Button>
          </form>

          {(mode === 'login' || mode === 'register') && config.google && (
            <>
              <div className="my-4 flex items-center gap-3 text-xs text-faint">
                <div className="h-px flex-1 bg-line" />
                ou
                <div className="h-px flex-1 bg-line" />
              </div>
              {googlePolling ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-panel-2 px-4 py-2.5 text-xs text-muted">
                  <span className="flex items-center gap-2">
                    <Loader2 size={15} className="animate-spin text-accent" /> Conclua o login no navegador…
                  </span>
                  <button
                    type="button"
                    onClick={() => auth.stopGooglePoll()}
                    className="font-semibold text-danger hover:underline"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <Button type="button" variant="secondary" className="h-11 w-full" onClick={() => auth.startGoogleLogin()}>
                  <GoogleIcon /> Continuar com Google
                </Button>
              )}
            </>
          )}

          <div className="mt-5 border-t border-line pt-4">
            <button
              type="button"
              onClick={onGuest}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line px-3 py-2.5 text-sm font-medium text-muted transition hover:border-accent hover:text-fg"
            >
              <Zap size={15} className="text-accent" /> Entrar numa sala rápida sem conta
            </button>
          </div>

          {!isWeb && (
            <button
              type="button"
              onClick={onSettings}
              className="mt-4 flex w-full items-center gap-2 truncate text-xs text-faint transition-colors hover:text-muted"
              title="Trocar servidor"
            >
              <Server size={13} className="shrink-0" />
              <span className="truncate">{serverUrl}</span>
            </button>
          )}
        </section>
      </div>
    </div>
  );
}

function Feature({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">{icon}</span>
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="text-muted">{text}</span>
      </span>
    </li>
  );
}
