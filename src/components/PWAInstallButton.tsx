import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'inline' | 'card';
  onInstalled?: () => void;
}

export function PWAInstallButton({
  variant = 'inline',
  onInstalled,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (!isInstallable && !isIOS) {
    return null;
  }

  async function handleAction() {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        onInstalled?.();
      }
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  }

  return (
    <>
      {variant === 'card' ? (
        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900">
                Instalá Fliga en tu celular
              </h2>
              <p className="text-sm text-slate-600 mt-0.5 leading-relaxed">
                Abrila directo desde tu pantalla de inicio en pantalla completa,
                como una app nativa.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleAction}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.98] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap shrink-0 touch-manipulation"
          >
            <Download className="w-4 h-4" />
            {isIOS ? 'Cómo instalar en iPhone' : 'Instalar app'}
          </button>
        </section>
      ) : (
        <button
          type="button"
          onClick={handleAction}
          className="min-h-[48px] px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:scale-[0.98] text-slate-800 font-medium text-sm inline-flex items-center justify-center gap-2.5 transition-all whitespace-nowrap touch-manipulation"
        >
          <Download className="w-4 h-4 text-blue-700" />
          {isIOS ? 'Instalar en iPhone' : 'Instalar app'}
        </button>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-0 sm:p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl bg-white p-6 pb-safe shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto -mt-2 mb-2 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Instalar Fliga en iPhone / iPad
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Seguí estos dos pasos desde Safari
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <ol className="space-y-3 text-sm text-slate-700 leading-relaxed">
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-700 font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span>
                  Tocá el botón{' '}
                  <strong className="inline-flex items-center gap-1 font-semibold text-slate-900">
                    Compartir <Share className="w-3.5 h-3.5 text-blue-700" />
                  </strong>{' '}
                  en la barra de Safari.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-700 font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span>
                  Deslizá hacia abajo y elegí{' '}
                  <strong className="font-semibold text-slate-900">
                    Agregar a inicio
                  </strong>
                  .
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-medium transition-colors"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
}
