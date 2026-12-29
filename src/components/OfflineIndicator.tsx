import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[76px] md:bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-50 sm:max-w-sm rounded-xl bg-slate-900 text-white px-4 py-3 shadow-lg flex items-center gap-2.5 text-xs font-medium"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>Sin conexión — los cambios se sincronizarán al volver internet.</span>
    </div>
  );
}
