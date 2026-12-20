import { Volume2, VolumeX } from 'lucide-react';
import { call } from '../lib/call';
import { settings } from '../lib/settings';
import { useStore } from '../lib/store';

/** Volume de uma pessoa da chamada, só pra mim (0 a 200%). Fica salvo pelo nome. */
export function PeerVolume({ peerId, name }: { peerId: string; name: string }) {
  const volume = useStore(settings, (s) => s.userVolumes[name] ?? 1);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs font-semibold text-muted">
        <button
          type="button"
          onClick={() => call.setUserVolume(peerId, volume > 0 ? 0 : 1)}
          title={volume > 0 ? 'Silenciar pra mim' : 'Voltar a ouvir'}
          className="flex items-center gap-1.5 hover:text-fg"
        >
          {volume > 0 ? <Volume2 size={13} /> : <VolumeX size={13} className="text-danger" />} Volume
        </button>
        <button
          type="button"
          onClick={() => call.setUserVolume(peerId, 1)}
          title="Voltar pra 100%"
          className="tabular-nums hover:text-fg"
        >
          {Math.round(volume * 100)}%
        </button>
      </div>
      <input
        type="range"
        min={0}
        max={2}
        step={0.01}
        value={volume}
        onChange={(e) => call.setUserVolume(peerId, Number(e.target.value))}
        className="w-full"
      />
    </div>
  );
}
