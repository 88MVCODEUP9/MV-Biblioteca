import { useEffect, useState, useSyncExternalStore } from 'react';
import { cancel, download, remove, snapshot, subscribe } from '@/lib/offlineBooks';

export function OfflineButton({ id, url, title }: { id: string; url: string; title: string }) {
  const s = useSyncExternalStore(subscribe, snapshot)[id] ?? {};
  const busy = s.progress !== undefined;
  // Confirmação no próprio botão: nem todo WebView mostra window.confirm().
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);
  const label = busy ? `Baixando${s.progress! >= 0 ? ` ${s.progress}%` : '…'} ✕`
    : s.saved ? (confirming ? 'Toque de novo para remover' : '✓ Baixado · Remover') : s.error ? `${s.error} · Tentar de novo` : 'Baixar para ler offline';
  const act = () => {
    if (busy) cancel(id);
    else if (!s.saved) void download(id, url, title);
    else if (!confirming) setConfirming(true);
    else { setConfirming(false); void remove(id); }
  };
  return (
    <button type="button" onClick={act} aria-label={`${label}: ${title}, dentro do app`}
      className="min-h-10 px-3 rounded-lg text-xs border border-[var(--border)] bg-[var(--bg-3)] text-[var(--gold)]">
      {label}
    </button>
  );
}
