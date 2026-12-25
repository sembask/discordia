import { Bot as BotIcon, Loader2, Mic, X } from 'lucide-react';
import { bot, type BotState } from '../lib/bot';
import { bindingLabel } from '../lib/hotkeys';
import { settings } from '../lib/settings';
import { useStore } from '../lib/store';
import { IconButton, cx } from './ui';

function statusText(s: BotState): string | null {
  if (s.capturing) return 'Te ouvindo…';
  if (s.phase === 'listening') return `Ouvindo ${s.by?.name ?? 'alguém'}…`;
  if (s.phase === 'thinking') return 'Pensando…';
  if (s.phase === 'speaking') return 'Falando…';
  return null;
}

/** O que o clique faz agora, com a tecla de atalho. */
function useHint(): string {
  const s = useStore(bot.store, (x) => x);
  const key = useStore(settings, (x) => x.hotkeys.botListen);
  if (!s.canAsk) return `Entre com uma conta pra falar com o ${s.name}`;
  return `${s.capturing ? 'Mandar pergunta' : `Falar com o ${s.name}`}${key ? ` (${bindingLabel(key)})` : ''}`;
}

/** O bot junto das pessoas da sala: clicar nele faz ele ouvir. */
export function BotTile() {
  const s = useStore(bot.store, (x) => x);
  const hint = useHint();
  if (!s.name) return null;
  const listening = s.capturing || s.phase === 'listening';
  return (
    <div className="animate-pop relative flex w-28 flex-col items-center">
      <button
        type="button"
        onClick={() => bot.press()}
        title={hint}
        aria-label={hint}
        className="flex w-full flex-col items-center gap-2.5 rounded-2xl p-1.5 transition-colors hover:bg-hover"
      >
        <span className="relative">
          <span
            className={cx(
              'grid size-[84px] place-items-center rounded-full bg-gradient-to-br from-accent to-accent-2 text-white transition-shadow',
              s.phase === 'speaking' && 'speaking',
              listening && 'shadow-[0_0_0_4px_var(--danger)]',
            )}
          >
            <BotIcon size={38} />
          </span>
          {(listening || s.phase === 'thinking') && (
            <span
              className={cx(
                'absolute -right-1 -bottom-1 grid size-7 place-items-center rounded-full border-2 border-stage text-white',
                listening ? 'animate-pulse bg-danger' : 'bg-accent',
              )}
            >
              {listening ? <Mic size={13} /> : <Loader2 size={13} className="animate-spin" />}
            </span>
          )}
        </span>
        <span className="w-full truncate text-center text-sm font-semibold">{s.name}</span>
        <span className="-mt-2 w-full truncate text-center text-[11px] text-muted">{statusText(s) ?? 'Clique pra falar'}</span>
      </button>
    </div>
  );
}

/** Botão na barra de baixo (aparece também quando tem tela aberta). */
export function BotButton() {
  const s = useStore(bot.store, (x) => x);
  const hint = useHint();
  if (!s.name) return null;
  const busy = s.phase === 'thinking' || s.phase === 'speaking';
  return (
    <IconButton label={hint} danger={s.capturing} active={!s.capturing && busy} onClick={() => bot.press()} className="size-11">
      <BotIcon size={19} className={s.capturing ? 'animate-pulse' : undefined} />
    </IconButton>
  );
}

/** Aviso em cima da barra: todo mundo vê quando o bot está ouvindo, e quem. */
export function BotStatus() {
  const s = useStore(bot.store, (x) => x);
  const text = s.error ?? statusText(s);
  if (!s.name || !text) return null;
  const listening = !s.error && (s.capturing || s.phase === 'listening');
  return (
    <div className="pointer-events-none relative z-40 flex shrink-0 justify-center px-3 pb-2" role="status">
      <div className="animate-pop pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-semibold shadow-soft">
        <span className={cx('size-2 shrink-0 rounded-full', listening ? 'animate-pulse bg-danger' : s.error ? 'bg-warning' : 'bg-accent')} />
        <span className="min-w-0 truncate">
          {s.name}: {text}
        </span>
        {s.capturing && (
          <button onClick={() => bot.cancel()} title="Cancelar" aria-label="Cancelar" className="shrink-0 text-muted hover:text-fg">
            <X size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
