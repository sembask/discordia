import { Component, useEffect, useState, type ReactNode } from 'react';
import { Loader2, WifiOff, X } from 'lucide-react';
import { auth } from './lib/auth';
import { call } from './lib/call';
import { hotkeys } from './lib/hotkeys';
import { bot } from './lib/bot';
import { music } from './lib/music';
import { roomFromLink } from './lib/settings';
import { social } from './lib/social';
import { useStore } from './lib/store';
import { AuthScreen } from './components/AuthScreen';
import { Home } from './components/Home';
import { MusicPlayerHost } from './components/MusicPlayerHost';
import { RightPanel, type PanelTab } from './components/RightPanel';
import { ScreenPicker } from './components/ScreenPicker';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { Stage } from './components/Stage';
import { TitleBar } from './components/TitleBar';
import { Workspace } from './components/Workspace';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="grid flex-1 place-items-center bg-bg p-6 text-center">
          <div className="max-w-md space-y-3 rounded-2xl border border-line bg-panel p-6 shadow-soft">
            <h2 className="text-lg font-bold">Ops! Algo deu errado na tela.</h2>
            <p className="text-sm text-muted">{this.state.error.message}</p>
            <button
              onClick={() => location.reload()}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:brightness-110"
            >
              Recarregar
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const authReady = useStore(auth.store, (s) => s.ready);
  const user = useStore(auth.store, (s) => s.user);
  const resetToken = useStore(auth.store, (s) => s.resetToken);
  const status = useStore(call.store, (s) => s.status);
  const room = useStore(call.store, (s) => s.room);
  const roomLabel = useStore(call.store, (s) => s.roomLabel);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Link de sala rápida (?sala=...) abre direto no modo convidado se não estiver logado.
  const [guestMode, setGuestMode] = useState(() => !!roomFromLink());

  useEffect(() => {
    void auth.init();
  }, []);

  // Se já estiver logado e abriu ?sala=..., leva pra aba de sala rápida dentro do Workspace.
  useEffect(() => {
    if (user && roomFromLink()) {
      social.openQuickRoom();
    }
  }, [user]);

  const inRoom = status === 'connected' || status === 'reconnecting' || (status === 'connecting' && !!room);
  const centerLabel =
    inRoom && (roomLabel || room) ? <span className="truncate font-medium">{roomLabel ? roomLabel : `#${room}`}</span> : null;

  return (
    <div className="flex h-full flex-col">
      <TitleBar onSettings={() => setSettingsOpen(true)} center={centerLabel} />
      <ErrorBoundary>
        {!authReady ? (
          <div className="grid flex-1 place-items-center bg-bg">
            <Loader2 className="animate-spin text-accent" size={28} />
          </div>
        ) : resetToken ? (
          <AuthScreen onGuest={() => { auth.clearResetToken(); setGuestMode(true); }} onSettings={() => setSettingsOpen(true)} />
        ) : user ? (
          <Workspace onSettings={() => setSettingsOpen(true)} />
        ) : inRoom ? (
          <Room onSettings={() => setSettingsOpen(true)} />
        ) : guestMode ? (
          <Home onSettings={() => setSettingsOpen(true)} onBackToAuth={() => setGuestMode(false)} />
        ) : (
          <AuthScreen onGuest={() => setGuestMode(true)} onSettings={() => setSettingsOpen(true)} />
        )}
      </ErrorBoundary>
      {status === 'connecting' && !room && !user && <ConnectingOverlay />}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

const wide = () => window.matchMedia('(min-width: 1024px)').matches;

function Room({ onSettings }: { onSettings: () => void }) {
  const [panel, setPanel] = useState<PanelTab | null>(() => (wide() ? 'chat' : null));
  // Clicar na aba que já está aberta fecha o painel.
  const togglePanel = (tab: PanelTab) => setPanel((cur) => (cur === tab ? null : tab));
  const [people, setPeople] = useState(false);
  const [picker, setPicker] = useState(false);
  const status = useStore(call.store, (s) => s.status);
  const error = useStore(call.store, (s) => s.error);

  // Teclas de atalho (configuráveis em Configurações → Atalhos).
  useEffect(() => {
    const offs = [
      hotkeys.on('toggleMute', () => call.toggleMute()),
      hotkeys.on('toggleDeafen', () => call.toggleDeafen()),
      hotkeys.on('pushToTalk', (phase) => call.setPushToTalk(phase === 'down')),
      hotkeys.on('pushToMute', (phase) => call.setPushToMute(phase === 'down')),
      hotkeys.on('toggleScreen', () => {
        if (call.store.get().localScreen) call.stopScreen();
        else setPicker((open) => !open);
      }),
      hotkeys.on('toggleChat', () => togglePanel('chat')),
      hotkeys.on('musicPlayPause', () => music.togglePlay()),
      hotkeys.on('musicSkip', () => music.op('skip')),
      hotkeys.on('botListen', () => bot.press()),
    ];
    return () => {
      for (const off of offs) off();
      call.setPushToTalk(false);
      call.setPushToMute(false);
    };
  }, []);

  return (
    <div className="relative flex min-h-0 flex-1">
      {/* Tela larga: barra lateral fixa. Celular: gaveta que abre por cima. */}
      <div className={people ? 'absolute inset-0 z-30 flex lg:static lg:z-auto' : 'hidden lg:flex'}>
        <Sidebar onSettings={onSettings} />
        {people && <div className="flex-1 bg-black/40 lg:hidden" onClick={() => setPeople(false)} />}
      </div>
      <Stage panel={panel} onPanel={togglePanel} onShare={() => setPicker(true)} onPeople={() => setPeople(true)} />
      {panel && <RightPanel tab={panel} onTab={setPanel} onClose={() => setPanel(null)} />}
      <MusicPlayerHost />
      {picker && <ScreenPicker onClose={() => setPicker(false)} />}

      {status === 'reconnecting' && (
        <div className="animate-pop absolute top-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full bg-warning px-4 py-2 text-sm font-semibold text-black shadow-soft">
          <WifiOff size={15} /> Conexão caiu — reconectando…
        </div>
      )}
      {error && (
        <div className="animate-pop absolute bottom-24 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-danger px-4 py-2.5 text-sm font-medium text-white shadow-soft">
          {error}
          <button onClick={() => call.clearError()} title="Fechar">
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

function ConnectingOverlay() {
  return (
    <div className="animate-fade fixed inset-0 top-10 z-40 grid place-items-center bg-bg/70 backdrop-blur-sm">
      <div className="flex flex-col items-center gap-3 text-muted">
        <Loader2 className="animate-spin text-accent" size={28} />
        <span className="text-sm font-medium">Entrando na sala…</span>
        <button onClick={() => call.leave()} className="text-xs underline-offset-2 hover:underline">
          Cancelar
        </button>
      </div>
    </div>
  );
}
